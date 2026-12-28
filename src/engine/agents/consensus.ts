import type { AgentIssue, AgentKey, AgentReview, AgentRun, AreaKey, RevisionProposal, ScreenplayRevision, ScriptElement } from '../../shared/types';
import { AGENTS, agentName, AREAS, GROUND_LABEL, raisedBy, serious, unsettled } from '../../shared/agents';
import { AnswerRejected, ask, inputBudget, type Ctx } from '../ai/ask';
import { block, bookText, EDITOR, learn } from '../ai/prompts';
import { bool, list, num, obj, oneOf, refs, str } from '../ai/schema';
import { finish } from '../checkpoints';
import { addVersion, clearFlags, filmContext, ledger, needsDraft, sourceFor, toContinuity, type ContinuityAnswer } from '../pipeline/draft';
import { continuitySchema, CRAFT, elementSchema } from '../screenplay/schema';
import { planIsApproved } from '../pipeline/plan';
import { assertFullDraft, formatReview, quoted, refreshContinuity } from '../pipeline/review';
import { scopeNote, type Project } from '../project';
import { currentScript, sceneText, scriptHash, scriptStats, type ScriptScene } from '../screenplay/script';
import { elementProblems } from '../screenplay/validate';
import { now, stable, tokens, uniq, UserError } from '../util';
import { escalate, LEDGER_FAULT, LEDGER_RULES, ledgerFaults, ledgerText, note, sameConcern, SETTLED, settle, type Raised } from './ledger';
import { CHECKLIST, PANEL, roleText } from './roles';
import { changesSince, consensus, lastReview, openQuestions, openRevision, presentRevision, reviewOf, storeContinuity, waitingProposals } from './state';
import { sourceCheck } from './study';

type R = { pid: string; quote: string }[];
const AREA_KEYS = AREAS.map((a) => a.key);
const SEVERITY = ['critical', 'major', 'minor', 'note'] as const;
const scriptText = (s: ScriptScene[]) => s.map((x) => `[${x.sceneId}]\n${sceneText(x.elements)}`).join('\n\n');
const badRefs = (p: Project, name: string, r: R) => r.filter((x) => !p.checkRef(x).verified).map((x) => `${name}: the words "${x.quote.slice(0, 80)}" are not in ${x.pid}.`);

// ---------- Limits of one run ----------

/** Ends a run in an orderly way when its own budget is used. It is not a failure and nothing is lost. */
class RunLimit extends Error {}

function withinBudget(p: Project, run: AgentRun | null) {
  if (!run) return;
  const l = p.agents.limits;
  const used = p.usage.slice(run.usageFrom).filter((u) => u.stage === 'agents');
  const cost = used.reduce((n, u) => n + (u.cost ?? 0), 0);
  if (l.requests > 0 && used.length >= l.requests) throw new RunLimit(`This run has used its ${l.requests} requests.`);
  if (l.spend > 0 && cost >= l.spend) throw new RunLimit(`This run has used its budget of $${l.spend.toFixed(2)}.`);
}

export function assertReviewable(p: Project) {
  assertFullDraft(p);
  if (!planIsApproved(p)) throw new UserError('The adaptation plan has changed and is not approved.', 'Approve the plan first, so the agents judge the screenplay against something settled.');
  const old = p.approvedPlan!.scenes.filter((s) => needsDraft(p, s));
  if (old.length) throw new UserError(`${old.map((s) => s.id).join(', ')} no longer ${old.length === 1 ? 'matches' : 'match'} the approved plan.`, 'Write those scenes again, or confirm that they still fit.');
}

// ---------- One agent reviews one exact revision ----------

const reviewSchema = obj({
  decision: oneOf(['approved', 'revision', 'needs-input'], 'approved: you would stand behind this exact revision. revision: it has to change first. needs-input: only the user or missing source text can settle it'),
  summary: str('Two to four candid sentences from your specialty, weaknesses first'),
  areas: list(obj({ area: oneOf(AREA_KEYS), works: bool(), note: str('What you looked at and found, with scene ids') }), 'One entry for each of the ten areas, or for the areas you are asked about'),
  earlier_issues: list(obj({ issue: str(), status: oneOf(['resolved', 'stands']), reason: str('What on the page now shows it') }), 'One entry for each of your earlier issues'),
  issues: list(obj({
    area: oneOf(AREA_KEYS), severity: oneOf(SEVERITY, 'critical: the film does not work until this is fixed. major: a viewer would notice. minor: a polish. note: worth knowing'),
    title: str(), scenes: list(str(), 'Ids of the scenes with the problem'), quotes: list(obj({ scene: str(), quote: str('Words copied exactly from that scene') })), source: refs,
    problem: str(), effect: str('What it does to the audience or the adaptation'), correction: str('The smallest change that solves it'), affected: list(str(), 'Other scenes a correction would touch'),
    needs_later_source: bool('True only for a judgment about the whole book that cannot be made from the part supplied'),
    same_as: str('Id of the issue in the review ledger that this concern belongs to. Empty if nobody has raised it'),
    ground: oneOf(['none', 'source-evidence', 'revision', 'contradiction', 'instruction'], 'Only for reopening a settled issue, or for a fault in a scene that has not changed. Otherwise none'),
    what_changed: str('What is new, and why it matters. Empty when ground is none and the concern is new'),
  })),
  question: obj({ ask: str('For needs-input: the exact decision, as a question. Otherwise empty'), why: str(), scenes: list(str()), source: refs, options: list(obj({ label: str(), consequence: str() })), recommended: num('Index of the option you recommend, from 0') }),
});
interface ReviewAnswer {
  decision: AgentReview['decision']; summary: string; areas: { area: AreaKey; works: boolean; note: string }[]; earlier_issues: { issue: string; status: 'resolved' | 'stands'; reason: string }[];
  issues: { area: AreaKey; severity: AgentIssue['severity']; title: string; scenes: string[]; quotes: { scene: string; quote: string }[]; source: R; problem: string; effect: string; correction: string; affected: string[]; needs_later_source: boolean; same_as: string; ground: Raised['ground']; what_changed: string }[];
  question: { ask: string; why: string; scenes: string[]; source: R; options: { label: string; consequence: string }[]; recommended: number };
}

