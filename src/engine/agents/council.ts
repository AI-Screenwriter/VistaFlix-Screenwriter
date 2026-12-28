import type { CouncilState, AgentIssue, AgentKey, AgentQuestion, AgentRun, AreaKey, ArtifactKey, ArtifactReview, ArtifactRevision, Ballot, Council, OverridePurpose, Requirement, SourceRef, VoteRecord } from '../../shared/types';
import { AGENTS, agentName, AREAS, positionOf, raisedBy, serious, unsettled } from '../../shared/agents';
import { affirms, approvalLabel, BALLOTS, blocking, inField, POLICY, REQUIREMENT, REQUIREMENTS, RESPONSIBLE, tally } from '../../shared/approval';
import { ARTIFACT_LABEL, CHECKS, COUNCIL_LABEL } from '../../shared/labels';
import { AnswerRejected, ask, inputBudget, type Ctx } from '../ai/ask';
import { block, bookText, EDITOR } from '../ai/prompts';
import { bool, gapSchema, list, obj, oneOf, refs, str, type Gap } from '../ai/schema';
import { finish } from '../checkpoints';
import { openBlocking } from '../ingest/coverage';
import { around } from '../pipeline/crosscheck';
import { recordHandoff } from '../pipeline/handoffs';
import { unreadParagraphs } from '../pipeline/read';
import { scopeNote, type Part, type Project } from '../project';
import { fillGaps, noResearch, researchText } from '../skills/research';
import { methods } from '../skills/library';
import { fold, now, sha, stable, tokens, uniq, UserError } from '../util';
import { about, bearable, deferenceFaults, escalate, evidenceFaults, hear, howGiven, issuesOf, leadLine, LEDGER_RULES, reserveRest, ledgerFaults, ledgerText, NOT_CHECKED, note, settle, TAKEN, type Raised } from './ledger';
import { RunLimit, withinBudget } from './limits';
import { PANEL, ROLES_VERSION, roleText, VOTING } from './roles';
import { decisionsText, openQuestions } from './state';
import { sourceCheck } from './study';

/**
 * One way of agreeing on everything that comes before the screenplay, and on the designs beside it. Each agent
 * reviews one numbered revision alone, objections are corrected by the agent whose field they fall in, and only
 * what changed is reviewed again. What is particular to an artifact lives in its adapter.
 */
export interface Item {
  id: string;
  text: string;
  /** It carries enough weight that every agent judges it one by one. */
  weighty: boolean;
  lead: AgentKey;
  /** Paragraphs it rests on. If their text changes, it has to be judged again. */
  pids: string[];
  /** Why the agents may not change it, where the user has settled it. */
  fixed?: string;
}
type R = { pid: string; quote: string }[];
export interface Adapter<C extends object = any> {
  key: ArtifactKey;
  prefix: string;
  /** What the agents are told they are looking at. */
  about: string;
  exists(p: Project): boolean;
  items(p: Project): Item[];
  /** What the whole of it rests on. When this changes, everything is judged again. */
  scope(p: Project): unknown;
  /** Working material beside the book and the items. */
  beside(p: Project): string;
  /** Problems the app finds by itself. They have to be solved like any other. */
  faults?(p: Project): { item: string; text: string; area?: AreaKey }[];
  /** Items that have to be brought into line first, because something underneath them changed. */
  stale?(p: Project): string[];
  /** Set when the user took it as it stands. */
  accepted?(p: Project): { at: string; purpose?: OverridePurpose } | undefined;
  /** Brings items into line with what changed underneath them, before anyone reviews. */
  refresh?(ctx: Ctx, guard: () => void): Promise<void>;
  change(): object;
  rules: string;
  idOf(c: C): string;
  problems(p: Project, all: C[], removed: string[]): string[];
  apply(p: Project, all: C[], removed: { id: string; why: string }[], by: AgentKey, issues: string[], instruction: string): void;
  approved(p: Project, rev: ArtifactRevision, votes: VoteRecord): void;
  /** Reasons why it cannot be approved now that lie outside it. */
  blocked?(p: Project): string[];
  /** The approval of a larger whole that takes in later changes to this. */
  coveredBy?(p: Project): Council | undefined;
  /** What each agent looks at first, where that differs from its usual field. */
  focus?: Record<AgentKey, string>;
  /** A correction goes to the agent of the field the problem lies in, not to whoever made the item. */
  byField?: boolean;
  parts: Part[];
}

const h = (v: unknown) => sha(stable(v), 16);
const inBook = (p: Project, pids: string[]) => pids.map((x) => { const y = p.paragraph(x); return y && !y.p.excluded && !y.ch.excluded ? y.p.text : ''; });
export function partsOf(p: Project, A: Adapter): Record<string, string> {
  return { scope: h(A.scope(p)), ...Object.fromEntries(A.items(p).map((i) => [i.id, h([i.text, inBook(p, i.pids)])])) };
}
const hashOf = (parts: Record<string, string>) => sha(stable(parts), 24);
const revisionsOf = (p: Project, k: ArtifactKey) => p.agents.artifactRevisions.filter((v) => v.artifact === k);
export function presentOf(p: Project, A: Adapter): ArtifactRevision | null {
  const all = revisionsOf(p, A.key);
  if (!all.length || !A.exists(p)) return null;
  const now = hashOf(partsOf(p, A));
  return all.findLast((v) => v.hash === now) ?? null;
}
function openRev(p: Project, A: Adapter, why: string): ArtifactRevision {
  const have = presentOf(p, A);
  if (have) return have;
  const parts = partsOf(p, A);
  const rev: ArtifactRevision = { id: p.nextId(A.prefix), artifact: A.key, at: now(), hash: hashOf(parts), why, parts };
  p.agents.artifactRevisions.push(rev);
  return rev;
}
const reviewsOf = (p: Project, k: ArtifactKey) => p.agents.artifactReviews.filter((r) => r.artifact === k);
export const artifactReview = (p: Project, k: ArtifactKey, agent: AgentKey, rev: string) => reviewsOf(p, k).find((r) => r.agent === agent && r.revision === rev && !r.superseded);
const lastOf = (p: Project, k: ArtifactKey, agent: AgentKey) => reviewsOf(p, k).filter((r) => r.agent === agent).at(-1);

