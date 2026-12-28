import type { AgentIssue, AgentKey, AgentQuestion, AreaKey, ArtifactKey, Ballot, Council, LedgerEntry, ReopenGround, Requirement, ReviewTerms, SourceRef } from '../../shared/types';
import { agentName, agentShort, AREAS, GROUND_LABEL, ISSUE_STATUS_LABEL, raisedBy, serious, unsettled } from '../../shared/agents';
import { blocking, deference, DISSENT, proven } from '../../shared/approval';
import { ARTIFACT_LABEL } from '../../shared/labels';
import { block } from '../ai/prompts';
import type { Project } from '../project';
import { fold, now, uniq } from '../util';

/**
 * The shared record of every issue: who raised it, what was proposed and answered, how it was settled and why.
 * Every agent is given it before it objects to a later revision or corrects a scene. What the others say about
 * the revision under review is held back, so that six reviews stay six opinions.
 */
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** Said of every objection that is set aside only because the user took the whole as it stands. */
export const TAKEN = 'You accepted the ';
/** What an issue is about: scenes of the screenplay, or items of an earlier artifact. */
export const about = (i: { scenes: string[]; entries?: string[] }) => [...i.scenes, ...(i.entries ?? [])];
export const issuesOf = (p: Project, artifact?: ArtifactKey) => p.agents.issues.filter((i) => i.artifact === artifact);
/** A numbered state of the screenplay or of an earlier artifact. */
interface Rev { id: string; parts?: Record<string, string>; scenes?: Record<string, number> }
const revOf = (p: Project, artifact: ArtifactKey | undefined, id: string | undefined): Rev | undefined => (artifact ? p.agents.artifactRevisions : p.agents.revisions).find((v) => v.id === id);
const who = (by: LedgerEntry['by']) => (by === 'user' ? 'The user' : by === 'app' ? 'The app' : agentShort(by));

export function note(i: AgentIssue, by: LedgerEntry['by'], revision: string, kind: NonNullable<LedgerEntry['kind']>, text: string) {
  i.history.push({ at: now(), by, revision, kind, text });
}
export function settle(i: AgentIssue, status: 'resolved' | 'withdrawn' | 'set-aside' | 'reserved', by: LedgerEntry['by'], revision: string, text: string) {
  i.status = status;
  i.resolution = { at: now(), revision, by, text };
}

/** What this agent may see: nothing that another agent has said about the revision it is reading. */
function visible(p: Project, reading?: { rev: string; agent: AgentKey }, artifact?: ArtifactKey) {
  return issuesOf(p, artifact).flatMap((i) => {
    if (!reading) return [{ i, history: i.history, live: false }];
    const theirs = (h: { by: LedgerEntry['by']; revision: string }) => h.revision === reading.rev && h.by !== reading.agent && h.by !== 'user' && h.by !== 'app';
    if (i.revision === reading.rev && !raisedBy(i).includes(reading.agent)) return [];
    const history = i.history.filter((h) => !theirs(h));
    return [{ i, history, live: history.length < i.history.length }];
  });
}