/** The same for all five, and free of anything any agent has said about this or an earlier revision. */
function reviewMaterial(ctx: Ctx, script: ScriptScene[], only?: string[]): string {
  const p = ctx.project;
  const st = scriptStats(script);
  const checks = p.review.findings.filter((f) => f.review === 'formatting' && f.status === 'open').map((f) => `[${f.severity}] ${f.scenes.join(', ')} ${f.problem}`);
  const unsure = p.records.interpretations.filter((i) => i.userDecision || i.basis === 'uncertain' || i.basis === 'conflicting').map((i) => `${i.id} [${i.basis}${i.userDecision ? ', decided by the user' : ''}] ${i.reading} (${i.refs.map((r) => r.pid).join(', ')})`);
  const head = `${filmContext(p)}\n${block('readings_to_handle_with_care', unsure.join('\n'))}\n${block('continuity_record', p.approvedPlan!.scenes.map((s) => { const d = p.drafts.find((x) => x.sceneId === s.id); return d ? `${s.id}: ${JSON.stringify(d.continuity)}` : ''; }).join('\n'))}\n${block('scene_map', p.approvedPlan!.scenes.map((s) => `${s.id} from ${s.bookScenes.join(', ') || 'nothing in the book'}: ${sourceFor(p, s).map((x) => x.id).join(' ')}`).join('\n'))}\n${block('format_check_by_the_app', checks.join('\n'))}\nIn the screenplay, # marks a scene heading, @ a character cue, ( a parenthetical, " dialogue, and > a transition. It runs about ${st.pages} pages against a target of ${p.brief!.runtime} minutes.\n${block('screenplay', scriptText(script))}`;
  let room = inputBudget(ctx.settings) - tokens(head) - 14_000;
  if (room < 0) throw new UserError(`The whole screenplay and its records do not fit in one request to ${ctx.settings.model}.`, 'Choose a model with a larger context window in Settings. An agent has to read the whole revision before it can approve it.');
  if (only) {
    // The rest was compared with the book when it was written this way, and has not changed since.
    const near = p.approvedPlan!.scenes.filter((s, i, a) => [s, a[i - 1], a[i + 1]].some((x) => x && only.includes(x.id)));
    const some = uniq(near.flatMap((s) => sourceFor(p, s))).filter((x) => (room -= tokens(x.text) + 8) > 0);
    return `${head}\n\nThe original passages behind the scenes to be judged and the ones beside them:\n${bookText(some)}`;
  }
  const all = p.storyParagraphs().map((x) => x.p);
  const size = (x: { text: string }) => tokens(x.text) + 8;
  if (all.reduce((n, x) => n + size(x), 0) < Math.min(room, 400_000)) return `${head}\n\nThe original text:\n${bookText(all)}`;
  const used = uniq(p.approvedPlan!.scenes.flatMap((s) => sourceFor(p, s))).filter((x) => (room -= size(x)) > 0);
  ctx.progress.log('The whole book does not fit beside the screenplay, so the agents compare each scene with the passages it was made from.', 'warn');
  return `${head}\n\nThe original passages behind the scenes. Other parts of the book are not shown:\n${bookText(used)}`;
}

const REVIEW = () => `${EDITOR}\n\n${PANEL}\n\nYou are reviewing one exact revision of the finished screenplay. Read all of it. Judge it first from your own specialty, then work through the whole checklist, because every editor answers for the whole film.\n\nThe checklist:\n${CHECKLIST}\n\nApprove only if you would stand behind this revision as it is. Approval is not politeness and it is not proof of perfection: minor reservations can stay on record beside it. Every critical or major issue has to quote the screenplay or the book. Choices the user approved are not faults, though a scene that carries one out badly can be.\n\n${LEDGER_RULES}`;
learn('review', () => [REVIEW(), reviewSchema]);

type Material = (scenes?: string[]) => string;