/** What differs from an earlier revision. Null when everything has to be judged again. */
function changedSince(p: Project, A: Adapter, revision: string): string[] | null {
  const was = p.agents.artifactRevisions.find((v) => v.id === revision)?.parts;
  if (!was) return null;
  const is = partsOf(p, A);
  if (was.scope !== is.scope) return null;
  return uniq([...Object.keys(was), ...Object.keys(is)]).filter((k) => was[k] !== is[k]);
}

/** Agreement is worked out from the records each time. A limit that was reached is never an approval. */
export function councilOf(p: Project, A: Adapter): Council {
  const c = agreement(p, A);
  const over = c.approved ? undefined : A.coveredBy?.(p);
  if (over) return { ...over, covered: over.revision ?? undefined, why: [`Changes since then were approved with the ${ARTIFACT_LABEL.plan.toLowerCase()}, ${over.revision}.`] };
  const own = A.exists(p) ? A.accepted?.(p) : undefined;
  const state = stateOf(p, A, c, !!own);
  return { ...c, ...(own && !c.approved ? { byUser: own.at, ...(own.purpose ? { purpose: own.purpose } : {}) } : {}), state, label: state === 'approved' ? approvalLabel(c.approvals.length) : COUNCIL_LABEL[state] };
}
/** The council approved it, or the user took it as it stands. The two are never shown as the same thing. */
export const isSettled = (p: Project, A: Adapter) => { const c = councilOf(p, A); return c.approved || !!c.byUser; };
/** What the automatic work may build on: an approval, or a decision the user meant as final. Opening a stage to look at it is neither. */
export const isCleared = (p: Project, A: Adapter) => { const c = councilOf(p, A); return c.approved || (!!c.byUser && c.purpose === 'final'); };
export const votesOf = (c: Pick<Council, 'approvals' | 'against'>): VoteRecord => ({ for: c.approvals, against: c.against, policy: POLICY.version });

function stateOf(p: Project, A: Adapter, c: Omit<Council, 'state' | 'label'>, accepted: boolean): CouncilState {
  if (!A.exists(p)) return 'none';
  if (c.approved) return 'approved';
  const run = p.agents.runs.filter((x) => x.artifact === A.key).at(-1);
  if (run?.status === 'running' && p.job && ['running', 'pausing'].includes(p.job.status)) return /^Correcting|^Updating/.test(p.job.operation) ? 'revising' : 'reviewing';
  if (openBlocking(p.issues).length || unreadParagraphs(p).length) return 'source';
  if (openQuestions(p, A.key).length) return 'user';
  if (accepted) return 'accepted';
  if (run?.status === 'waiting') return 'user';
  if (run?.status === 'limit') return 'limit';
  return reviewsOf(p, A.key).length ? 'changed' : 'waiting';
}

function agreement(p: Project, A: Adapter): Omit<Council, 'state' | 'label'> {
  const none = { revision: null, approved: false, approvals: [], against: [], reviewed: [], affected: [] };
  if (!A.exists(p)) return { ...none, why: ['It does not exist yet.'] };
  const old = A.stale?.(p) ?? [];
  const outside = A.blocked?.(p) ?? [];
  const rev = presentOf(p, A);
  if (!rev) {
    const last = reviewsOf(p, A.key).at(-1)?.revision;
    if (!last) return { ...none, why: [...outside, 'The agents have not reviewed it.'] };
    const c = changedSince(p, A, last);
    return { ...none, affected: c ?? A.items(p).map((i) => i.id), why: [c ? `Since ${last} was reviewed, ${c.join(', ')} changed. Only that is judged again.` : `What it rests on changed after ${last}, so all of it is judged again.`] };
  }
  const t = tally(AGENTS.map((a) => { const r = artifactReview(p, A.key, a.key, rev.id); return { agent: a.key, decision: r?.decision, policy: r?.policy }; }), rev.id);
  const why: string[] = [...outside, ...t.why];
  const open = issuesOf(p, A.key).filter(blocking).length;
  if (open) why.push(`${open === 1 ? '1 proven critical or major defect is' : `${open} proven critical or major defects are`} not settled. No majority can pass over ${open === 1 ? 'it' : 'them'}.`);
  // Taking the whole as it stands does not answer what was still open. The votes alone do not make that an approval by the council.
  const swept = A.accepted?.(p) ? issuesOf(p, A.key).filter((i) => serious(i) && i.status === 'set-aside' && i.resolution?.by === 'user' && i.resolution.revision === rev.id && i.resolution.text.startsWith(TAKEN)).length : 0;
  if (swept) why.push(`You accepted it over ${swept === 1 ? '1 open objection' : `${swept} open objections`}.`);
  const asks = openQuestions(p, A.key).length;
  if (asks) why.push(`${asks === 1 ? '1 decision is' : `${asks} decisions are`} waiting for you.`);
  const bad = A.faults?.(p).length ?? 0;
  if (bad) why.push(`The app's own check finds ${bad === 1 ? '1 problem' : `${bad} problems`}.`);
  if (old.length) why.push(`${old.slice(0, 8).join(', ')}${old.length > 8 ? ` and ${old.length - 8} more` : ''} ${old.length === 1 ? 'rests' : 'rest'} on something that has changed.`);
  return { revision: rev.id, approved: t.carried && !why.length, why, approvals: t.affirmative, against: t.against, reviewed: AGENTS.map((a) => a.key).filter((k) => !t.missing.includes(k)), affected: [] };
}

// ---------- One agent, one revision, alone ----------

