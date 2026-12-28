import type { AgentIssue, AgentKey, AgentQuestion, LedgerEntry, ReopenGround, ScreenplayRevision, SourceRef } from '../../shared/types';
import { agentShort, ISSUE_STATUS_LABEL, raisedBy, unsettled } from '../../shared/agents';
import { block } from '../ai/prompts';
import type { Project } from '../project';
import { fold, now, uniq } from '../util';

/**
 * The shared record of every issue: who raised it, what was proposed and answered, how it was settled and why.
 * Every agent is given it before it objects to a later revision or corrects a scene. What the others say about
 * the revision under review is held back, so that five reviews stay five opinions.
 */
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const who = (by: LedgerEntry['by']) => (by === 'user' ? 'The user' : by === 'app' ? 'The app' : agentShort(by));

export function note(i: AgentIssue, by: LedgerEntry['by'], revision: string, kind: NonNullable<LedgerEntry['kind']>, text: string) {
  i.history.push({ at: now(), by, revision, kind, text });
}
export function settle(i: AgentIssue, status: 'resolved' | 'withdrawn' | 'set-aside', by: LedgerEntry['by'], revision: string, text: string) {
  i.status = status;
  i.resolution = { at: now(), revision, by, text };
}

/** What this agent may see: nothing that another agent has said about the revision it is reading. */
function visible(p: Project, reading?: { rev: string; agent: AgentKey }) {
  return p.agents.issues.flatMap((i) => {
    if (!reading) return [{ i, history: i.history, live: false }];
    const theirs = (h: { by: LedgerEntry['by']; revision: string }) => h.revision === reading.rev && h.by !== reading.agent && h.by !== 'user' && h.by !== 'app';
    if (i.revision === reading.rev && !raisedBy(i).includes(reading.agent)) return [];
    const history = i.history.filter((h) => !theirs(h));
    return [{ i, history, live: history.length < i.history.length }];
  });
}

export function ledgerText(p: Project, o: { reading?: { rev: string; agent: AgentKey }; scenes?: string[]; without?: string[] } = {}): string {
  const near = (s: string[]) => !o.scenes || s.some((x) => o.scenes!.includes(x));
  const lines = visible(p, o.reading).filter(({ i }) => near([...i.scenes, ...i.affected]) && !o.without?.includes(i.id)).map(({ i, history, live }) => {
    const open = unsettled(i) || live;
    const by = o.reading ? raisedBy(i).filter((a) => a === i.agent || a === o.reading!.agent || history.some((h) => h.kind === 'linked' && h.by === a)) : raisedBy(i);
    const talk = history.filter((h) => !['raised', 'linked'].includes(h.kind ?? '') && !/^Raised on/.test(h.text)).slice(-6).map((h) => ` ${who(h.by)} on ${h.revision || 'no revision'}: ${cut(h.text, 280)}`).join('');
    return `${i.id} [${i.severity}; ${i.area}; ${live ? 'being checked on this revision' : ISSUE_STATUS_LABEL[i.status].toLowerCase()}] raised by ${by.map(agentShort).join(' and ')} on ${i.revision}, ${i.scenes.join(', ') || 'no scene'}. ${i.title}: ${cut(i.problem, open ? 600 : 300)}${i.refs.length ? ` Book: ${i.refs.slice(0, 4).map((r) => `${r.pid} "${cut(r.quote, 80)}"`).join('; ')}.` : ''}${talk}${i.resolution && !live ? ` SETTLED on ${i.resolution.revision}: ${cut(i.resolution.text, 300)}` : ''}`;
  });
  const choices = p.agents.proposals.filter((x) => x.outcome && !o.scenes).map((x) => `${x.id} [${x.status}] ${agentShort(x.agent)} proposed for the film, on ${x.topic}: ${cut(x.choice, 200)} Outcome: ${cut(x.outcome!, 200)}`);
  const turned = p.review.proposals.filter((x) => x.status === 'rejected' && near(x.scenes.map((s) => s.sceneId))).map((x) => `${x.id} a correction of ${x.scenes.map((s) => s.sceneId).join(', ')} that the user turned down: ${cut(x.scenes.map((s) => s.changeNote).join(' '), 240)}`);
  const text = [...lines, ...choices, ...turned].join('\n');
  return text ? block('review_ledger', text) : '';
}

export const LEDGER_RULES = `The review_ledger is the shared record of what has been raised, tried and settled so far. Read it before you raise anything.
- If your concern is already there, do not raise it a second time as something new. Report it with same_as set to its id.
- A settled issue stays settled unless there is ground to reopen it: a passage of the book that was not considered (source-evidence), a change to the scenes since it was settled (revision), two passages or lines that contradict each other (contradiction), or a new decision by the user (instruction). Name the ground, and say under what_changed exactly what is new and why it matters.
- Earlier agreement never outranks the book. If you find a genuine error, reopen the issue with the passage that proves it.
- An issue that nobody has raised has same_as empty and ground none.`;