/** `whole` has the agent read everything afresh, even if it has judged this revision or most of it before. */
export async function reviewRevision(ctx: Ctx, agent: AgentKey, rev: ScreenplayRevision, script: ScriptScene[], material: Material, whole = false): Promise<AgentReview> {
  const p = ctx.project;
  const st = p.agents;
  const step = `review:${agent}`;
  const ids = new Set(script.map((s) => s.sceneId));
  const part = scopeNote(p);
  const mine = st.issues.filter((i) => raisedBy(i).includes(agent) && ['open', 'revised', 'decided'].includes(i.status));
  // What this agent has judged before, and nothing has touched since, does not have to be judged again.
  const before = whole ? undefined : lastReview(p, agent);
  const change = before && changesSince(p, before.revision);
  let scope: AgentReview['scope'];
  if (before && change) {
    const reach = new Set([
      ...change.scenes, ...mine.flatMap((i) => i.scenes),
      ...st.issues.filter((i) => raisedBy(i).includes(agent) && i.resolution?.revision === rev.id).flatMap((i) => i.scenes),
      ...p.review.proposals.filter((x) => x.status === 'accepted' && x.revision === before.revision).flatMap((x) => x.affected),
    ]);
    const scenes = [...ids].filter((s) => reach.has(s));
    if (scenes.length && scenes.length < ids.size) scope = { base: before.revision, scenes, kept: [...ids].filter((s) => !reach.has(s)), why: change.why };
  }
  const weak = scope ? before!.areas.filter((x) => !x.works).map((x) => x.area) : [];
  const history = ledgerText(p, { reading: { rev: rev.id, agent } });
  const q = {
    stage: 'agents', step, agent, label: `${rev.id} reviewed: ${AGENTS.find((x) => x.key === agent)!.short}`, schema: reviewSchema, maxTokens: 24_000,
    system: REVIEW(),
    parts: [
      { text: material(scope?.scenes), cache: true },
      {
        text: [
          roleText(agent),
          part ? 'Only part of the book is supplied, by the user\'s choice. Judge this as an adaptation of that part: its internal progression, and what it deliberately leaves open. A setup that later chapters would answer is not a fault. Nothing in the script may invent what those chapters settle. Where a judgment concerns the whole book, such as its overall structure, arc or ending, report it with needs_later_source true and severity minor or note.' : 'The whole book is supplied, so needs_later_source is false throughout.',
          scope ? `You reviewed ${scope.base} and this is what has happened since: ${scope.why.join(' ')}\nJudge these scenes now: ${scope.scenes.join(', ')}. Then look at whether the change has broken anything elsewhere. Your judgment of ${scope.kept.join(', ')} is on record and still stands, because nothing in or behind ${scope.kept.length === 1 ? 'it' : 'them'} has changed. Under areas, give only the areas that the change bears on${weak.length ? `, and in any case ${weak.join(', ')}, which did not work before` : ''}. Your decision is for ${rev.id} as a whole.`
            : before && change?.scenes.length ? `Since you last read it, these scenes have changed: ${change.scenes.join(', ')}. The change may have solved something, or broken something else.` : '',
          history,
          mine.length ? `${block('your_earlier_issues', mine.map((i) => `${i.id} [${i.severity}] ${i.scenes.join(', ')} ${i.title}: ${i.problem}${i.history.filter((h) => h.by !== agent && h.by !== 'app' && (h.by === 'user' || h.revision !== rev.id)).map((h) => ` ${h.by === 'user' ? 'The user decided' : 'Reply'}: ${h.text}`).join('')}`).join('\n'))}\nFor each, look at the page as it is now and say whether it is resolved or still stands. Being asked again is not a reason to give way.` : 'You have no earlier issues, so earlier_issues is empty.',
          `Review revision ${rev.id} now.`,
        ].filter(Boolean).join('\n\n'),
      },
    ],
    check: (v: ReviewAnswer) => [
      ...AREA_KEYS.filter((k) => (!scope || weak.includes(k)) && !v.areas.some((x) => x.area === k)).map((k) => `The checklist area ${k} is missing.`),
      ...mine.filter((i) => !v.earlier_issues.some((e) => e.issue === i.id)).map((i) => `Say whether ${i.id} is resolved.`),
      ...v.earlier_issues.filter((e) => !mine.some((i) => i.id === e.issue)).map((e) => `${e.issue} is not one of your open issues.`),
      ...v.issues.flatMap((i) => [
        ...(i.scenes.length ? [] : [`"${i.title}" names no scene.`]),
        ...[...i.scenes, ...i.affected, ...i.quotes.map((x) => x.scene)].filter((s) => !ids.has(s)).map((s) => `"${i.title}": there is no scene ${s}.`),
        ...badRefs(p, `"${i.title}"`, i.source),
        ...i.quotes.filter((x) => ids.has(x.scene) && !quoted(script, x.scene, x.quote)).map((x) => `"${i.title}": the words "${x.quote.slice(0, 80)}" are not in ${x.scene}.`),
        ...(serious(i) && !i.quotes.length && !i.source.length ? [`"${i.title}" is ${i.severity} and has to quote the screenplay or the book.`] : []),
        ...(i.needs_later_source && !part ? [`"${i.title}": the whole book is supplied, so this cannot be waiting for later source material.`] : []),
        ...(i.needs_later_source && serious(i) ? [`"${i.title}": a judgment that needs later source material is a minor point or a note.`] : []),
        ...ledgerFaults(p, i, agent, rev, scope?.kept ?? []),
      ]),
      ...(v.decision === 'revision' && !v.issues.some((i) => !i.needs_later_source) && !v.earlier_issues.some((e) => e.status === 'stands') ? ['You ask for a revision but name nothing that has to change.'] : []),
      ...(v.decision === 'needs-input' && (!v.question.ask.trim() || v.question.options.length < 2) ? ['State the question for the user, with at least two options.'] : []),
      ...badRefs(p, 'The question', v.question.source), ...v.question.scenes.filter((s) => !ids.has(s)).map((s) => `The question: there is no scene ${s}.`),
    ],
  };
  let a: ReviewAnswer;
  try {
    a = await ask<ReviewAnswer>(ctx, q);
  } catch (e) {
    // An agent that will not let a settled matter rest is not silenced. The matter goes to the user.
    if (!(e instanceof AnswerRejected) || !e.answer || !e.problems.every((x) => x.startsWith(LEDGER_FAULT))) throw e;
    a = e.answer as ReviewAnswer;
  }

  for (const e of a.earlier_issues) {
    const i = mine.find((x) => x.id === e.issue);
    if (!i) continue;
    if (e.status === 'resolved') {
      note(i, agent, rev.id, 'solved', `Confirmed solved in ${rev.id}. ${e.reason}`);
      i.confirmed = uniq([...(i.confirmed ?? []), agent]);
      if (raisedBy(i).every((x) => i.confirmed!.includes(x))) settle(i, 'resolved', agent, rev.id, e.reason);
      else if (!i.history.some((h) => h.revision === rev.id && h.kind === 'stands')) i.status = 'revised';
    } else {
      if (i.status === 'revised') i.failed = (i.failed ?? 0) + 1;
      i.status = 'open';
      i.confirmed = [];
      note(i, agent, rev.id, 'stands', `Still stands in ${rev.id}. ${e.reason}`);
    }
  }
  const named: string[] = [];
  const add = (x: Omit<AgentIssue, 'id' | 'agent' | 'revision' | 'history'>) => {
    const i: AgentIssue = { id: p.nextId('A'), agent, revision: rev.id, history: [], ...x };
    note(i, agent, rev.id, 'raised', `Raised on ${rev.id}.`);
    st.issues.push(i);
    named.push(i.id);
    return i;
  };
  const join = (i: AgentIssue, x: ReviewAnswer['issues'][number]) => {
    if (!raisedBy(i).includes(agent)) i.also = [...(i.also ?? []), agent];
    i.confirmed = (i.confirmed ?? []).filter((k) => k !== agent);
    if (SEVERITY.indexOf(x.severity) < SEVERITY.indexOf(i.severity)) i.severity = x.severity;
    i.scenes = uniq([...i.scenes, ...x.scenes]);
    i.affected = uniq([...i.affected, ...x.affected]).filter((s) => !i.scenes.includes(s));
    i.evidence.push(...x.quotes.filter((y) => !i.evidence.some((z) => z.sceneId === y.scene && z.quote === y.quote)).map((y) => ({ sceneId: y.scene, quote: y.quote, verified: quoted(script, y.scene, y.quote) })));
    i.refs.push(...x.source.filter((y) => !i.refs.some((z) => z.pid === y.pid && z.quote === y.quote)).map((y) => p.checkRef(y)));
    named.push(i.id);
  };
  // The rules are applied to all of them before any changes the ledger.
  const heard = a.issues.map((x) => ({ x, faults: ledgerFaults(p, x, agent, rev, []), twin: st.issues.find((i) => i.id === x.same_as) ?? (x.what_changed.trim() ? undefined : st.issues.find((i) => i.status !== 'waiting' && sameConcern(i, x) && !(i.agent === agent && i.revision === rev.id))) }));
  for (const { x, faults, twin } of heard) {
    if (!twin || (SETTLED.includes(twin.status) && x.ground === 'none' && !faults.length && !(twin.status === 'later' && x.needs_later_source))) {
      add({
        area: x.area, severity: x.severity, title: x.title, problem: x.problem, effect: x.effect, correction: x.correction, scenes: uniq(x.scenes), affected: uniq(x.affected).filter((s) => !x.scenes.includes(s)),
        evidence: x.quotes.map((y) => ({ sceneId: y.scene, quote: y.quote, verified: quoted(script, y.scene, y.quote) })), refs: x.source.map((y) => p.checkRef(y)), status: x.needs_later_source ? 'later' : 'open',
      });
      continue;
    }
    if (!SETTLED.includes(twin.status)) {
      if (twin.status === 'revised' && twin.revision !== rev.id) { twin.status = 'open'; twin.failed = (twin.failed ?? 0) + 1; }
      join(twin, x);
      note(twin, agent, rev.id, 'linked', `Raised the same concern: ${x.title}. ${x.problem}`);
      continue;
    }
    if (twin.status === 'later' && x.needs_later_source) { named.push(twin.id); continue; }
    if (faults.length) {
      note(twin, agent, rev.id, 'challenge', `Raised this again without new ground: ${x.problem}`);
      if (serious(x)) { join(twin, x); escalate(p, twin, rev.id, `${agentName(agent)} still objects, but names nothing new. It was settled: ${twin.resolution?.text ?? ''}`, 'Keep it settled'); }
      continue;
    }
    const ground = x.ground as Exclude<Raised['ground'], 'none'>;
    const was = twin.resolution;
    twin.reopened = [...(twin.reopened ?? []), { at: now(), revision: rev.id, by: agent, ground, changed: x.what_changed, refs: x.source.map((y) => p.checkRef(y)) }];
    note(twin, agent, rev.id, 'reopened', `${GROUND_LABEL[ground]}. ${x.what_changed}`);
    const mineToGive = twin.status === 'set-aside' || was?.by === 'user';
    join(twin, x);
    twin.confirmed = [];
    twin.correction = x.correction;
    twin.status = 'open';
    delete twin.resolution;
    // What the user decided is only theirs to change. A matter that keeps coming back is theirs too.
    if (mineToGive) escalate(p, twin, rev.id, `You had settled this${was ? `: ${was.text}` : ''} ${agentName(agent)} now brings something new: ${x.what_changed}`, 'Keep my decision');
    else if (twin.reopened.length > 2) escalate(p, twin, rev.id, `It has been reopened ${twin.reopened.length} times.`);
  }
  if (a.question.ask.trim() && a.question.options.length > 1) {
    const i = add({ area: 'fidelity', severity: 'major', title: a.question.ask, problem: a.question.why, effect: 'This cannot be settled without you.', correction: a.question.options.map((o) => o.label).join(', or '), scenes: uniq(a.question.scenes), affected: [], evidence: [], refs: a.question.source.map((x) => p.checkRef(x)), status: 'waiting' });
    st.questions.push({ id: p.nextId('D'), stage: 'review', kind: 'creative', question: a.question.ask, why: a.question.why, raisedBy: [agent], scenes: i.scenes, refs: i.refs, options: a.question.options, recommended: pick(a.question.recommended, a.question.options.length), issues: [i.id], at: now(), earlier: [] });
  }
  const open = st.issues.filter((i) => raisedBy(i).includes(agent) && serious(i) && unsettled(i) && !i.confirmed?.includes(agent));
  const waits = open.some((i) => i.status === 'waiting');
  const decision = open.length ? (waits && open.every((i) => i.status === 'waiting') ? 'needs-input' : 'revision') : a.decision;
  const carried = scope ? AREA_KEYS.flatMap((k): AgentReview['areas'] => {
    const x = a.areas.find((y) => y.area === k);
    const old = before!.areas.find((y) => y.area === k);
    return x ? [x] : old ? [{ ...old, from: old.from ?? before!.revision }] : [];
  }) : a.areas;
  const review: AgentReview = {
    agent, revision: rev.id, at: now(), stated: a.decision, decision, summary: a.summary, areas: carried, issues: uniq(named), ...(scope ? { scope } : {}),
    ...(a.decision === 'approved' && decision !== 'approved' ? { overruled: `The agent answered "approved", but its own ${open.map((i) => i.id).join(', ')} ${open.length === 1 ? 'is' : 'are'} not settled, so the app does not count it.` } : {}),
  };
  const old = reviewOf(p, agent, rev.id);
  if (old) old.superseded = 'You asked for a new review of this revision.';
  st.reviews.push(review);
  finish(ctx, step);
  await p.save('agents', 'checkpoints', 'requests');
  return review;
}
const pick = (n: number, len: number) => (Number.isInteger(n) && n >= 0 && n < len ? n : 0);