const SEVERITY = ['critical', 'major', 'minor', 'note'] as const;
const reviewSchema = obj({
  decision: oneOf(['approved', 'acceptable', 'supports', 'revision'], BALLOTS),
  own_field: str('What in this revision touches your own field, and what you compared it with. If nothing does, say where you looked for a conflict'),
  summary: str('Two to four candid sentences from your specialty, weaknesses first'),
  checks: list(obj({ check: str(), holds: bool(), note: str('What you looked at and found, with ids') }), 'One entry for each point of the checklist'),
  verdicts: list(obj({ item: str(), agrees: bool(), note: str('Why, from the passage or from your specialty') }), 'One entry for each item under to_judge_one_by_one'),
  earlier_issues: list(obj({ issue: str(), status: oneOf(['resolved', 'stands']), reason: str() }), 'One entry for each of your earlier issues'),
  issues: list(obj({
    area: oneOf(AREAS.map((a) => a.key)), severity: oneOf(SEVERITY, 'critical: it would lead the film wrong. major: it matters to the film. minor: a polish. note: worth knowing'), title: str(), items: list(str(), 'Ids of the items it is about. Empty only when something is missing altogether'),
    requirement: oneOf(REQUIREMENTS.map((r) => r.key), REQUIREMENT), quotes: list(obj({ item: str(), quote: str('Words copied exactly from that item') }), 'The words in the items that show it'),
    source: refs, problem: str(), effect: str('What it would do to the adaptation'), correction: str('The smallest change that solves it, so that it is plain when the point is settled'),
    same_as: str('Id of the issue in the review ledger that this concern belongs to. Empty if nobody has raised it'),
    ground: oneOf(['none', 'source-evidence', 'revision', 'contradiction', 'instruction'], 'Only for reopening a settled issue, or for a fault in an item that has not changed. Otherwise none'), what_changed: str(),
  })),
  gaps: gapSchema,
});
interface ReviewAnswer {
  decision: Ballot; own_field: string; summary: string; checks: { check: string; holds: boolean; note: string }[]; verdicts: { item: string; agrees: boolean; note: string }[];
  earlier_issues: { issue: string; status: 'resolved' | 'stands'; reason: string }[];
  issues: { area: AreaKey; severity: AgentIssue['severity']; title: string; items: string[]; requirement: Requirement; quotes: { item: string; quote: string }[]; source: R; problem: string; effect: string; correction: string; same_as: string; ground: Raised['ground']; what_changed: string }[]; gaps: Gap[];
}
const raised = (i: ReviewAnswer['issues'][number]): Raised => ({ ...i, scenes: [], entries: uniq(i.items), affected: [], quotes: i.quotes.map((q) => ({ scene: q.item, quote: q.quote })), needs_later_source: false });

const REVIEW = (A: Adapter) => `${EDITOR}\n\n${PANEL}\n\nYou are reviewing one exact revision of this: ${A.about}\n\nThe checklist:\n${CHECKS[A.key].map((c) => `- ${c.key}: ${c.label}`).join('\n')}\n\n${VOTING} Every critical or major issue has to quote the book or the words of the items that show it. Judge the whole as well as its parts: items that are each reasonable can still add up to something weak or contradictory. Uncertainty that is stated honestly is not a fault. Material that the supplied text does not contain is not a fault either, as long as it is called not established.\n\n${LEDGER_RULES}`;

const inItem = (items: Item[], id: string, quote: string) => { const q = fold(quote).trim(); return q.length > 3 && fold(items.find((i) => i.id === id)?.text ?? '').includes(q); };

/** The book first and unchanged, so the service can reuse it for every agent and for the next artifact. */
export function bookPart(ctx: Ctx, pids: string[]): string {
  const p = ctx.project;
  const all = p.storyParagraphs().map((x) => x.p);
  const room = Math.min(400_000, inputBudget(ctx.settings) * 0.55);
  const size = (x: { text: string }) => tokens(x.text) + 8;
  if (all.reduce((n, x) => n + size(x), 0) < room) return `The original text:\n${bookText(all)}`;
  let left = room;
  return `Selected original passages. The whole text does not fit in one request:\n${bookText(around(p, uniq(pids), 1).filter((x) => (left -= size(x)) > 0))}`;
}

function material(ctx: Ctx, A: Adapter, items: Item[], rev: ArtifactRevision): { book: string; rest: string } {
  const p = ctx.project;
  const faults = A.faults?.(p) ?? [];
  return {
    book: bookPart(ctx, items.flatMap((i) => i.pids)),
    rest: [A.beside(p), researchText(p), decisionsText(p), block(`revision_${rev.id}`, items.map((i) => `${i.text}${i.fixed ? ` [${i.fixed}]` : ''}`).join('\n')), faults.length ? block('found_by_the_app', faults.map((f) => `${f.item}: ${f.text}`).join('\n')) : ''].filter(Boolean).join('\n'),
  };
}

