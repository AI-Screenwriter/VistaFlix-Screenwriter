/**
 * Hands the prepared findings, replies, reviews and corrections of the five agents to the real engine, one
 * request at a time, exactly where a live AI service would answer. The engine still decides everything that
 * follows from them: which proposals are disputed, what goes back to the book, who corrects a scene, and
 * whether all five have approved the same revision.
 */
import type { ScriptElement } from '../src/shared/types';
import { AREAS, noQuestion, roleOf } from '../test/support/answers';
import type { Seen } from '../test/support/fakeService';

export type Refs = { pid: string; quote: string }[];
export type Agent = 'story' | 'cinema' | 'structure' | 'dialogue' | 'tone';
type Alt = { title: string; approach: string; gain: string; loss: string };
type Reply = string | { stance: 'concern' | 'object'; kind?: 'fact' | 'creative'; reason: string; refs?: Refs; alternative?: string };
export interface Proposal { topic: string; choice: string; reason: string; refs: Refs; gained: string; lost: string; preserved_by: string; book_scenes: string[]; alternatives?: Alt[]; replies: Partial<Record<Agent, Reply>> }
export interface Study { summary: string; findings: [point: string, basis: string, refs: Refs, matters: string][]; proposals: Proposal[]; questions?: [question: string, why: string, refs: Refs][] }
export interface Issue { area: string; severity: string; title: string; scenes: string[]; quotes: [scene: string, quote: string][]; source?: Refs; problem: string; effect: string; correction: string; affected?: string[]; later?: boolean }
/** Notes run in the order of the shared checklist. A note that begins with "!" marks an area that does not work yet. */
export interface Review { summary: string; notes: string[]; issues?: Issue[]; solved?: string }
export interface Fix { note: string; elements: ScriptElement[]; continuity: unknown }

export interface Panel {
  studies: Record<Agent, Study>;
  rulings: Record<string, { ruling: string; reason: string; refs: Refs; confidence: number }>;
  reviews: Record<string, Record<Agent, Review>>;
  fixes: Record<string, Fix>;
}

export function panel(d: Panel, later: boolean) {
  const all = Object.values(d.studies).flatMap((s) => s.proposals);
  return {
    study(s: Seen) {
      const a = d.studies[roleOf(s) as Agent];
      return {
        summary: a.summary, findings: a.findings.map(([point, basis, refs, matters]) => ({ point, basis, refs, matters })),
        proposals: a.proposals.map(({ replies: _, alternatives = [], ...p }) => ({ ...p, alternatives, significant: alternatives.length > 0 })),
        questions: (a.questions ?? []).map(([question, why, refs]) => ({ question, why, refs, needs_later_source: later })),
      };
    },
    challenge(s: Seen) {
      const me = roleOf(s) as Agent;
      return {
        replies: [...s.text.split('<proposals>')[1].matchAll(/^(AP\d+) by [^\n]*?, on ([^:\n]+):/gm)].map(([, proposal, topic]) => {
          const r = all.find((p) => p.topic === topic)?.replies[me];
          if (!r) throw new Error(`${me} has no reply on "${topic}"`);
          return typeof r === 'string' ? { proposal, stance: 'agree', kind: 'creative', reason: r, refs: [], alternative: '' } : { proposal, kind: 'creative', refs: [], alternative: '', ...r };
        }),
      };
    },
    ruling(s: Seen) {
      const hit = Object.entries(d.rulings).find(([claim]) => s.text.split('<your_claim>')[1].includes(claim));
      if (!hit) throw new Error('No ruling prepared');
      return hit[1];
    },
    review(s: Seen) {
      const a = d.reviews[s.text.match(/Review revision (V\d+) now/)![1]][roleOf(s) as Agent];
      const mine = [...(s.text.split('<your_earlier_issues>')[1]?.split('</your_earlier_issues>')[0] ?? '').matchAll(/^(A\d+) \[(\w+)\]/gm)];
      const big = (x: string) => x === 'major' || x === 'critical';
      return {
        decision: a.issues?.some((i) => big(i.severity)) ? 'revision' : 'approved', summary: a.summary,
        areas: AREAS.map((area, i) => ({ area, works: !a.notes[i].startsWith('!'), note: a.notes[i].replace(/^!/, '') })),
        earlier_issues: mine.map(([, issue, sev]) => (big(sev) ? { issue, status: 'resolved', reason: a.solved } : { issue, status: 'stands', reason: 'Unchanged, and small enough to leave on record.' })),
        issues: (a.issues ?? []).map(({ quotes, source = [], affected = [], later: l = false, ...i }) => ({ ...i, quotes: quotes.map(([scene, quote]) => ({ scene, quote })), source, affected, needs_later_source: l, same_as: '', ground: 'none', what_changed: '' })),
        question: noQuestion,
      };
    },
    fix(s: Seen) {
      const scenes = (JSON.parse(s.text.split('Scenes to revise:\n<screenplay>\n')[1].split('\n</screenplay>')[0]) as { sceneId: string }[]).map((x) => x.sceneId);
      const addressed = [...s.text.split('<issues>')[1].split('</issues>')[0].matchAll(/^(A\d+) \[/gm)].map((m) => m[1]);
      return { scenes: scenes.map((scene) => ({ scene, change_note: d.fixes[scene].note, elements: d.fixes[scene].elements, continuity: d.fixes[scene].continuity })), addressed, contested: [], changes_approved: [], undoes: [], affected: [] };
    },
  };
}