export function ledgerText(p: Project, o: { reading?: { rev: string; agent: AgentKey }; scenes?: string[]; without?: string[]; artifact?: ArtifactKey } = {}): string {
  const near = (s: string[]) => !o.scenes || s.some((x) => o.scenes!.includes(x));
  const lines = visible(p, o.reading, o.artifact).filter(({ i }) => near([...about(i), ...i.affected]) && !o.without?.includes(i.id)).map(({ i, history, live }) => {
    const open = unsettled(i) || live;
    const by = o.reading ? raisedBy(i).filter((a) => a === i.agent || a === o.reading!.agent || history.some((h) => h.kind === 'linked' && h.by === a)) : raisedBy(i);
    const talk = history.filter((h) => !['raised', 'linked'].includes(h.kind ?? '') && !/^Raised on/.test(h.text)).slice(-6).map((h) => ` ${who(h.by)} on ${h.revision || 'no revision'}: ${cut(h.text, 280)}`).join('');
    return `${i.id} [${i.severity}; ${i.area}; ${live ? 'being checked on this revision' : ISSUE_STATUS_LABEL[i.status].toLowerCase()}] raised by ${by.map(agentShort).join(' and ')} on ${i.revision}, ${about(i).join(', ') || (i.artifact ? 'nothing in particular' : 'no scene')}. ${i.title}: ${cut(i.problem, open ? 600 : 300)}${i.refs.length ? ` Book: ${i.refs.slice(0, 4).map((r) => `${r.pid} "${cut(r.quote, 80)}"`).join('; ')}.` : ''}${talk}${i.resolution && !live ? ` SETTLED on ${i.resolution.revision}: ${cut(i.resolution.text, 300)}` : ''}`;
  });
  const choices = p.agents.proposals.filter((x) => x.outcome && !o.scenes).map((x) => `${x.id} [${x.status}] ${agentShort(x.agent)} proposed for the film, on ${x.topic}: ${cut(x.choice, 200)} Outcome: ${cut(x.outcome!, 200)}`);
  const turned = o.artifact ? [] : p.review.proposals.filter((x) => x.status === 'rejected' && near(x.scenes.map((s) => s.sceneId))).map((x) => `${x.id} a correction of ${x.scenes.map((s) => s.sceneId).join(', ')} that the user turned down: ${cut(x.scenes.map((s) => s.changeNote).join(' '), 240)}`);
  const text = [...lines, ...choices, ...turned].join('\n');
  const before = upstream(p, o.artifact);
  return [text ? block('review_ledger', text) : '', before].filter(Boolean).join('\n');
}

const ORDER: (ArtifactKey | undefined)[] = ['reading', 'bible', 'plan', 'design', undefined, 'guide'];
/** What was disputed and settled on the way here, by a source check or by the user, so it is not disputed again. */
function upstream(p: Project, artifact?: ArtifactKey): string {
  const lines = ORDER.slice(0, ORDER.indexOf(artifact)).flatMap((a) => issuesOf(p, a).filter((i) => i.resolution && (i.resolution.by === 'user' || i.status === 'withdrawn' || serious(i))).slice(-25)
    .map((i) => `${i.id} on the ${a ? ARTIFACT_LABEL[a].toLowerCase() : 'screenplay'}, ${about(i).join(', ')}. ${i.title}: ${cut(i.resolution!.text, 240)}`));
  return lines.length ? block('settled_earlier', lines.join('\n')) : '';
}

export const LEDGER_RULES = `The review_ledger is the shared record of what has been raised, tried and settled so far. Read it before you raise anything.
- If your concern is already there, do not raise it a second time as something new. Report it with same_as set to its id.
- A settled issue stays settled unless there is ground to reopen it: a passage of the book that was not considered (source-evidence), a change to what it is about since it was settled (revision), two passages or lines that contradict each other (contradiction), or a new decision by the user (instruction). Name the ground, and say under what_changed exactly what is new and why it matters.
- Earlier agreement never outranks the book. If you find a genuine error, reopen the issue with the passage that proves it.
- An issue that nobody has raised has same_as empty and ground none.`;

// ---------- Rules the app checks, whatever an agent says ----------

export interface Raised {
  area: AreaKey; severity: AgentIssue['severity']; title: string; problem: string; effect: string; correction: string; scenes: string[]; entries?: string[]; affected: string[]; quotes: { scene: string; quote: string }[]; source: { pid: string; quote: string }[];
  requirement?: Requirement; needs_later_source: boolean; same_as: string; ground: 'none' | ReopenGround; what_changed: string;
}
export const SETTLED: AgentIssue['status'][] = ['resolved', 'withdrawn', 'set-aside', 'later', 'reserved'];
export const LEDGER_FAULT = 'Ledger: ';
export const EVIDENCE_FAULT = 'Evidence: ';
const DEFERENCE_FAULT = 'Deference: ';
export const NOT_CHECKED = 'Say under own_field what you compared with your own field. An answer counts only after a real check.';
/** Faults an answer may keep after it has been asked to put them right. What they concern then holds nothing up. */
export const bearable = (x: string) => [LEDGER_FAULT, EVIDENCE_FAULT, DEFERENCE_FAULT].some((f) => x.startsWith(f));