async function reviewOnce(ctx: Ctx, A: Adapter, agent: AgentKey, rev: ArtifactRevision, whole = false): Promise<Gap[]> {
  const p = ctx.project;
  const items = A.items(p);
  const ids = new Set(items.map((i) => i.id));
  const mine = issuesOf(p, A.key).filter((i) => raisedBy(i).includes(agent) && ['open', 'revised', 'decided'].includes(i.status));
  const before = whole ? undefined : lastOf(p, A.key, agent);
  const changed = before ? changedSince(p, A, before.revision) : null;
  let scope: ArtifactReview['scope'];
  if (before && changed) {
    const reach = uniq([...changed, ...mine.flatMap((i) => i.entries ?? []), ...before.verdicts.filter((v) => !v.agrees).map((v) => v.item)]).filter((x) => ids.has(x));
    if (reach.length < ids.size) scope = { base: before.revision, items: reach, why: changed.map((x) => (ids.has(x) ? `${x} changed.` : `${x} was removed.`)) };
  }
  const judge = items.filter((i) => i.weighty && (!scope || scope.items.includes(i.id)));
  const kept = scope ? [...ids].filter((x) => !scope!.items.includes(x)) : [];
  const m = material(ctx, A, items, rev);
  const settledByUser = new Set(items.filter((i) => i.fixed).map((i) => i.id));
  const step = `council-${A.key}:${agent}`;
  const blocked = noResearch(ctx);
  const keys = CHECKS[A.key].map((c) => c.key);
  const defers = (v: ReviewAnswer) => deferenceFaults(agent, RESPONSIBLE[A.key], v.decision, mine.filter((i) => v.earlier_issues.some((e) => e.issue === i.id && e.status === 'stands')), v.issues.map(raised));
  let a: ReviewAnswer;
  try {
    a = await ask<ReviewAnswer>(ctx, {
      stage: 'council', step, agent, label: `${rev.id} ${ARTIFACT_LABEL[A.key].toLowerCase()}: ${agentName(agent)}`, system: REVIEW(A), schema: reviewSchema, maxTokens: 24_000,
      parts: [
        { text: m.book, cache: true }, { text: m.rest, cache: true },
        { text: [
          `${roleText(agent)}${methods(p, agent)}`, leadLine(agent, RESPONSIBLE[A.key]), A.focus ? `For this, look first at the following. ${A.focus[agent]}` : '',
          scopeNote(p) ? 'Only part of the book is supplied, by the user\'s choice. Judge it as that part.' : '',
          scope ? `You reviewed ${scope.base}. Since then: ${scope.why.join(' ') || 'nothing in it changed, but your issues were answered.'} Judge ${scope.items.join(', ') || 'only your earlier issues'} now, and whether the change contradicts anything else. Your judgment of the rest is on record and still stands.` : '',
          block('to_judge_one_by_one', judge.map((i) => i.id).join(', ')),
          settledByUser.size ? `The user has settled ${[...settledByUser].join(', ')}. Do not raise a critical or major issue against ${settledByUser.size === 1 ? 'it' : 'them'} unless you quote a passage that nobody has considered. The user then decides again.` : '',
          ledgerText(p, { artifact: A.key, reading: { rev: rev.id, agent } }),
          mine.length ? `${block('your_earlier_issues', mine.map((i) => `${i.id} [${i.severity}] ${about(i).join(', ')} ${i.title}: ${i.problem}${i.history.filter((x) => x.by !== agent && (x.by === 'user' || ['proposal', 'challenge', 'source'].includes(x.kind ?? ''))).map((x) => ` ${x.by === 'user' ? 'The user decided' : 'Reply'}: ${x.text}`).join('')}`).join('\n'))}\nFor each, look at the item as it is now and say whether it is resolved or still stands. Weigh a reply on its merits. Being asked again is not a reason to give way.` : 'You have no earlier issues, so earlier_issues is empty.',
          blocked ? `Nothing can be looked up now, so gaps is empty. If you lack outside knowledge, say so in your notes. (${blocked})` : 'If you lack general knowledge that an outside source has, name it under gaps. It is looked up without any mention of the book.',
          `Review ${rev.id} now.`,
        ].filter(Boolean).join('\n\n') },
      ],
      check: (v) => [
        ...keys.filter((k) => !v.checks.some((x) => x.check === k)).map((k) => `The checklist point ${k} is missing.`),
        ...judge.filter((i) => !v.verdicts.some((x) => x.item === i.id)).map((i) => `There is no verdict on ${i.id}.`),
        ...v.verdicts.filter((x) => !ids.has(x.item)).map((x) => `There is no item ${x.item}.`),
        ...v.verdicts.filter((x) => !x.agrees && ids.has(x.item) && !v.issues.some((i) => i.items.includes(x.item)) && !mine.some((i) => i.entries?.includes(x.item) && v.earlier_issues.some((e) => e.issue === i.id && e.status === 'stands'))).map((x) => `You disagree with ${x.item} but raise no issue about it.`),
        ...mine.filter((i) => !v.earlier_issues.some((e) => e.issue === i.id)).map((i) => `Say whether ${i.id} is resolved.`),
        ...v.earlier_issues.filter((e) => !mine.some((i) => i.id === e.issue)).map((e) => `${e.issue} is not one of your open issues.`),
        ...v.issues.flatMap((i) => [
          ...i.items.filter((x) => !ids.has(x)).map((x) => `"${i.title}": there is no item ${x}.`),
          ...evidenceFaults(p, raised(i), (item, q) => inItem(items, item, q)),
          ...(serious(i) && i.items.length && i.items.every((x) => settledByUser.has(x)) && !i.source.length ? [`"${i.title}": the user has settled this. Quote a passage that was not considered, or make it a note.`] : []),
          ...ledgerFaults(p, raised(i), agent, rev, kept, A.key),
        ]),
        ...(v.own_field.trim() ? [] : [NOT_CHECKED]), ...defers(v),
        ...(v.decision === 'revision' && !v.issues.length && !v.earlier_issues.some((e) => e.status === 'stands') ? ['You ask for a revision but name nothing that has to change.'] : []),
      ],
    });
  } catch (e) {
    if (!(e instanceof AnswerRejected) || !e.answer || !e.problems.every(bearable)) throw e;
    a = e.answer as ReviewAnswer;
  }
  const named = hear(p, { artifact: A.key, agent, rev, mine, said: { earlier: a.earlier_issues, issues: a.issues.map(raised) }, quoted: (item, q) => inItem(items, item, q) });
  // An objection to something the user settled is for the user to answer, never for the agents to carry out.
  for (const i of issuesOf(p, A.key).filter((x) => named.includes(x.id) && x.status === 'open' && serious(x) && x.entries?.length && x.entries.every((y) => settledByUser.has(y)))) escalate(p, i, rev.id, 'You had settled this. The agent now quotes a passage against it.', 'Keep my decision');
  // Its own field only. A defect it proved in another field stands in the way as an issue, not through its vote.
  const open = issuesOf(p, A.key).filter((i) => raisedBy(i).includes(agent) && blocking(i) && !i.confirmed?.includes(agent) && inField(agent, RESPONSIBLE[A.key], i.area));
  const kepts = (scope ? before!.verdicts.filter((v) => kept.includes(v.item) && !a.verdicts.some((x) => x.item === v.item)) : []).map((v) => ({ ...v, from: v.from ?? before!.revision }));
  const old = artifactReview(p, A.key, agent, rev.id);
  if (old) old.superseded = 'You asked for a new review of this revision.';
  // The project may have changed while the answer was on its way. A late answer stays on record and counts for nothing.
  const late = presentOf(p, A)?.id !== rev.id;
  p.agents.artifactReviews.push({
    artifact: A.key, agent, revision: rev.id, at: now(), stated: a.decision, decision: open.length ? 'revision' : a.decision, summary: a.summary, checks: a.checks.filter((c) => keys.includes(c.check)), verdicts: [...a.verdicts, ...kepts], issues: named, ...(scope ? { scope } : {}), policy: POLICY.version, roles: ROLES_VERSION, position: positionOf(agent),
    ...howGiven(RESPONSIBLE[A.key], open.length ? 'revision' : a.decision, a.own_field, defers(a)),
    ...(late ? { superseded: `${rev.id} changed before this answer arrived, so it cannot approve anything.` } : {}),
    ...(affirms(a.decision) && open.length ? { overruled: `The agent answered "${a.decision}", but its own ${open.map((i) => i.id).join(', ')} ${open.length === 1 ? 'is' : 'are'} not settled, so the app does not count it.` } : {}),
  });
  finish(ctx, step);
  await p.save('agents', 'checkpoints', 'requests');
  return a.gaps;
}
/** The fixed instructions of each kind of step, for telling when an update has changed them. */
export function lessonOf(A: Adapter, what: 'council' | 'mend'): unknown { return what === 'council' ? [REVIEW(A), reviewSchema] : MEND(A); }

