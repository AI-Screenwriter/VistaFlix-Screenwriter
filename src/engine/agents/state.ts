import type { AgentKey, AgentLimits, AgentQuestion, AgentReview, AgentState, Consensus, SceneContinuity, ScreenplayRevision } from '../../shared/types';
import { AGENTS, agentShort, serious, unsettled } from '../../shared/agents';
import { block } from '../ai/prompts';
import { planHash } from '../pipeline/plan';
import type { Project } from '../project';
import { currentScript, scriptHash } from '../screenplay/script';
import { now, sha, stable } from '../util';

export const LIMITS: AgentLimits = { maxRounds: 3, spend: 15, requests: 60, revisions: 'automatic' };
export const emptyAgents = (): AgentState => ({ studies: [], challenged: [], proposals: [], revisions: [], reviews: [], issues: [], questions: [], runs: [], limits: { ...LIMITS } });

/** Everything an approval rests on. If any of it changes, so does this, and the approval no longer counts. */
export function basisHash(p: Project): string {
  return sha(stable([
    scriptHash(currentScript(p)),
    p.approvedPlan ? planHash(p.approvedPlan) : '',
    p.brief ? [p.brief.runtime, p.brief.audience, p.brief.genre, p.brief.tone, p.brief.fidelity, p.brief.boundaries, p.brief.scope, p.brief.essentials] : '',
    (p.bible?.entries ?? []).map((e) => [e.id, e.title, e.summary, e.details, e.basis, e.mustPreserve, e.filmChange?.approved ? e.filmChange.text : '']),
    p.agents.questions.filter((q) => q.answer).map((q) => [q.id, q.answer!.text, q.answer!.note]),
  ]), 24);
}

/** The reviewed revision that is exactly what the project holds now. */
export function presentRevision(p: Project): ScreenplayRevision | null {
  const last = p.agents.revisions.at(-1);
  return last && last.hash === basisHash(p) ? last : null;
}

/** Fixes the present state as a numbered revision, or returns the one that already describes it. */
export function openRevision(p: Project, why: string): ScreenplayRevision {
  const have = presentRevision(p);
  if (have) return have;
  const rev: ScreenplayRevision = {
    id: p.nextId('V'), at: now(), hash: basisHash(p), scriptHash: scriptHash(currentScript(p)), why,
    scenes: Object.fromEntries(p.drafts.filter((d) => p.approvedPlan?.scenes.some((s) => s.id === d.sceneId)).map((d) => [d.sceneId, d.current])),
  };
  p.agents.revisions.push(rev);
  return rev;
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
    if (p.agents.reviews.length) why.push('The screenplay, or something it was judged against, changed after the last review. All five agents have to review it again.');
    else why.push('The agents have not reviewed the screenplay.');
    return { revision: null, approved: false, approvals: [], reviewed: [], why };
  }
  const reviews = AGENTS.map((a) => ({ a, r: reviewOf(p, a.key, rev.id) }));
  const missing = reviews.filter((x) => !x.r).map((x) => x.a.short);
  if (missing.length) why.push(`${missing.join(', ')} ${missing.length === 1 ? 'has' : 'have'} not reviewed ${rev.id}.`);
  const against = reviews.filter((x) => x.r && x.r.decision !== 'approved').map((x) => x.a.short);
  if (against.length) why.push(`${against.join(', ')} ${against.length === 1 ? 'does' : 'do'} not approve ${rev.id}.`);
  const open = p.agents.issues.filter((i) => serious(i) && unsettled(i));
  if (open.length) why.push(`${open.length === 1 ? '1 critical or major issue is' : `${open.length} critical or major issues are`} not settled.`);
  const ask = openQuestions(p, 'review').length + waitingProposals(p).length;
  if (ask) why.push(`${ask === 1 ? '1 decision is' : `${ask} decisions are`} waiting for you.`);
  return {
    revision: rev.id, approved: !why.length, why,
    approvals: reviews.filter((x) => x.r?.decision === 'approved').map((x) => x.a.key),
    reviewed: reviews.filter((x) => x.r).map((x) => x.a.key),
  };
}

export const decisionsText = (p: Project) => block('decisions_by_the_user', p.agents.questions.filter((q) => q.answer).map((q) => `${q.id}${q.scenes.length ? ` (${q.scenes.join(', ')})` : ''} ${q.question} DECIDED: ${q.answer!.text}${q.answer!.note ? ` Note: ${q.answer!.note}` : ''}`).join('\n'));

/** What the five found before planning, for the bible and the plan to be built from. */
export function studiesText(p: Project, withProposals: boolean): string {
  const a = p.agents;
  if (!a.studies.length) return '';
  const R = (r: { pid: string; quote: string }[]) => r.map((x) => `${x.pid} "${x.quote}"`).join('; ');
  const findings = a.studies.map((s) => `${agentShort(s.agent)}: ${s.summary}\n${s.findings.map((f) => `- [${f.basis}] ${f.point} (${R(f.refs)})`).join('\n')}${s.questions.length ? `\nLeft open: ${s.questions.map((q) => `${q.question}${q.later ? ' (needs later source material)' : ''}`).join(' ')}` : ''}`).join('\n\n');
  const proposals = a.proposals.filter((x) => x.status !== 'withdrawn').map((x) => `${x.id} by ${agentShort(x.agent)}, on ${x.topic}: ${x.choice} Because: ${x.reason} Gained: ${x.gained} Lost: ${x.lost} Preserved by: ${x.preservedBy}${x.replies.filter((r) => r.stance !== 'agree').map((r) => ` ${agentShort(r.agent)} ${r.stance === 'object' ? 'objected' : 'had a concern'}: ${r.reason}${r.alternative ? ` Instead: ${r.alternative}` : ''}`).join('')}${x.outcome ? ` Outcome: ${x.outcome}` : ''}`).join('\n');
  return `\n${block('independent_findings_of_the_five_editors', findings)}${withProposals ? `\n${block('adaptation_proposals', proposals)}\nThe proposals are suggestions for the film, not facts about the book. Weigh them, and mark any you adopt that changes the book as a major change. ${decisionsText(p)}` : ''}`;
}

export function storeContinuity(p: Project, sceneId: string, c: SceneContinuity) {
  const d = p.drafts.find((x) => x.sceneId === sceneId);
  if (!d) return;
  d.continuity = c;
  d.notesFromVersion = d.current;
}