/** Tells an agent who leads the decision, so that it knows whether it is judging its own field or another's. */
export const leadLine = (me: AgentKey, lead: AgentKey) => (me === lead
  ? 'You are the responsible specialist for this work and lead the decision on it.'
  : `The responsible specialist for this work is the ${agentName(lead)}. Your own responsibilities are those of your role${AREAS.some((a) => a.lead === me) ? `, and on the checklist: ${AREAS.filter((a) => a.lead === me).map((a) => a.key).join(', ')}` : ''}.`);
/** Holds an answer against the rule of deference, with its new issues and the earlier ones it says still stand. */
export const deferenceFaults = (me: AgentKey, lead: AgentKey, decision: Ballot, standing: AgentIssue[], fresh: Raised[]) => deference(me, lead, decision, [
  ...standing.map((i) => ({ title: i.title, area: i.area, requirement: i.requirement, shown: proven(i) })),
  ...fresh.map((x) => ({ title: x.title, area: x.area, requirement: x.requirement, shown: x.source.length + x.quotes.length > 0, conflict: serious(x) })),
]).map((t) => DEFERENCE_FAULT + t);
/** What is written down about how an answer was given. */
export const howGiven = (lead: AgentKey, decision: Ballot, checked: string, faults: string[]): Pick<ReviewTerms, 'checked' | 'supporting' | 'dissent'> => ({ checked, ...(decision === 'supports' ? { supporting: lead } : {}), ...(faults.length && decision === 'revision' ? { dissent: DISSENT } : {}) });

/**
 * What is missing before an objection can hold anything up. The agent is asked to supply it. If it cannot, its
 * review is still taken in, and the point stays on record as a reservation without stopping the work.
 */
export function evidenceFaults(p: Project, x: Raised, quoted: (where: string, quote: string) => boolean): string[] {
  const say = (t: string) => `${EVIDENCE_FAULT}"${x.title}": ${t}`;
  const lost = [...x.source.filter((r) => !p.checkRef(r).verified).map((r) => say(`the words "${cut(r.quote, 80)}" are not in ${r.pid}.`)), ...x.quotes.filter((q) => !quoted(q.scene, q.quote)).map((q) => say(`the words "${cut(q.quote, 80)}" are not in ${q.scene}.`))];
  if (!serious(x) || x.requirement === 'preference') return lost;
  return [
    ...lost, ...(x.source.length + x.quotes.length ? [] : [say(`it is ${x.severity} and has to quote the book or the words that show it. If nothing shows it, it is a preference or a minor point.`)]),
    ...(x.effect.trim() && x.correction.trim() ? [] : [say('say what it would do, and what would settle it.')]),
  ];
}

/** Once four have said yes and nothing proven is open, what is left stays on record as dissent and is not argued again without new ground. */
export function reserveRest(p: Project, artifact: ArtifactKey | undefined, rev: string, c: Pick<Council, 'approvals'>) {
  for (const i of issuesOf(p, artifact)) if (serious(i) && unsettled(i) && !blocking(i)) settle(i, 'reserved', 'app', rev, `${c.approvals.length} of 6 approved ${rev} with this on record. ${i.requirement === 'preference' ? 'It is a creative preference.' : proven(i) ? '' : 'The app could not find the evidence given for it.'}`.trim());
}