// ---------- Corrections ----------

const mendSchemas = new Map<ArtifactKey, object>();
const mendSchema = (A: Adapter) => {
  let s = mendSchemas.get(A.key);
  if (!s) mendSchemas.set(A.key, (s = obj({
    changes: list(A.change() as Record<string, unknown>, 'Each item that changes, complete, with its id. An empty id adds an item'), remove: list(obj({ id: str(), why: str() })),
    answers: list(obj({ issue: str(), outcome: oneOf(['solved', 'contested-fact', 'contested-creative'], 'solved: your changes settle it. contested-fact: the book says otherwise. contested-creative: you judge it differently, and say why'), text: str('What you did, or why not'), source: refs })),
  })));
  return s;
};
interface MendAnswer<C> { changes: C[]; remove: { id: string; why: string }[]; answers: { issue: string; outcome: 'solved' | 'contested-fact' | 'contested-creative'; text: string; source: R }[] }

const MEND = (A: Adapter) => `${EDITOR}\n\nYou are one of six specialists. Something in the following falls in your field, and you correct it: ${A.about}\n\nChange as little as truly solves it and leave everything else alone. Return each changed item complete. Do not pretend to solve an issue. If the book contradicts it, contest it and quote the passage. If it is a matter of judgment on which you hold a different view for a good reason, contest it and give the reason. The agent that raised it will weigh your answer.\n\nThe review_ledger holds what has been tried and settled. Do not bring back something that was corrected.\n\n${A.rules}`;

export interface MendTask { lead: AgentKey; issues: AgentIssue[]; instruction: string; items?: string[]; step?: string }
/** What one agent changes, checked, but not stored yet. */
async function mendOne(ctx: Ctx, A: Adapter, t: MendTask): Promise<MendAnswer<object>> {
  const p = ctx.project;
  const items = A.items(p);
  const near = new Set([...(t.items ?? []), ...t.issues.flatMap((i) => i.entries ?? [])]);
  const fixed = new Map(items.filter((i) => i.fixed).map((i) => [i.id, i.fixed!]));
  const decided = new Set(t.issues.filter((i) => i.status === 'decided').flatMap((i) => i.entries ?? []));
  return ask<MendAnswer<object>>(ctx, {
    stage: 'council', step: t.step ?? `mend-${A.key}`, agent: t.lead, label: `Correct the ${ARTIFACT_LABEL[A.key].toLowerCase()}: ${[...near].slice(0, 6).join(', ') || agentName(t.lead)}`, system: MEND(A), schema: mendSchema(A), maxTokens: 48_000,
    parts: [
      { text: bookPart(ctx, items.flatMap((i) => i.pids)), cache: true },
      { text: [A.beside(p), researchText(p), decisionsText(p), block('all_items', items.map((i) => `${i.text}${i.fixed ? ` [${i.fixed}]` : ''}`).join('\n'))].filter(Boolean).join('\n') },
      { text: [
        `${roleText(t.lead)}${methods(p, t.lead)}`, ledgerText(p, { artifact: A.key, scenes: [...near], without: t.issues.map((i) => i.id) }),
        t.issues.length ? block('issues', t.issues.map((i) => `${i.id} [${i.severity}; ${i.area}] ${about(i).join(', ') || 'something is missing'}. ${i.title}: ${i.problem} Effect: ${i.effect} Suggested: ${i.correction}${i.refs.length ? ` (${i.refs.map((r) => `${r.pid} "${r.quote}"`).join('; ')})` : ''}${i.history.filter((x) => x.by === 'user' || ['source', 'stands', 'proposal', 'challenge'].includes(x.kind ?? '')).map((x) => ` ${x.by === 'user' ? 'THE USER DECIDED: ' : ''}${x.text}`).join('')}`).join('\n')) : '',
        t.instruction,
      ].filter(Boolean).join('\n\n') },
    ],
    check: (v) => {
      const ids = v.changes.map((c) => A.idOf(c));
      const removed = v.remove.map((x) => x.id);
      return [
        ...t.issues.filter((i) => !v.answers.some((x) => x.issue === i.id)).map((i) => `There is no answer to ${i.id}.`),
        ...v.answers.filter((x) => !t.issues.some((i) => i.id === x.issue)).map((x) => `${x.issue} is not one of the issues.`),
        ...v.answers.flatMap((x) => x.source.filter((s) => !p.checkRef(s).verified).map((s) => `${x.issue}: the words "${s.quote.slice(0, 80)}" are not in ${s.pid}.`)),
        ...v.answers.filter((x) => x.outcome === 'contested-fact' && !x.source.length).map((x) => `${x.issue}: quote the passage that shows it.`),
        ...[...ids, ...removed].filter((x) => x && !items.some((i) => i.id === x)).map((x) => `There is no item ${x}.`),
        ...[...ids, ...removed].filter((x) => fixed.has(x) && !decided.has(x)).map((x) => `${x} may not be changed: ${fixed.get(x)}.`),
        ...ids.filter((x, i) => x && ids.indexOf(x) !== i).map((x) => `${x} is there twice.`),
        ...(!v.changes.length && !v.remove.length && v.answers.some((x) => x.outcome === 'solved') && t.issues.every((i) => i.status !== 'decided') ? ['You call an issue solved but change nothing.'] : []),
        ...A.problems(p, v.changes, removed),
      ];
    },
  });
}