// ---------- Rules the app checks, whatever an agent says ----------

export interface Raised {
  area: string; title: string; problem: string; scenes: string[]; quotes: { scene: string; quote: string }[]; source: { pid: string; quote: string }[];
  same_as: string; ground: 'none' | ReopenGround; what_changed: string;
}
export const SETTLED: AgentIssue['status'][] = ['resolved', 'withdrawn', 'set-aside', 'later'];
export const LEDGER_FAULT = 'Ledger: ';

const bag = (s: string) => new Set(fold(s).match(/[\p{L}\p{N}']{4,}/gu) ?? []);
function alike(a: string, b: string): number {
  const x = bag(a);
  const y = bag(b);
  const both = [...x].filter((w) => y.has(w)).length;
  return both ? both / Math.min(x.size, y.size) : 0;
}
const shares = (a: string, b: string) => { const x = fold(a); const y = fold(b); return x.length > 8 && y.length > 8 && (x.includes(y) || y.includes(x)); };

/** Whether two concerns are plainly the same one in other words. */
export function sameConcern(i: AgentIssue, x: Raised): boolean {
  if (i.area !== x.area || !i.scenes.some((s) => x.scenes.includes(s))) return false;
  const words = alike(`${i.title} ${i.problem}`, `${x.title} ${x.problem}`);
  const quote = i.evidence.some((e) => x.quotes.some((q) => q.scene === e.sceneId && shares(e.quote, q.quote))) || i.refs.some((r) => x.source.some((q) => q.pid === r.pid && shares(r.quote, q.quote)));
  return words >= 0.7 || (quote && words >= 0.35);
}

/** What stands in the way of accepting this issue. Empty when it is new, linked, or reopened on real ground. */
export function ledgerFaults(p: Project, x: Raised, me: AgentKey, rev: ScreenplayRevision, kept: string[]): string[] {
  const seen = visible(p, { rev: rev.id, agent: me }).map((v) => v.i);
  const say = (t: string) => [`${LEDGER_FAULT}"${x.title}": ${t}`];
  if (!x.same_as) {
    const twin = seen.find((i) => sameConcern(i, x));
    if (twin && !x.what_changed.trim()) return say(`this looks like ${twin.id}, which is ${ISSUE_STATUS_LABEL[twin.status].toLowerCase()}. If it is the same concern, set same_as to ${twin.id}. If it is a different one, say under what_changed how it differs.`);
    if (x.scenes.length && x.scenes.every((s) => kept.includes(s)) && x.ground === 'none') return say(`nothing has changed in ${x.scenes.join(', ')} since you last judged it. If you have found a real error there, name the ground and say what you now see.`);
    return [];
  }
  const i = seen.find((y) => y.id === x.same_as);
  if (!i) return say(`there is no ${x.same_as} in the review ledger.`);
  if (!SETTLED.includes(i.status)) return [];
  return groundFault(p, i, x, rev).flatMap(say);
}

function groundFault(p: Project, i: AgentIssue, x: Raised, rev: ScreenplayRevision): string[] {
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
      const then = p.agents.revisions.find((v) => v.id === since?.revision);
      const scenes = uniq([...i.scenes, ...x.scenes]);
      const moved = !then || scenes.some((s) => (then.parts && rev.parts ? then.parts[`scene:${s}`] !== rev.parts[`scene:${s}`] : then.scenes[s] !== rev.scenes[s]));
      return moved ? [] : [`${scenes.join(', ')} ${scenes.length === 1 ? 'has' : 'have'} not changed since ${i.id} was settled on ${then!.id}.`];
    }
    case 'instruction': return !since || p.agents.questions.some((q) => q.answer && q.answer.at > since.at && !q.issues.includes(i.id)) ? [] : [`the user has decided nothing new since ${i.id} was settled.`];
  }
}

// ---------- Putting something in front of the user ----------

/** Turns an issue the agents cannot settle into a decision for the user. It stays open until they answer. */
export function escalate(p: Project, i: AgentIssue, rev: string, why: string, keep = 'Leave the screenplay as it is', source: SourceRef[] = i.refs): AgentQuestion {
  i.status = 'waiting';
  note(i, 'app', rev, 'escalated', `Put to you. ${why}`);
  const q: AgentQuestion = {
    id: p.nextId('D'), stage: 'review', kind: 'creative', question: `${i.id} ${i.title}: what should happen?`, why: `${i.problem} ${why}`, raisedBy: raisedBy(i), scenes: i.scenes, refs: source,
    options: [{ label: `Correct it: ${i.correction}`, consequence: i.effect }, { label: keep, consequence: 'It is settled on your word. The agents are told, and do not raise it again without new evidence.' }],
    recommended: 0, leave: 1, issues: [i.id], at: now(), earlier: [],
  };
  p.agents.questions.push(q);
  return q;
}