/** Brings the script's own records up to date and fixes the exact revision everyone will read. */
async function prepare(ctx: Ctx, why: string) {
  const p = ctx.project;
  const stale = p.drafts.filter((d) => d.notesFromVersion !== d.current && p.approvedPlan!.scenes.some((s) => s.id === d.sceneId)).map((d) => d.sceneId);
  if (stale.length) await refreshContinuity(ctx, stale);
  const script = currentScript(p);
  formatReview(p, script, scriptHash(script));
  const rev = openRevision(p, why);
  await p.save('review', 'agents');
  const made = new Map<string, string>();
  const material: Material = (scenes) => {
    const k = scenes?.join() ?? '';
    if (!made.has(k)) made.set(k, reviewMaterial(ctx, script, scenes));
    return made.get(k)!;
  };
  return { rev, script, material };
}

/** Has one agent review the present revision on its own. */
export async function reviewByOne(ctx: Ctx, agent: AgentKey, again = false): Promise<void> {
  assertReviewable(ctx.project);
  const { rev, script, material } = await prepare(ctx, 'One agent was asked to review it');
  if (!again && reviewOf(ctx.project, agent, rev.id)) throw new UserError(`${agentName(agent)} has already reviewed ${rev.id}.`, 'It reviews again by itself when the screenplay or a decision changes. To ask it again about the same text, use Ask again under Progress and recovery.');
  ctx.progress.step(`Reviewing ${rev.id}`, agentName(agent), 0, 1);
  await reviewRevision(ctx, agent, rev, script, material, again);
  ctx.progress.step(`Reviewing ${rev.id}`, 'Finished', 1, 1);
}