/** Works out every correction first, then stores them together. */
export async function mend(ctx: Ctx, A: Adapter, tasks: MendTask[], rev: string, guard: () => void, onStored?: () => void): Promise<void> {
  const p = ctx.project;
  const done: { t: MendTask; v: MendAnswer<object>; rulings: Map<string, Awaited<ReturnType<typeof sourceCheck>>> }[] = [];
  for (const [k, t] of tasks.entries()) {
    guard();
    ctx.progress.step(`Correcting the ${ARTIFACT_LABEL[A.key].toLowerCase()}`, agentName(t.lead), k, tasks.length);
    const v = await mendOne(ctx, A, t);
    const rulings: (typeof done)[number]['rulings'] = new Map();
    for (const x of v.answers.filter((y) => y.outcome === 'contested-fact')) {
      guard();
      const i = t.issues.find((y) => y.id === x.issue)!;
      rulings.set(i.id, await sourceCheck(ctx, { owner: i.agent, claim: `${i.title}: ${i.problem}`, objection: `${agentName(t.lead)}: ${x.text}`, refs: [...i.refs, ...x.source] }));
    }
    done.push({ t, v, rulings });
  }
  const ask4 = (i: AgentIssue, why: string) => { for (const k of raisedBy(i)) { const r = artifactReview(p, A.key, k, rev); if (r) r.superseded = why; } };
  for (const { t, v, rulings } of done) {
    if (v.changes.length || v.remove.length) A.apply(p, v.changes, v.remove, t.lead, t.issues.map((i) => i.id), t.instruction);
    for (const x of v.answers) {
      const i = t.issues.find((y) => y.id === x.issue)!;
      if (x.outcome === 'solved') { i.status = 'revised'; i.confirmed = []; note(i, t.lead, rev, 'proposal', x.text); if (!v.changes.length && !v.remove.length) ask4(i, `${i.id} was answered.`); continue; }
      if (x.outcome === 'contested-creative') { i.status = 'revised'; i.confirmed = []; note(i, t.lead, rev, 'challenge', x.text); ask4(i, `${i.id} was answered with a reason, and has to be weighed.`); continue; }
      const c = rulings.get(i.id)!;
      const cites = c.refs.map((r) => `${r.pid} "${r.quote}"`).join('; ');
      if (c.ruling === 'withdrawn' && c.refs.some((r) => r.verified)) {
        settle(i, 'withdrawn', i.agent, rev, c.reason);
        note(i, i.agent, rev, 'source', `Source check: withdrawn. ${c.reason} (${cites})`);
        ask4(i, `${i.id} was withdrawn after a source check.`);
      } else {
        i.status = 'open';
        i.correction = c.ruling === 'unsettled' ? 'The passages support both readings. Record both, and mark the point as open.' : i.correction;
        note(i, i.agent, rev, 'source', `Source check: ${c.ruling === 'stands' ? 'it stands' : 'the text allows both readings, so both are to be kept'}. ${c.reason} (${cites})`);
        i.failed = (i.failed ?? 0) + (c.ruling === 'stands' ? 1 : 0);
      }
    }
  }
  onStored?.();
  for (const s of uniq(tasks.map((t) => t.step ?? `mend-${A.key}`))) finish(ctx, s);
  await p.save('agents', 'flags', 'checkpoints', 'requests', ...A.parts);
}

/** One request for each agent that has something to correct. Issues about the same item stay together. */
function tasksFor(A: Adapter, p: Project, issues: AgentIssue[]): MendTask[] {
  const items = A.items(p);
  const rank = (i: AgentIssue) => SEVERITY.indexOf(i.severity);
  const groups: AgentIssue[][] = [];
  for (const i of issues) {
    const hit = groups.filter((g) => g.some((x) => x.entries?.some((e) => i.entries?.includes(e))));
    for (const g of hit) groups.splice(groups.indexOf(g), 1);
    groups.push([...hit.flat(), i]);
  }
  const by = new Map<AgentKey, AgentIssue[]>();
  for (const g of groups) {
    const worst = [...g].sort((a, b) => rank(a) - rank(b))[0];
    const lead = (A.byField ? undefined : items.find((x) => worst.entries?.includes(x.id))?.lead) ?? AREAS.find((a) => a.key === worst.area)!.lead;
    by.set(lead, [...(by.get(lead) ?? []), ...g]);
  }
  return [...by].map(([lead, issues]) => ({ lead, issues, instruction: '' }));
}

// ---------- The coordinated run ----------

