import type { AgentKey, AgentLimits, AgentQuestion, AgentReview, AgentState, Consensus, SceneContinuity, ScreenplayRevision } from '../../shared/types';
import { AGENTS, agentShort } from '../../shared/agents';
import { approvalLabel, blocking, tally } from '../../shared/approval';
import { COUNCIL_LABEL } from '../../shared/labels';
import { block } from '../ai/prompts';
import { sourceFor } from '../pipeline/draft';
import { chainBasis } from '../pipeline/handoffs';
import { itemHash, planHash } from '../pipeline/plan';
import type { Project } from '../project';
import { currentScript, scriptHash } from '../screenplay/script';
import { now, sha, stable, uniq } from '../util';

export const LIMITS: AgentLimits = { maxRounds: 3, spend: 15, requests: 60, revisions: 'automatic', minutes: 0, research: 8 };
export const emptyAgents = (): AgentState => ({ studies: [], challenged: [], proposals: [], revisions: [], reviews: [], issues: [], questions: [], runs: [], limits: { ...LIMITS }, artifactRevisions: [], artifactReviews: [] });

const briefParts = (p: Project) => (p.brief ? [p.brief.runtime, p.brief.audience, p.brief.genre, p.brief.tone, p.brief.fidelity, p.brief.boundaries, p.brief.scope, p.brief.essentials, ...(p.brief.look?.trim() ? [p.brief.look] : [])] : '');
const entryParts = (e: NonNullable<Project['bible']>['entries'][number]) => [e.id, e.title, e.summary, e.details, e.basis, e.mustPreserve, e.filmChange?.approved ? e.filmChange.text : '', ...(e.kind ? [e.kind, e.uncertainty ?? ''] : [])];

/** How revisions were fingerprinted before 1.2. Kept so that approvals given then still count. */
function oldHash(p: Project): string {
  return sha(stable([
    scriptHash(currentScript(p)), p.approvedPlan ? planHash(p.approvedPlan) : '', briefParts(p), (p.bible?.entries ?? []).map(entryParts),
    p.agents.questions.filter((q) => q.answer).map((q) => [q.id, q.answer!.text, q.answer!.note]),
  ]), 24);
}

/** Everything an approval rests on, one fingerprint for each thing. If any of them changes, the approval no longer counts as it stands. */
function basisParts(p: Project): Record<string, string> {
  const h = (v: unknown) => sha(stable(v), 16);
  const plan = p.approvedPlan;
  return {
    film: h([briefParts(p), plan?.structureNote ?? '', plan?.omissions.map(itemHash) ?? []]),
    order: h(plan?.scenes.map((s) => s.id) ?? []),
    ...Object.fromEntries(currentScript(p).map((s) => [`scene:${s.sceneId}`, h(s.elements)])),
    ...Object.fromEntries((plan?.scenes ?? []).flatMap((s) => [[`plan:${s.id}`, itemHash(s)], [`source:${s.id}`, h(sourceFor(p, s).map((x) => [x.id, x.text]))]])),
    ...Object.fromEntries((p.bible?.entries ?? []).map((e) => [`entry:${e.id}`, h(entryParts(e))])),
    // Clothes, movement and look follow the approved screenplay. They rest on it, and it does not rest on them.
    ...(p.handoffs.mandate ? { mandate: h(chainBasis(p)!.mandate) } : {}),
    ...Object.fromEntries((plan?.scenes ?? []).filter((s) => s.beat || s.visual).map((s) => [`visual:${s.id}`, h([s.beat ?? null, s.visual ? { ...s.visual, madeFrom: '' } : null])])),
    // A decision about the reading, the bible or the plan reaches the screenplay through what it changed there.
    ...Object.fromEntries(p.agents.questions.filter((q) => q.answer && (q.stage === 'study' || q.stage === 'review')).map((q) => [`decision:${q.id}`, h([q.answer!.text, q.answer!.note])])),
  };
}
const hashOf = (parts: Record<string, string>) => sha(stable(parts), 24);
/** Until 1.5 a revision also covered the wardrobe. Without that part it is the same text, judged against the same records. */
const hashes = new WeakMap<object, string>();
function hashOfRevision(v: ScreenplayRevision): string {
  if (!Object.keys(v.parts!).some((k) => k.startsWith('look:'))) return v.hash;
  let h = hashes.get(v);
  if (!h) hashes.set(v, (h = hashOf(Object.fromEntries(Object.entries(v.parts!).filter(([k]) => !k.startsWith('look:'))))));
  return h;
}

/** The revision that is exactly what the project holds now. Going back to an earlier text finds its earlier reviews again. */
export function presentRevision(p: Project): ScreenplayRevision | null {
  if (!p.agents.revisions.length) return null;
  const now = hashOf(basisParts(p));
  let old: string | undefined;
  return p.agents.revisions.findLast((v) => (v.parts ? hashOfRevision(v) === now : v.hash === (old ??= oldHash(p)))) ?? null;
}