// ---------- Corrections ----------

const fixSchema = obj({
  scenes: list(obj({ scene: str(), change_note: str('What changed and why, in one or two sentences'), elements: list(elementSchema), continuity: continuitySchema })),
  addressed: list(str(), 'Ids of the issues this solves'),
  contested: list(obj({
    issues: list(str()), kind: oneOf(['fact', 'creative'], 'fact: the book can settle it. creative: it is a trade-off the user should make'), decision: str('The exact decision in dispute, as a question'), why: str(), source: refs,
    options: list(obj({ label: str(), consequence: str() })), recommended: num('Index of the option you recommend, from 0'),
  }), 'Issues you should not simply carry out: two that pull against each other, one the book contradicts, or one that trades one real value for another'),
  changes_approved: list(obj({ what: str(), why: str() }), 'Anything here that departs from the approved plan, the bible or a decision by the user. Empty if nothing does'),
  undoes: list(obj({ issue: str(), why: str() }), 'Settled issues in the review ledger that this change would bring back or go against. Empty if none'),
  affected: list(str(), 'Scenes not rewritten here that this change may touch'),
});
interface FixAnswer {
  scenes: { scene: string; change_note: string; elements: ScriptElement[]; continuity: ContinuityAnswer }[]; addressed: string[];
  contested: { issues: string[]; kind: 'fact' | 'creative'; decision: string; why: string; source: R; options: { label: string; consequence: string }[]; recommended: number }[];
  changes_approved: { what: string; why: string }[]; undoes: { issue: string; why: string }[]; affected: string[];
}
export interface Task { lead: AgentKey; issues: AgentIssue[]; scenes: string[]; instruction: string; step?: string }

const rank = (i: AgentIssue) => SEVERITY.indexOf(i.severity);

/** Issues that share a scene are corrected together, by the agent whose specialty the worst of them falls in. */
export function tasksFor(issues: AgentIssue[]): Task[] {
  const groups: AgentIssue[][] = [];
  for (const i of issues) {
    const hit = groups.filter((g) => g.some((x) => x.scenes.some((s) => i.scenes.includes(s))));
    const merged = [...hit.flat(), i];
    for (const g of hit) groups.splice(groups.indexOf(g), 1);
    groups.push(merged);
  }
  return groups.map((g) => {
    const worst = [...g].sort((a, b) => rank(a) - rank(b))[0];
    return { lead: AREAS.find((a) => a.key === worst.area)!.lead, issues: g, scenes: uniq(g.flatMap((i) => i.scenes)), instruction: '' };
  });
}

const FIX = () => `${EDITOR}\n\nYou are one of five specialist editors of this adaptation and this correction has been given to you because it falls in your specialty. Solve the listed issues with the smallest change that truly solves them, and leave every other line exactly as it is. Do not rewrite for taste. Return the complete text of each scene you change.\n\nDo not pretend to solve an issue. If two of them pull against each other, if the book contradicts one, or if solving one would give up something of equal worth, list it under contested with the exact decision, the passages, and what each option costs. Every issue must appear under addressed or contested. Never change something the user has approved without saying so under changes_approved. New behavior or dialogue that the book does not contain must stay small and be named in the change note.\n\nRead the review_ledger first. It holds what has been tried and settled in these scenes. Do not bring back something that was corrected, and do not repeat a correction that failed or that the user turned down. If the smallest true solution goes against a settled issue, name it under undoes; the user then decides.\n\n${CRAFT}`;
learn('fix', () => [FIX(), fixSchema]);