/** What the app itself found is put into the ledger, so it is tracked and corrected like any other issue. */
function fileFaults(p: Project, A: Adapter, rev: string) {
  const found = A.faults?.(p) ?? [];
  const mine = issuesOf(p, A.key).filter((i) => i.history[0]?.by === 'app');
  for (const i of mine) if (unsettled(i) && i.status !== 'waiting' && !found.some((f) => f.text === i.problem)) settle(i, 'resolved', 'app', rev, 'The app no longer finds it.');
  for (const f of found) {
    const have = mine.find((i) => i.problem === f.text && unsettled(i));
    if (have) { if (have.status === 'revised') { have.status = 'open'; have.failed = (have.failed ?? 0) + 1; } continue; }
    // An agent may have called it solved. As long as the app still finds it, it is not.
    const closed = mine.find((i) => i.problem === f.text && i.status === 'resolved' && i.resolution?.revision === rev && i.resolution?.by !== 'app');
    if (closed) { closed.status = 'open'; delete closed.resolution; closed.confirmed = []; note(closed, 'app', rev, 'raised', 'The app still finds it, so it is open again.'); continue; }
    const lead = A.items(p).find((x) => x.id === f.item)?.lead ?? 'structure';
    const i: AgentIssue = { id: p.nextId('A'), artifact: A.key, entries: f.item ? [f.item] : [], agent: lead, revision: rev, area: f.area ?? 'continuity', severity: 'major', title: 'Found by the app', problem: f.text, effect: 'The record contradicts itself.', correction: 'Bring the items into line with each other.', scenes: [], affected: [], evidence: [], refs: [], status: 'open', history: [] };
    note(i, 'app', rev, 'raised', f.text);
    p.agents.issues.push(i);
  }
}

/** An objection made when only unanimity counted may have been a preference. Its agent is asked again under the present rule; a yes needs no second asking. */
export function hearAgain(reviews: { decision: Ballot; policy?: number; superseded?: string }[]) {
  for (const r of reviews) if (!r.superseded && !affirms(r.decision) && (r.policy ?? 1) < POLICY.version) r.superseded = 'Given when all six had to agree. The agent was asked again under the present rule.';
}

/** Has the agents agree on one artifact. Everything is saved as it happens, so it can stop anywhere and carry on. */
export async function runCouncil(ctx: Ctx, A: Adapter, again = false): Promise<AgentRun['status']> {
  const { project: p, progress } = ctx;
  const st = p.agents;
  const name = ARTIFACT_LABEL[A.key];
  if (!A.exists(p)) throw new UserError(`There is no ${name.toLowerCase()} yet.`);
  const outside = A.blocked?.(p) ?? [];
  if (outside.length) throw new UserError(outside[0]);
  const settleIt = (rev: ArtifactRevision) => { const c = councilOf(p, A); A.approved(p, rev, votesOf(c)); return c; };
  const at = councilOf(p, A);
  if (at.covered) return 'approved';
  if (at.approved) { settleIt(presentOf(p, A)!); recordHandoff(p, A.key, 'approved'); await p.save('agents', 'handoffs', ...A.parts); return 'approved'; }
  // What the user meant as their final word is not taken up again unless they ask, or decided something new about it.
  // What they accepted only to look further, or before the app asked which it was, is reviewed like anything else.
  if (A.accepted?.(p)?.purpose === 'final' && !again && !(A.stale?.(p) ?? []).length && !issuesOf(p, A.key).some((i) => i.status === 'decided')) return 'approved';
  let run = st.runs.filter((x) => x.artifact === A.key).at(-1);
  if (run?.status !== 'running') {
    run = { id: p.nextId('RUN'), artifact: A.key, startedAt: now(), status: 'running', rounds: 0, usageFrom: p.usage.length };
    st.runs.push(run);
    await p.save('agents');
  }
  const r = run;
  const guard = () => { progress.check(); withinBudget(ctx, r); };
  const end = async (status: AgentRun['status'], text: string, next: string) => {
    Object.assign(r, { status, endedAt: now(), outcome: { text, next } });
    recordHandoff(p, A.key, status === 'approved' ? 'approved' : status === 'limit' ? 'limit' : 'waiting');
    await p.save('agents', 'flags', 'handoffs', ...A.parts);
    progress.log(text, status === 'approved' ? 'info' : 'warn');
    return status;
  };
  const askUser = () => { const n = openQuestions(p, A.key).length; return end('waiting', `${name}: ${n === 1 ? '1 decision needs' : `${n} decisions need`} you before the agents can go on.`, `Settle ${n === 1 ? 'it' : 'them'} under Editorial council, Decisions, then continue. The agents carry on from here.`); };
  try {
    for (;;) {
      if (openQuestions(p, A.key).length) return await askUser();
      const decided = issuesOf(p, A.key).filter((i) => i.status === 'decided');
      if (decided.length) { await mend(ctx, A, tasksFor(A, p, decided), presentOf(p, A)?.id ?? revisionsOf(p, A.key).at(-1)?.id ?? '', guard); continue; }
      guard();
      await A.refresh?.(ctx, guard);
      if (openQuestions(p, A.key).length) return await askUser();
      const held = A.blocked?.(p) ?? [];
      if (held.length) return await end('waiting', `${name}: ${held[0]}`, 'Continue once that is settled.');
      const rev = openRev(p, A, r.rounds ? `Round ${r.rounds + 1}, after corrections` : revisionsOf(p, A.key).length ? 'After a change' : 'First version');
      fileFaults(p, A, rev.id);
      await p.save('agents', ...A.parts);
      const pass = r.rounds + 1;
      const gaps: { gap: Gap; by: AgentKey }[] = [];
      hearAgain(st.artifactReviews.filter((x) => x.artifact === A.key && x.revision === rev.id));
      for (const [i, a] of AGENTS.entries()) {
        if (artifactReview(p, A.key, a.key, rev.id)) continue;
        guard();
        progress.step(`${name}: round ${pass} of up to ${st.limits.maxRounds}, ${rev.id}`, a.name, i, AGENTS.length);
        gaps.push(...(await reviewOnce(ctx, A, a.key, rev)).map((gap) => ({ gap, by: a.key })));
        if (presentOf(p, A)?.id !== rev.id) break;
      }
      // Something changed while they were reading. What they said about the old state cannot settle the new one.
      if (presentOf(p, A)?.id !== rev.id) continue;
      const found = await fillGaps(ctx, gaps);
      if (found.length) {
        // Only the agent that asked reads it again, now with the answer in front of it.
        for (const by of uniq(found.map((x) => x.by))) { const v = artifactReview(p, A.key, by, rev.id); if (v) v.superseded = `What it asked was looked up: ${found.filter((x) => x.by === by).map((x) => x.r.id).join(', ')}.`; }
        await p.save('agents');
        continue;
      }
      if (councilOf(p, A).approved) {
        const c = settleIt(rev);
        reserveRest(p, A.key, rev.id, c);
        const left = issuesOf(p, A.key).filter((i) => i.status === 'open' || (i.status === 'reserved' && i.resolution?.revision === rev.id)).length;
        return await end('approved', `${name}: ${approvalLabel(c.approvals.length).toLowerCase()}, ${rev.id}.${left ? ` ${left === 1 ? '1 smaller point stays' : `${left} smaller points stay`} on record.` : ''}`, 'You can inspect it, correct it, or have a point considered again at any time.');
      }
      fileFaults(p, A, rev.id);
      const firm = new Set(AGENTS.filter((a) => !affirms(artifactReview(p, A.key, a.key, rev.id)?.decision)).map((a) => a.key));
      const todo = issuesOf(p, A.key).filter((i) => i.status === 'open' && (serious(i) || (i.severity !== 'note' && raisedBy(i).some((k) => firm.has(k))) || (i.severity === 'note' && firm.has(i.agent) && i.revision === rev.id)));
      if (pass >= st.limits.maxRounds) {
        for (const i of todo.filter(blocking)) escalate(p, i, rev.id, `The agents did not settle it within ${st.limits.maxRounds} review rounds.`);
        const c = councilOf(p, A);
        const n = openQuestions(p, A.key).length;
        return await end('limit', `${name}: the limit of ${st.limits.maxRounds} review rounds was reached. ${rev.id} has ${c.approvals.length} of ${POLICY.seats} votes and is not approved. ${POLICY.needed} are needed, with no proven defect open.`, n ? 'Settle what is under Decisions, then continue. Or accept it as it stands.' : 'Continue to give the agents more rounds, or accept it as it stands.');
      }
      const stuck = todo.filter((i) => serious(i) && (i.failed ?? 0) >= 2);
      // Only a proven defect goes to the user. A preference that has been answered twice is put on record and holds nobody up.
      const proof = stuck.filter(blocking);
      for (const i of proof) escalate(p, i, rev.id, `${i.failed} attempts have not satisfied the agents that raised it.`);
      const rest = todo.filter((i) => !(serious(i) && (i.failed ?? 0) >= 2));
      if (!proof.length && stuck.length) for (const i of stuck) settle(i, 'reserved', 'app', rev.id, `Answered ${i.failed} times without satisfying the agent that raised it. It rests on a preference, or on nothing the app could find, so it is recorded and does not hold up the vote.`);
      if (proof.length || openQuestions(p, A.key).length) { await p.save('agents'); return await askUser(); }
      if (!rest.length) { const c = councilOf(p, A); return await end('limit', `${name}: ${rev.id} has ${c.approvals.length} of ${POLICY.seats} votes, and ${POLICY.needed} are needed. ${[...firm].map(agentName).join(', ') || 'One agent'} did not approve it, but named nothing more that can be corrected.`, 'Read those reviews, change the item yourself, or accept it as it stands.'); }
      await mend(ctx, A, tasksFor(A, p, rest), rev.id, guard, () => { r.rounds++; });
    }
  } catch (e) {
    if (!(e instanceof RunLimit)) throw e;
    return end('limit', `${name}: ${e.message} It is not approved.`, 'Everything done so far is saved. Raise the limit and continue, or accept it as it stands.');
  }
}