/** Fixes the present state as a numbered revision, or returns the one that already describes it. */
export function openRevision(p: Project, why: string): ScreenplayRevision {
  const have = presentRevision(p);
  if (have) return have;
  const parts = basisParts(p);
  const rev: ScreenplayRevision = {
    id: p.nextId('V'), at: now(), hash: hashOf(parts), scriptHash: scriptHash(currentScript(p)), why, parts,
    scenes: Object.fromEntries(p.drafts.filter((d) => p.approvedPlan?.scenes.some((s) => s.id === d.sceneId)).map((d) => [d.sceneId, d.current])),
  };
  p.agents.revisions.push(rev);
  return rev;
}

export interface Changes {
  /** Scenes that something has changed underneath, and those that nothing has touched. */
  scenes: string[];
  kept: string[];
  why: string[];
}

/** Traces what has changed since a revision to the scenes it touches. Null when the revision is too old to tell. */
export function changesSince(p: Project, revision: string): Changes | null {
  const was = p.agents.revisions.find((v) => v.id === revision)?.parts;
  if (!was) return null;
  const is = basisParts(p);
  const plan = p.approvedPlan?.scenes ?? [];
  const every = plan.map((s) => s.id);
  const hit = new Set<string>();
  const say = new Map<string, string[]>();
  const all = (why: string) => { every.forEach((s) => hit.add(s)); say.set(`${why} That bears on every scene.`, []); };
  const some = (why: string, scenes: string[]) => { scenes.forEach((s) => hit.add(s)); say.set(why, uniq([...(say.get(why) ?? []), ...scenes])); };
  for (const k of uniq([...Object.keys(was), ...Object.keys(is)])) {
    if (was[k] === is[k] || k.startsWith('look:')) continue;
    const [kind, id] = k.split(':');
    if (kind === 'film') all('the brief or the overall plan changed.');
    else if (kind === 'order') all('scenes were added, removed or moved.');
    else if (kind === 'scene') some('the text changed in', [id].filter((s) => every.includes(s)));
    else if (kind === 'plan') some('the approved plan changed for', [id].filter((s) => every.includes(s)));
    else if (kind === 'mandate') all(was[k] ? 'the creative mandate changed.' : 'a creative mandate was approved.');
    else if (kind === 'visual') some('the beat or the visual treatment changed for', [id].filter((s) => every.includes(s)));
    else if (kind === 'source') some('the book text changed behind', [id].filter((s) => every.includes(s)));
    else if (kind === 'entry') {
      const uses = plan.filter((s) => s.serves.includes(id)).map((s) => s.id);
      if (uses.length) some(`the story bible entry ${id} changed, which is used in`, uses);
      else all(`the story bible entry ${id} changed, and no single scene carries it.`);
    } else {
      const q = p.agents.questions.find((x) => x.id === id);
      const about = q?.scenes.filter((s) => every.includes(s)) ?? [];
      if (about.length) some(`you decided ${id}, about`, about);
      else all(`you decided ${id}.`);
    }
  }
  const scenes = every.filter((s) => hit.has(s));
  return { scenes, kept: every.filter((s) => !hit.has(s)), why: [...say].filter(([w, x]) => x.length || w.endsWith('.')).map(([w, x]) => (x.length ? `${w} ${x.join(', ')}.` : w)) };
}

export const reviewOf = (p: Project, agent: AgentKey, revision: string): AgentReview | undefined => p.agents.reviews.find((r) => r.agent === agent && r.revision === revision && !r.superseded);
export const lastReview = (p: Project, agent: AgentKey): AgentReview | undefined => p.agents.reviews.filter((r) => r.agent === agent).at(-1);
export const openQuestions = (p: Project, stage?: AgentQuestion['stage']) => p.agents.questions.filter((q) => !q.answer && (!stage || q.stage === stage));
export const waitingProposals = (p: Project) => p.review.proposals.filter((x) => x.status === 'proposed' && x.agent);