async function writeFix(ctx: Ctx, t: Task): Promise<FixAnswer> {
  const p = ctx.project;
  const script = currentScript(p);
  const targets = script.filter((s) => t.scenes.includes(s.sceneId));
  if (!targets.length) throw new UserError('Choose at least one written scene to revise.');
  const reach = uniq([...t.scenes, ...t.issues.flatMap((i) => i.affected)]);
  const near = script.filter((s, k) => !targets.includes(s) && (reach.includes(s.sceneId) || targets.includes(script[k - 1]) || targets.includes(script[k + 1])));
  const plans = p.approvedPlan!.scenes.filter((s) => reach.includes(s.id));
  const cited = t.issues.flatMap((i) => i.refs.map((r) => p.paragraph(r.pid)?.p)).filter((x) => !!x);
  const history = ledgerText(p, { scenes: reach, without: t.issues.map((i) => i.id) });
  const sure = t.issues.every((i) => i.status !== 'decided');
  return ask<FixAnswer>(ctx, {
    stage: 'agents', step: t.step ?? 'fix', agent: t.lead, label: `Revise ${targets.map((x) => x.sceneId).join(', ')}`, schema: fixSchema, maxTokens: 48_000,
    system: FIX(),
    parts: [
      { text: filmContext(p), cache: true },
      { text: `${block('continuity_before', ledger(p, targets[0].sceneId))}\nThe book's own text for these scenes:\n${bookText(uniq([...plans.flatMap((s) => sourceFor(p, s)), ...cited]))}` },
      { text: `${near.length ? `Neighboring scenes, for reference:\n${block('screenplay_nearby', scriptText(near))}\n` : ''}Scenes to revise:\n${block('screenplay', JSON.stringify(targets))}` },
      ...(history ? [{ text: history }] : []),
      { text: `${roleText(t.lead)}\n\n${block('issues', t.issues.map((i) => `${i.id} [${i.severity}; ${i.area}] ${i.scenes.join(', ')} ${i.title}: ${i.problem} Effect: ${i.effect} Suggested: ${i.correction}${i.refs.length ? ` (${i.refs.map((r) => `${r.pid} "${r.quote}"`).join('; ')})` : ''}${i.history.filter((h) => h.by === 'user' || h.text.startsWith('Source check') || h.kind === 'stands' || h.kind === 'proposal').map((h) => ` ${h.by === 'user' ? 'THE USER DECIDED: ' : ''}${h.text}`).join('')}`).join('\n'))}${t.instruction ? `\n\nThe user's instruction: ${t.instruction}` : ''}` },
    ],
    check: (v) => [
      ...t.issues.filter((i) => !v.addressed.includes(i.id) && !v.contested.some((c) => c.issues.includes(i.id))).map((i) => `${i.id} is neither addressed nor contested.`),
      ...[...v.addressed, ...v.contested.flatMap((c) => c.issues)].filter((x) => !t.issues.some((i) => i.id === x)).map((x) => `${x} is not one of the issues.`),
      ...v.addressed.filter((x) => v.contested.some((c) => c.issues.includes(x))).map((x) => `${x} is both addressed and contested. Choose one.`),
      ...v.undoes.filter((x) => !p.agents.issues.some((i) => i.id === x.issue)).map((x) => `There is no ${x.issue} in the review ledger.`),
      ...(!v.scenes.length && sure && (v.addressed.length || t.instruction) ? ['No scene was changed.'] : []),
      ...v.scenes.filter((s) => !reach.includes(s.scene)).map((s) => `${s.scene} was not one of the scenes to revise.`),
      ...v.scenes.filter((s) => targets.some((x) => x.sceneId === s.scene && stable(x.elements) === stable(s.elements))).map((s) => `${s.scene} comes back exactly as it was. Leave it out, or make the change.`),
      ...v.scenes.flatMap((s) => elementProblems(s.elements).map((x) => `${s.scene}: ${x}`)),
      ...v.contested.flatMap((c) => [...badRefs(p, 'A contested issue', c.source), ...(c.kind === 'fact' && !c.source.length ? ['A dispute about a fact needs the passage that shows it.'] : []), ...(c.kind === 'creative' && c.options.length < 2 ? ['A creative trade-off needs at least two options.'] : [])]),
    ],
  });
}

interface Outcome { changed: boolean }

/** Works out every correction for this revision first, then stores them all in one step. */
async function carryOut(ctx: Ctx, tasks: Task[], rev: ScreenplayRevision, mode: 'automatic' | 'ask', guard: () => void, onStored?: () => void): Promise<Outcome> {
  const { project: p, progress } = ctx;
  const done: { t: Task; a: FixAnswer; rulings: { issue: AgentIssue; ruling: Awaited<ReturnType<typeof sourceCheck>>; why: string }[] }[] = [];
  for (const [k, t] of tasks.entries()) {
    guard();
    progress.step(`Correcting ${rev.id}`, `${agentName(t.lead)}: ${t.scenes.join(', ')}`, k, tasks.length);
    const a = await writeFix(ctx, t);
    const rulings: (typeof done)[number]['rulings'] = [];
    for (const c of a.contested.filter((x) => x.kind === 'fact')) for (const id of c.issues) {
      guard();
      const issue = t.issues.find((i) => i.id === id)!;
      progress.step('Checking a dispute against the book', `${issue.id}: ${issue.title}`, k, tasks.length);
      rulings.push({ issue, why: c.why, ruling: await sourceCheck(ctx, { owner: issue.agent, claim: `${issue.title}: ${issue.problem}`, objection: `${agentName(t.lead)}: ${c.why}`, refs: [...issue.refs, ...c.source] }) });
    }
    done.push({ t, a, rulings });
  }
  // Nothing above has changed the project, so an interruption there simply replays the saved answers.
  const st = p.agents;
  let changed = false;
  for (const { t, a, rulings } of done) {
    const question = (issues: AgentIssue[], kind: 'fact' | 'creative', ask: string, why: string, source: R, options: { label: string; consequence: string }[], recommended: number, leave?: number) => {
      for (const i of issues) { i.status = 'waiting'; note(i, t.lead, rev.id, 'challenge', `Contested, and waiting for you. ${why}`); }
      st.questions.push({ id: p.nextId('D'), stage: 'review', kind, question: ask, why, raisedBy: uniq([t.lead, ...issues.map((i) => i.agent)]), scenes: uniq(issues.flatMap((i) => i.scenes)), refs: source.map((r) => p.checkRef(r)), options, recommended: pick(recommended, options.length), ...(leave === undefined ? {} : { leave }), issues: issues.map((i) => i.id), at: now(), earlier: [] });
    };
    for (const c of a.contested.filter((x) => x.kind === 'creative')) question(t.issues.filter((i) => c.issues.includes(i.id)), 'creative', c.decision, c.why, c.source, c.options, c.recommended);
    for (const { issue, ruling, why } of rulings) {
      const cites = ruling.refs.map((r) => `${r.pid} "${r.quote}"`).join('; ');
      if (ruling.ruling === 'withdrawn' && ruling.refs.some((r) => r.verified)) {
        settle(issue, 'withdrawn', issue.agent, rev.id, ruling.reason);
        note(issue, issue.agent, rev.id, 'source', `Source check: withdrawn. ${ruling.reason} (${cites})`);
        // The review that rested on it no longer speaks for its agent, so it is asked for afresh.
        for (const r of raisedBy(issue).map((k) => reviewOf(p, k, rev.id))) if (r) r.superseded = `${issue.id} was withdrawn after a source check.`;
      } else if (ruling.ruling === 'stands') {
        issue.status = 'open';
        note(issue, issue.agent, rev.id, 'source', `Source check: it stands. ${ruling.reason} (${cites})`);
      } else question([issue], 'fact', `${issue.title}: the passages can be read both ways. Which reading should the film use?`, `${why} ${ruling.reason}`, [...issue.refs, ...ruling.refs], [{ label: `Correct it: ${issue.correction}`, consequence: issue.effect }, { label: 'Leave the screenplay as it is', consequence: why }], 0, 1);
    }
    const solved = t.issues.filter((i) => a.addressed.includes(i.id));
    if (!a.scenes.length) {
      for (const i of solved) { i.status = 'revised'; i.confirmed = []; note(i, t.lead, rev.id, 'proposal', 'Your decision needs no change on the page.'); }
      continue;
    }
    // Going back on something settled, or to a text that was already corrected, is a circle. Only the user can close it.
    const circle = a.scenes.flatMap((x) => {
      const d = p.drafts.find((y) => y.sceneId === x.scene)!;
      const v = d.versions.find((y) => y.v !== d.current && stable(y.elements) === stable(x.elements));
      return v ? [{ what: `${x.scene} would go back to version ${v.v}.`, why: `That version was changed before: ${d.versions.find((y) => y.v === v.v + 1)?.reason ?? 'it was corrected'}` }] : [];
    });
    const against = [...a.changes_approved, ...a.undoes.map((x) => ({ what: `It goes against ${x.issue}, which was settled: ${p.agents.issues.find((i) => i.id === x.issue)?.resolution?.text ?? ''}`, why: x.why })), ...circle];
    const automatic = mode === 'automatic' && !against.length;
    const known = new Set(Object.keys(rev.scenes));
    const proposal: RevisionProposal = {
      id: p.nextId('P'), instruction: t.instruction || solved.map((i) => `${i.id} ${i.title}`).join('; '), at: now(), status: 'proposed', agent: t.lead, issues: solved.map((i) => i.id), revision: rev.id, automatic, changesApproved: against,
      scenes: a.scenes.map((s) => ({ sceneId: s.scene, baseVersion: p.drafts.find((d) => d.sceneId === s.scene)!.current, elements: s.elements, changeNote: s.change_note })),
      continuity: Object.fromEntries(a.scenes.map((s) => [s.scene, toContinuity(s.continuity)])), affected: uniq(a.affected).filter((s) => known.has(s) && !a.scenes.some((x) => x.scene === s)),
    };
    p.review.proposals.push(proposal);
    if (automatic) { applyFix(p, proposal, 'app'); changed = true; }
    else for (const i of solved) { i.status = 'waiting'; note(i, t.lead, rev.id, 'proposal', `${proposal.id} proposes a correction, and waits for you.`); }
  }
  onStored?.();
  for (const k of uniq(tasks.map((t) => t.step ?? 'fix'))) finish(ctx, k);
  await p.save('drafts', 'review', 'flags', 'agents', 'checkpoints', 'requests');
  return { changed };
}

/** Stores a correction as new versions. Earlier versions stay, and every approval given so far stops counting. */
export function applyFix(p: Project, x: RevisionProposal, by: 'app' | 'user') {
  for (const s of x.scenes) {
    const d = addVersion(p, s.sceneId, 'revision', s.elements, s.changeNote);
    if (x.agent) d.versions.at(-1)!.agent = x.agent;
    const c = x.continuity?.[s.sceneId];
    if (c) storeContinuity(p, s.sceneId, c);
    clearFlags(p, s.sceneId, 'The scene was revised.');
  }
  x.status = 'accepted';
  for (const i of p.agents.issues.filter((y) => x.issues?.includes(y.id))) {
    i.status = 'revised';
    i.confirmed = [];
    i.history.push({ at: now(), by, revision: x.revision ?? '', kind: 'proposal', text: `${x.id} revised ${x.scenes.map((s) => s.sceneId).join(', ')}. ${x.scenes[0].changeNote}` });
  }
}

/** A correction the user asked for. It is always shown before it is used. */
export async function reviseByAgent(ctx: Ctx, req: { issueId?: string; agent?: AgentKey; scenes: string[]; instruction: string }): Promise<void> {
  const p = ctx.project;
  assertFullDraft(p);
  const issue = req.issueId ? p.agents.issues.find((i) => i.id === req.issueId) : undefined;
  if (req.issueId && !issue) throw new UserError('That issue was not found.');
  if (!issue && !req.instruction.trim()) throw new UserError('Say what should change.');
  const rev = openRevision(p, 'You asked for a correction');
  const lead = req.agent ?? (issue ? AREAS.find((a) => a.key === issue.area)!.lead : 'story');
  await carryOut(ctx, [{ lead, issues: issue ? [issue] : [], scenes: issue ? issue.scenes : req.scenes, instruction: req.instruction.trim(), step: 'agentRevise' }], rev, 'ask', () => undefined);
  ctx.progress.step(`Correcting ${rev.id}`, 'Ready for you', 1, 1);
}

// ---------- The coordinated run ----------

/**
 * Code, not a sixth agent, runs the panel: five separate reviews of one exact revision, then corrections,
 * then five new reviews, until all five approve the same revision or something has to stop it. Every step is
 * saved, and the next step is worked out from what is saved, so a run can be cut off anywhere and carry on.
 */
export async function runPanel(ctx: Ctx): Promise<void> {
  const { project: p, progress } = ctx;
  const st = p.agents;
  assertReviewable(p);
  let run = st.runs.at(-1);
  if (run?.status !== 'running') {
    run = { id: p.nextId('RUN'), startedAt: now(), status: 'running', rounds: 0, usageFrom: p.usage.length };
    st.runs.push(run);
    await p.save('agents');
  }
  const r = run;
  const guard = () => { progress.check(); withinBudget(p, r); };
  const end = async (status: AgentRun['status'], text: string, next: string) => {
    Object.assign(r, { status, endedAt: now(), outcome: { text, next } });
    await p.save('agents', 'flags');
    progress.log(text, status === 'approved' ? 'info' : 'warn');
    progress.step('Editorial agents', { approved: 'All five approve', waiting: 'Waiting for you', limit: 'Stopped at a limit', running: '' }[status], 1, 1);
  };
  const askUser = () => {
    const n = openQuestions(p, 'review').length + waitingProposals(p).length;
    return end('waiting', `${n === 1 ? '1 decision needs' : `${n} decisions need`} you before the agents can go on.`, `Open Decisions, settle ${n === 1 ? 'it' : 'them'}, then run the agents again. They carry on from here.`);
  };
  try {
    for (;;) {
      if (openQuestions(p, 'review').length || waitingProposals(p).length) return await askUser();
      // What the user has just decided is carried out before anyone spends a review on the old text.
      const decided = st.issues.filter((i) => i.status === 'decided');
      if (decided.length) {
        const at = presentRevision(p) ?? openRevision(p, 'After your decisions');
        const scened = decided.filter((i) => i.scenes.length);
        for (const i of decided) if (!i.scenes.length) i.status = 'revised';
        await carryOut(ctx, tasksFor(scened), at, st.limits.revisions, guard);
        continue;
      }
      guard();
      const { rev, script, material } = await prepare(ctx, r.rounds ? `Round ${r.rounds + 1}, after corrections` : 'The first round of this run');
      const pass = r.rounds + 1;
      for (const [i, a] of AGENTS.entries()) {
        if (reviewOf(p, a.key, rev.id)) continue;
        guard();
        progress.step(`Round ${pass} of up to ${st.limits.maxRounds}: independent review of ${rev.id}`, a.name, i, AGENTS.length);
        await reviewRevision(ctx, a.key, rev, script, material);
      }
      if (consensus(p).approved) {
        for (const s of script) clearFlags(p, s.sceneId, `All five agents read ${rev.id} in full and approved it.`);
        const left = st.issues.filter((i) => i.status === 'open').length;
        return await end('approved', `All five agents approve ${rev.id}.${left ? ` ${left === 1 ? '1 minor reservation stays' : `${left} minor reservations stay`} on record.` : ''}`, 'Read it yourself, then export it. Agreement means the checks found nothing serious. It does not prove the screenplay is perfect.');
      }
      const firm = new Set(AGENTS.filter((a) => reviewOf(p, a.key, rev.id)?.decision === 'revision').map((a) => a.key));
      const todo = st.issues.filter((i) => i.status === 'open' && i.scenes.length && (serious(i) || (i.severity === 'minor' && firm.has(i.agent))));
      const worst = [...todo].sort((a, b) => rank(a) - rank(b))[0];
      if (pass >= st.limits.maxRounds) {
        const asks = openQuestions(p, 'review').length;
        // Nothing is dropped and nothing is waved through. What is left goes to the user, one decision for each issue.
        for (const i of todo.filter(serious)) escalate(p, i, rev.id, `The agents did not settle it within ${st.limits.maxRounds} review rounds.`);
        return await end('limit', `The limit of ${st.limits.maxRounds} review rounds was reached without agreement on ${rev.id}. ${todo.length} ${todo.length === 1 ? 'issue is' : 'issues are'} still open.`, asks ? 'Settle the open decisions first, then run the agents again.' : worst ? `Decide on ${worst.id} first (${worst.title}). ${worst.status === 'waiting' ? 'It is under Decisions: have it corrected, or leave it as it is.' : 'Correct it by hand, ask for a targeted revision, or leave it as it is and say why.'} Then run the agents again.` : 'Read the open issues, then run the agents again.');
      }
      const stuck = todo.filter((i) => serious(i) && (i.failed ?? 0) >= 2);
      if (stuck.length) {
        for (const i of stuck) escalate(p, i, rev.id, `${i.failed} corrections have not satisfied the agents that raised it.`);
        await p.save('agents');
        return await askUser();
      }
      if (todo.length) {
        await carryOut(ctx, tasksFor(todo), rev, st.limits.revisions, guard, () => { r.rounds++; });
      } else if (openQuestions(p, 'review').length) {
        return await askUser();
      } else {
        return await end('waiting', `${[...firm].map(agentName).join(', ')} did not approve ${rev.id}, but named nothing the app can hand on for correction.`, 'Read that review. Then change the scene by hand, or ask for a targeted revision.');
      }
    }
  } catch (e) {
    if (!(e instanceof RunLimit)) throw e;
    await end('limit', `${e.message} The five agents have not agreed.`, 'Everything done so far is saved. Raise the limit under Limits and run the agents again to carry on, or settle the open issues by hand.');
  }
}
