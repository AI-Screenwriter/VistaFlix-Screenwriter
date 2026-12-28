import type { AgentIssue, AgentKey, Ballot, Requirement, Settled } from './types';
import { AGENTS, agentShort, serious, unsettled } from './agents';

/**
 * The one rule for every approval: six recorded outcomes for the same revision, at least four of them
 * affirmative, and no proven defect left open. The background work, the screens, a retry and a resumed run all
 * ask this file, so none of them can come to a different answer. The threshold never shrinks when an agent fails.
 */
export const POLICY = { version: 2, seats: 6, needed: 4 } as const;

export const AFFIRMATIVE: Ballot[] = ['approved', 'acceptable', 'supports'];
export const affirms = (b: Ballot | undefined) => !!b && AFFIRMATIVE.includes(b);

export const REQUIREMENTS: { key: Requirement; label: string }[] = [
  { key: 'source-fidelity', label: 'Fidelity to the book' }, { key: 'cause-and-effect', label: 'Cause and effect' }, { key: 'continuity', label: 'Continuity' },
  { key: 'required-coverage', label: 'Required coverage' }, { key: 'user-lock', label: 'A lock or decision by the user' }, { key: 'character-knowledge', label: 'What a character or the audience can know' },
  { key: 'format', label: 'Screenplay format and completeness' }, { key: 'preference', label: 'A creative preference' },
];
/** What each answer means. The first three count as a yes. */
export const BALLOTS = 'approved: you would stand behind this exact revision. acceptable: it is sound within your expertise, whatever you might have preferred. supports: your field is hardly touched, you looked for a conflict with it and found none, and you support the specialist responsible. revision: something has to change first';
export const REQUIREMENT = `What the concern touches. ${REQUIREMENTS.map((r) => r.key).join(', ')}. Use preference for anything another good writer could decide differently`;
export const requirementLabel = (k: Requirement) => REQUIREMENTS.find((r) => r.key === k)!.label;

/** At least one passage or line that the app itself found where the agent said it was. */
export const proven = (i: Pick<AgentIssue, 'refs' | 'evidence'>) => i.refs.some((r) => r.verified) || i.evidence.some((e) => e.verified);
/**
 * Whether an open point stops an approval, whatever the majority says. It has to touch a requirement and rest on
 * evidence the app could find. A point without a requirement comes from the app's own checks, from the user, or from
 * a review made under the earlier rule, and keeps its full weight.
 */
export const blocking = (i: Pick<AgentIssue, 'severity' | 'status' | 'requirement' | 'refs' | 'evidence'>) =>
  serious(i) && unsettled(i) && (!i.requirement || (i.requirement !== 'preference' && proven(i)));

export interface Vote { agent: AgentKey; decision?: Ballot; policy?: number }
export interface Tally { affirmative: AgentKey[]; against: AgentKey[]; missing: AgentKey[]; /** Objections given under the rule of unanimity. They are heard again before a majority can count. */ earlier: AgentKey[]; carried: boolean; why: string[] }

export function tally(votes: Vote[], revision: string): Tally {
  const of = (k: AgentKey) => votes.find((v) => v.agent === k);
  const seats = AGENTS.map((a) => a.key);
  const affirmative = seats.filter((k) => affirms(of(k)?.decision));
  const missing = seats.filter((k) => !of(k)?.decision);
  const against = seats.filter((k) => of(k)?.decision && !affirms(of(k)!.decision));
  const earlier = against.filter((k) => (of(k)!.policy ?? 1) < POLICY.version);
  const names = (x: AgentKey[]) => x.map(agentShort).join(', ');
  const why: string[] = [];
  if (missing.length) why.push(`${names(missing)} ${missing.length === 1 ? 'has' : 'have'} not reviewed ${revision}. All six outcomes have to be on record.`);
  if (earlier.length) why.push(`${names(earlier)} objected to ${revision} under the earlier rule, and ${earlier.length === 1 ? 'is' : 'are'} asked again.`);
  if (affirmative.length < POLICY.needed && !missing.length) why.push(`${affirmative.length} of ${POLICY.seats} approve ${revision}. At least ${POLICY.needed} have to. ${names(against)} ${against.length === 1 ? 'does' : 'do'} not.`);
  return { affirmative, against, missing, earlier, carried: !missing.length && !earlier.length && affirmative.length >= POLICY.needed, why };
}

/** The only words for an approval. "All six" is said only when six said yes. */
export const approvalLabel = (yes: number) => (yes >= POLICY.seats ? 'Approved by all six agents' : `Approved by majority — ${yes}/${POLICY.seats}`);
export const OVERRIDE_LABEL = 'Manual override: council review incomplete or overridden';
/** How a stored approval is named. Approvals from before there were six agents, or before the majority rule, keep their own terms. */
export function settledLabel(s: Pick<Settled, 'by' | 'team' | 'votes'>): string {
  if (s.by === 'user') return OVERRIDE_LABEL;
  if (s.votes) return approvalLabel(s.votes.for.length);
  return s.team === 5 ? 'Approved by all five agents of an earlier version' : 'Approved by all six agents';
}