const bag = (s: string) => new Set(fold(s).match(/[\p{L}\p{N}']{4,}/gu) ?? []);
export function alike(a: string, b: string): number {
  const x = bag(a);
  const y = bag(b);
  const both = [...x].filter((w) => y.has(w)).length;
  return both ? both / Math.min(x.size, y.size) : 0;
}
const shares = (a: string, b: string) => { const x = fold(a); const y = fold(b); return x.length > 8 && y.length > 8 && (x.includes(y) || y.includes(x)); };

/** Whether two concerns are plainly the same one in other words. */
export function sameConcern(i: AgentIssue, x: Raised): boolean {
  const here = about(x);
  if (i.area !== x.area || !(about(i).some((s) => here.includes(s)) || (!about(i).length && !here.length))) return false;
  const words = alike(`${i.title} ${i.problem}`, `${x.title} ${x.problem}`);
  const quote = i.evidence.some((e) => x.quotes.some((q) => q.scene === e.sceneId && shares(e.quote, q.quote))) || i.refs.some((r) => x.source.some((q) => q.pid === r.pid && shares(r.quote, q.quote)));
  return words >= 0.7 || (quote && words >= 0.35);
}

/** What stands in the way of accepting this issue. Empty when it is new, linked, or reopened on real ground. */
export function ledgerFaults(p: Project, x: Raised, me: AgentKey, rev: Rev, kept: string[], artifact?: ArtifactKey): string[] {
  const seen = visible(p, { rev: rev.id, agent: me }, artifact).map((v) => v.i);
  const here = about(x);
  const say = (t: string) => [`${LEDGER_FAULT}"${x.title}": ${t}`];
  if (!x.same_as) {
    const twin = seen.find((i) => sameConcern(i, x));
    if (twin && !x.what_changed.trim()) return say(`this looks like ${twin.id}, which is ${ISSUE_STATUS_LABEL[twin.status].toLowerCase()}. If it is the same concern, set same_as to ${twin.id}. If it is a different one, say under what_changed how it differs.`);
    if (here.length && here.every((s) => kept.includes(s)) && x.ground === 'none') return say(`nothing has changed in ${here.join(', ')} since you last judged it. If you have found a real error there, name the ground and say what you now see.`);
    return [];
  }
  const i = seen.find((y) => y.id === x.same_as);
  if (!i) return say(`there is no ${x.same_as} in the review ledger.`);
  if (!SETTLED.includes(i.status)) return [];
  return groundFault(p, i, x, rev, artifact).flatMap(say);
}

function groundFault(p: Project, i: AgentIssue, x: Raised, rev: Rev, artifact?: ArtifactKey): string[] {
  const since = i.resolution;
  if (x.ground === 'none') return [`${i.id} is settled${since ? `: ${since.text}` : '.'} Leave it closed, or name the ground for reopening it and what has changed.`];
  if (x.what_changed.trim().length < 12) return [`say under what_changed exactly what is new about ${i.id} and why it matters.`];
  const cited = [...i.refs, ...(i.reopened ?? []).flatMap((r) => r.refs)];
  const newSource = x.source.some((s) => p.checkRef(s).verified && !cited.some((r) => r.pid === s.pid && shares(r.quote, s.quote)));
  const newLine = x.quotes.some((q) => !i.evidence.some((e) => e.sceneId === q.scene && shares(e.quote, q.quote)));
  switch (x.ground) {
    case 'source-evidence': return newSource ? [] : [`${i.id} was settled with these passages in view. Quote one that was not considered.`];
    case 'contradiction': return x.source.length + x.quotes.length >= 2 && (newSource || newLine) ? [] : [`to reopen ${i.id} for a contradiction, quote both sides of it, and at least one that was not considered before.`];
    case 'revision': {
      const then = revOf(p, artifact, since?.revision);
      const scenes = uniq([...about(i), ...about(x)]);
      const key = (s: string) => (artifact ? s : `scene:${s}`);
      const moved = !then || scenes.some((s) => (then.parts && rev.parts ? then.parts[key(s)] !== rev.parts[key(s)] : then.scenes?.[s] !== rev.scenes?.[s]));
      return moved ? [] : [`${scenes.join(', ')} ${scenes.length === 1 ? 'has' : 'have'} not changed since ${i.id} was settled on ${then!.id}.`];
    }
    case 'instruction': return !since || p.agents.questions.some((q) => q.answer && q.answer.at > since.at && !q.issues.includes(i.id)) ? [] : [`the user has decided nothing new since ${i.id} was settled.`];
  }
}

// ---------- Putting something in front of the user ----------

/** Turns an issue the agents cannot settle into a decision for the user. It stays open until they answer. */
export function escalate(p: Project, i: AgentIssue, rev: string, why: string, keep = i.artifact ? 'Keep it as it is' : 'Leave the screenplay as it is', source: SourceRef[] = i.refs): AgentQuestion {
  i.status = 'waiting';
  note(i, 'app', rev, 'escalated', `Put to you. ${why}`);
  const q: AgentQuestion = {
    id: p.nextId('D'), stage: i.artifact ?? 'review', ...(i.entries ? { entries: i.entries } : {}), kind: 'creative', question: `${i.id} ${i.title}: what should happen?`, why: `${i.problem} ${why}`, raisedBy: raisedBy(i), scenes: i.scenes, refs: source,
    options: [{ label: `Correct it: ${i.correction}`, consequence: i.effect }, { label: keep, consequence: 'It is settled on your word. The agents are told, and do not raise it again without new evidence.' }],
    recommended: 0, leave: 1, issues: [i.id], at: now(), earlier: [],
  };
  p.agents.questions.push(q);
  return q;
}

// ---------- Taking in what an agent has said ----------

const RANK = ['critical', 'major', 'minor', 'note'];
export interface Said { earlier: { issue: string; status: 'resolved' | 'stands'; reason: string }[]; issues: Raised[] }

/**
 * Enters one agent's review into the ledger: what it confirms, what it raises, what belongs to an issue that is
 * already there, and what it may reopen. The same for the screenplay and for everything made before it.
 */
export function hear(p: Project, o: { artifact?: ArtifactKey; agent: AgentKey; rev: Rev; mine: AgentIssue[]; said: Said; quoted(where: string, quote: string): boolean }): string[] {
  const { agent, rev, artifact } = o;
  const all = p.agents.issues;
  const own = () => issuesOf(p, artifact);
  for (const e of o.said.earlier) {
    const i = o.mine.find((x) => x.id === e.issue);
    if (!i) continue;
    if (e.status === 'resolved') {
      note(i, agent, rev.id, 'solved', `Confirmed solved in ${rev.id}. ${e.reason}`);
      i.confirmed = uniq([...(i.confirmed ?? []), agent]);
      if (raisedBy(i).every((x) => i.confirmed!.includes(x))) settle(i, 'resolved', agent, rev.id, e.reason);
      else if (!i.history.some((h) => h.revision === rev.id && h.by !== agent && ['stands', 'reopened', 'linked'].includes(h.kind ?? ''))) i.status = 'revised';
    } else {
      if (i.status === 'revised') i.failed = (i.failed ?? 0) + 1;
      i.status = 'open';
      i.confirmed = [];
      note(i, agent, rev.id, 'stands', `Still stands in ${rev.id}. ${e.reason}`);
    }
  }
  const named: string[] = [];
  const add = (x: Raised) => {
    const scenes = uniq(x.scenes);
    const i: AgentIssue = {
      id: p.nextId('A'), agent, revision: rev.id, history: [], ...(artifact ? { artifact, entries: uniq(x.entries ?? []) } : {}),
      area: x.area, severity: x.severity, ...(x.requirement ? { requirement: x.requirement } : {}), title: x.title, problem: x.problem, effect: x.effect, correction: x.correction, scenes, affected: uniq(x.affected).filter((s) => !scenes.includes(s)),
      evidence: x.quotes.map((y) => ({ sceneId: y.scene, quote: y.quote, verified: o.quoted(y.scene, y.quote) })), refs: x.source.map((y) => p.checkRef(y)), status: x.needs_later_source ? 'later' : 'open',
    };
    note(i, agent, rev.id, 'raised', `Raised on ${rev.id}.`);
    all.push(i);
    named.push(i.id);
  };
  const join = (i: AgentIssue, x: Raised) => {
    if (!raisedBy(i).includes(agent)) i.also = [...(i.also ?? []), agent];
    i.confirmed = (i.confirmed ?? []).filter((k) => k !== agent);
    if (RANK.indexOf(x.severity) < RANK.indexOf(i.severity)) i.severity = x.severity;
    if (i.requirement === 'preference' && x.requirement) i.requirement = x.requirement;
    i.scenes = uniq([...i.scenes, ...x.scenes]);
    if (artifact) i.entries = uniq([...(i.entries ?? []), ...(x.entries ?? [])]);
    i.affected = uniq([...i.affected, ...x.affected]).filter((s) => !i.scenes.includes(s));
    i.evidence.push(...x.quotes.filter((y) => !i.evidence.some((z) => z.sceneId === y.scene && z.quote === y.quote)).map((y) => ({ sceneId: y.scene, quote: y.quote, verified: o.quoted(y.scene, y.quote) })));
    i.refs.push(...x.source.filter((y) => !i.refs.some((z) => z.pid === y.pid && z.quote === y.quote)).map((y) => p.checkRef(y)));
    named.push(i.id);
  };
  // The rules are applied to all of them before any changes the ledger.
  const heard = o.said.issues.map((x) => ({
    x, faults: ledgerFaults(p, x, agent, rev, [], artifact),
    twin: own().find((i) => i.id === x.same_as) ?? (x.what_changed.trim() ? undefined : own().find((i) => i.status !== 'waiting' && sameConcern(i, x) && !(i.agent === agent && i.revision === rev.id))),
  }));
  for (const { x, faults, twin } of heard) {
    if (!twin || (SETTLED.includes(twin.status) && x.ground === 'none' && !faults.length && !(twin.status === 'later' && x.needs_later_source))) { add(x); continue; }
    if (!SETTLED.includes(twin.status)) {
      if (twin.status === 'revised' && twin.revision !== rev.id) { twin.status = 'open'; twin.failed = (twin.failed ?? 0) + 1; }
      join(twin, x);
      note(twin, agent, rev.id, 'linked', `Raised the same concern: ${x.title}. ${x.problem}`);
      continue;
    }
    if (twin.status === 'later' && x.needs_later_source) { named.push(twin.id); continue; }
    if (faults.length) {
      note(twin, agent, rev.id, 'challenge', `Raised this again without new ground: ${x.problem}`);
      named.push(twin.id);
      continue;
    }
    const ground = x.ground as ReopenGround;
    const was = twin.resolution;
    twin.reopened = [...(twin.reopened ?? []), { at: now(), revision: rev.id, by: agent, ground, changed: x.what_changed, refs: x.source.map((y) => p.checkRef(y)) }];
    note(twin, agent, rev.id, 'reopened', `${GROUND_LABEL[ground]}. ${x.what_changed}`);
    const theirs = twin.status === 'set-aside' || was?.by === 'user';
    join(twin, x);
    twin.confirmed = [];
    twin.correction = x.correction;
    twin.status = 'open';
    delete twin.resolution;
    // What the user decided is only theirs to change. A matter that keeps coming back is theirs too.
    if (theirs) escalate(p, twin, rev.id, `You had settled this${was ? `: ${was.text}` : ''} ${agentName(agent)} now brings something new: ${x.what_changed}`, 'Keep my decision');
    else if (twin.reopened.length > 2) escalate(p, twin, rev.id, `It has been reopened ${twin.reopened.length} times.`);
  }
  return uniq(named);
}