/** Has one agent review the present revision again, on the user's word. */
export async function reviewOne(ctx: Ctx, A: Adapter, agent: AgentKey): Promise<void> {
  const p = ctx.project;
  const rev = openRev(p, A, 'One agent was asked to review it');
  ctx.progress.step(ARTIFACT_LABEL[A.key], agentName(agent), 0, 1);
  await fillGaps(ctx, (await reviewOnce(ctx, A, agent, rev, true)).map((gap) => ({ gap, by: agent })));
  const c = councilOf(p, A);
  if (c.approved) { A.approved(p, rev, votesOf(c)); reserveRest(p, A.key, rev.id, c); recordHandoff(p, A.key, 'approved'); await p.save('agents', 'handoffs', ...A.parts); }
}

/** The user wants a point looked at again. It goes to the agent that answers for it as the user's instruction. */
export function reconsider(p: Project, A: Adapter, item: string, text: string) {
  const x = A.items(p).find((i) => i.id === item);
  if (!x) throw new UserError('That item was not found.');
  if (!text.trim()) throw new UserError('Say what should be considered again.');
  const rev = presentOf(p, A)?.id ?? revisionsOf(p, A.key).at(-1)?.id ?? '';
  const i: AgentIssue = { id: p.nextId('A'), artifact: A.key, entries: [item], agent: x.lead, revision: rev, area: 'fidelity', severity: 'major', title: 'You asked for this to be considered again', problem: text.trim(), effect: '', correction: text.trim(), scenes: [], affected: [], evidence: [], refs: [], status: 'decided', history: [] };
  note(i, 'user', rev, 'decision', text.trim());
  p.agents.issues.push(i);
  return i.id;
}

export const questionFor = (p: Project, artifact: ArtifactKey, q: Pick<AgentQuestion, 'question' | 'why' | 'entries' | 'options' | 'recommended'> & { refs: SourceRef[]; by: AgentKey }): AgentQuestion => ({
  id: p.nextId('D'), stage: artifact, kind: 'change', question: q.question, why: q.why, raisedBy: [q.by], scenes: [], entries: q.entries, refs: q.refs, options: q.options, recommended: q.recommended, issues: [], at: now(), earlier: [],
});