/** Agreement is worked out here, from the records, every time it is shown or relied on. It is never stored. */
export function consensus(p: Project): Consensus {
  const rev = p.drafts.length ? presentRevision(p) : null;
  const why: string[] = [];
  if (!rev) {
    const last = p.agents.reviews.at(-1)?.revision;
    const d = last ? changesSince(p, last) : null;
    if (d) {
      why.push(`Since ${last} was reviewed, ${d.why.join(' ')}`);
      why.push(d.kept.length ? `The votes no longer cover ${d.scenes.join(', ')}. What the agents found about ${d.kept.join(', ')} is kept and is not paid for again.` : 'All six agents have to review it again.');
      return { revision: null, approved: false, approvals: [], against: [], reviewed: [], why, label: COUNCIL_LABEL.changed, affected: d.scenes, kept: d.kept };
    }
    if (last) why.push('The screenplay, or something it was judged against, changed after the last review. All six agents have to review it again.');
    else why.push('The agents have not reviewed the screenplay.');
    return { revision: null, approved: false, approvals: [], against: [], reviewed: [], why, label: last ? COUNCIL_LABEL.changed : COUNCIL_LABEL.waiting };
  }
  const t = tally(AGENTS.map((a) => { const r = reviewOf(p, a.key, rev.id); return { agent: a.key, decision: r?.decision, policy: r?.policy }; }), rev.id);
  why.push(...t.why);
  const open = p.agents.issues.filter((i) => !i.artifact && blocking(i));
  if (open.length) why.push(`${open.length === 1 ? '1 proven critical or major defect is' : `${open.length} proven critical or major defects are`} not settled. No majority can pass over ${open.length === 1 ? 'it' : 'them'}.`);
  const ask = openQuestions(p, 'review').length + waitingProposals(p).length;
  if (ask) why.push(`${ask === 1 ? '1 decision is' : `${ask} decisions are`} waiting for you.`);
  const approved = t.carried && !why.length;
  const run = p.agents.runs.filter((x) => !x.artifact).at(-1);
  const busy = run?.status === 'running' && p.job && ['running', 'pausing'].includes(p.job.status);
  const label = approved ? approvalLabel(t.affirmative.length) : busy ? (/^Correcting/.test(p.job!.operation) ? COUNCIL_LABEL.revising : COUNCIL_LABEL.reviewing) : ask ? COUNCIL_LABEL.user : run?.status === 'limit' ? COUNCIL_LABEL.limit : COUNCIL_LABEL.waiting;
  return { revision: rev.id, approved, why, label, approvals: t.affirmative, against: t.against, reviewed: AGENTS.map((a) => a.key).filter((k) => !t.missing.includes(k)) };
}

/** Recorded on open questions when the user takes something as it stands. It answers nothing in particular, so it is not passed on as a decision. */
export const ACCEPTED = 'You accepted it as it stands.';
export const decisionsText = (p: Project) => block('decisions_by_the_user', p.agents.questions.filter((q) => q.answer && q.answer.text !== ACCEPTED).map((q) => `${q.id}${q.scenes.length || q.entries?.length ? ` (${[...q.scenes, ...(q.entries ?? [])].join(', ')})` : ''} ${q.question} DECIDED: ${q.answer!.text}${q.answer!.note ? ` Note: ${q.answer!.note}` : ''}`).join('\n'));

/** What the six found before planning, for the bible and the plan to be built from. */
export function studiesText(p: Project, withProposals: boolean): string {
  const a = p.agents;
  if (!a.studies.length) return '';
  const R = (r: { pid: string; quote: string }[]) => r.map((x) => `${x.pid} "${x.quote}"`).join('; ');
  const findings = a.studies.map((s) => `${agentShort(s.agent)}: ${s.summary}\n${s.findings.map((f) => `- [${f.basis}] ${f.point} (${R(f.refs)})`).join('\n')}${s.questions.length ? `\nLeft open: ${s.questions.map((q) => `${q.question}${q.later ? ' (needs later source material)' : ''}`).join(' ')}` : ''}`).join('\n\n');
  const proposals = a.proposals.filter((x) => x.status !== 'withdrawn').map((x) => `${x.id} by ${agentShort(x.agent)}, on ${x.topic}: ${x.choice} Because: ${x.reason} Gained: ${x.gained} Lost: ${x.lost} Preserved by: ${x.preservedBy}${x.replies.filter((r) => r.stance !== 'agree').map((r) => ` ${agentShort(r.agent)} ${r.stance === 'object' ? 'objected' : 'had a concern'}: ${r.reason}${r.alternative ? ` Instead: ${r.alternative}` : ''}`).join('')}${x.outcome ? ` Outcome: ${x.outcome}` : ''}`).join('\n');
  return `\n${block('independent_findings_of_the_specialists', findings)}${withProposals ? `\n${block('adaptation_proposals', proposals)}\nThe proposals are suggestions for the film, not facts about the book. Weigh them, and mark any you adopt that changes the book as a major change. Where two agents still differ over one, choose, and answer the objection in the explanation of the scene.` : ''}`;
}

export function storeContinuity(p: Project, sceneId: string, c: SceneContinuity) {
  const d = p.drafts.find((x) => x.sceneId === sceneId);
  if (!d) return;
  d.continuity = c;
  d.notesFromVersion = d.current;
}
