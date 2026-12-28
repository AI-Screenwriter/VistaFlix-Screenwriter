/**
 * Hands the prepared findings, replies, reviews and corrections of the six agents to the real engine, one
 * request at a time, exactly where a live AI service would answer. The engine still decides everything that
 * follows from them: which proposals are disputed, what goes back to the book, who corrects a scene, and
 * whether all six have approved the same revision.
 */
import { inField, RESPONSIBLE } from '../src/shared/approval';
import type { AreaKey, ArtifactKey, Requirement, ScriptElement } from '../src/shared/types';
import { AREAS, councilOn, earlier, noQuestion, roleOf, scenesIn, toJudge, within } from '../test/support/answers';
import type { Seen } from '../test/support/fakeService';

export type Refs = { pid: string; quote: string }[];
export type Agent = 'story' | 'cinema' | 'structure' | 'dialogue' | 'tone' | 'design';
type Alt = { title: string; approach: string; gain: string; loss: string };
type Reply = string | { stance: 'concern' | 'object'; kind?: 'fact' | 'creative'; reason: string; refs?: Refs; alternative?: string };
export interface Proposal { topic: string; choice: string; reason: string; refs: Refs; gained: string; lost: string; preserved_by: string; book_scenes: string[]; alternatives?: Alt[]; replies: Partial<Record<Agent, Reply>> }
export interface Study { summary: string; findings: [point: string, basis: string, refs: Refs, matters: string][]; proposals: Proposal[]; questions?: [question: string, why: string, refs: Refs][] }
export interface Issue { area: string; severity: string; title: string; scenes: string[]; quotes: [scene: string, quote: string][]; source?: Refs; problem: string; effect: string; correction: string; affected?: string[]; later?: boolean; requirement?: Requirement }
/** Notes run in the order of the shared checklist. A note that begins with "!" marks an area that does not work yet. */
export interface Review { summary: string; notes: string[]; issues?: Issue[]; solved?: string }
export interface Fix { note: string; elements: ScriptElement[]; continuity: unknown }


type Row = Record<string, unknown>;
/** How one agent judged one artifact. Notes are given by checklist point, verdicts by id or by words of the item. */
export interface Opinion { vote?: 'acceptable' | 'supports'; summary: string; again?: string; notes: Record<string, string>; verdicts?: Record<string, string> }
/** An objection an agent keeps for as long as the words under `while` are in the revision. `to` picks the items out by their words. */
export interface Objection { artifact: ArtifactKey; agent: Agent; while: string; to: string[]; check: string; area: string; severity: string; /** A point too small to block, over which the agent still votes no. */ opposes?: boolean; requirement?: Requirement; title: string; source: Refs; problem: string; effect: string; correction: string; solved: string }
export interface Look { outfit: string; day: number; strand?: string; time: string; weather: string; activity: string; entering?: string[]; leaving?: string[]; cleared?: { mark: string; how: string }[]; hair: string; carries: string; changes?: string; reason?: string }
export interface Section { goal: string; show: [text: string, from: number[]][]; actions: [text: string, from: number[]][]; delivery?: Record<number, string>; sound?: [what: string, kind: string, starts: string, stops: string, from: number[]][]; editing?: string[]; continuity?: [who: string, note: string][] }

export interface Panel {
  answers: Record<string, { outcome: 'keep' | 'revise' | 'withdraw'; choice: string; reason: string; gained: string; lost: string; preserved_by: string }>;
  techniques: Row[];
  cast: Record<string, Row>;
  /** By scene, then by the name in the design. An outfit is named by its name. */
  looks: Record<string, Record<string, Look>>;
  guide: Record<string, Section>;
  council: Record<ArtifactKey, Record<Agent, Opinion>>;
  objections: Objection[];
  /** The corrected items, given the ids they have in this project. */
  mends: Partial<Record<ArtifactKey, { text: string; changes(id: (words: string) => string): Row[] }>>;
  studies: Record<Agent, Study>;
  rulings: Record<string, { ruling: string; reason: string; refs: Refs; confidence: number }>;
  reviews: Record<string, Record<Agent, Review>>;
  fixes: Record<string, Fix>;
}

const section = (g: Section) => ({
  goal: g.goal, show: g.show.map(([text, from]) => ({ text, from })), actions: g.actions.map(([text, from]) => ({ text, from })), delivery: Object.entries(g.delivery ?? {}).map(([line, text]) => ({ line: Number(line), text })),
  sound: (g.sound ?? []).map(([what, kind, starts, stops, from]) => ({ what, kind, starts, stops, from })), editing: g.editing ?? [], continuity: (g.continuity ?? []).map(([who, note]) => ({ who, note })),
});
/** The complete section of the Editor Guide, for a correction. */
export const guideSection = section;
/** The complete wardrobe record, for a correction. */
export const lookRow = (scene: string, character: string, l: Look, outfit = l.outfit) => ({ strand: 'main', entering: [], leaving: [], cleared: [], changes: '', reason: '', ...l, scene, character, outfit });
/** Finds the id of the item that holds these words, in a block of one item to a line or more. */
export const finder = (text: string) => (words: string) => {
  const items = text.split(/\n(?=(?:SHAPE|(?:CM|SO)-\w+|[A-Z]{1,2}\d+|EG-SC\d+)\b)/);
  const hit = items.find((x) => x.startsWith(`${words} `)) ?? items.find((x) => x.includes(words));
  if (!hit) throw new Error(`No item has the words "${words}"`);
  return hit.match(/^\S+/)![0];
};

/** What a concern of each kind touches, unless the agent says otherwise. */
const TOUCHES: Record<string, Requirement> = { fidelity: 'source-fidelity', motivation: 'cause-and-effect', causality: 'cause-and-effect', continuity: 'continuity', viewpoint: 'character-knowledge', completeness: 'required-coverage', appearance: 'continuity' };
const touches = (i: { area: string; requirement?: Requirement }) => i.requirement ?? TOUCHES[i.area] ?? 'preference';
/** A no only for something in the agent's own field. A defect it proves elsewhere is raised beside its support. */
const vote = (agent: Agent, on: ArtifactKey | 'screenplay', x: { area: string; requirement?: Requirement }[]) => (x.some((i) => inField(agent, RESPONSIBLE[on], i.area as AreaKey) && touches(i) !== 'preference') ? 'revision' : 'supports');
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
      const mine = [...(s.text.split('<your_earlier_issues>')[1]?.split('</your_earlier_issues>')[0] ?? '').matchAll(/^(A\d+) \[(\w+)\]([^\n]*)/gm)];
      // The app's own reviews may have put the same concern on this agent's list already.
      const same = (i: Pick<Issue, 'severity' | 'scenes'>) => mine.find(([, , sev, rest]) => sev === i.severity && i.scenes.some((x) => rest.includes(x)))?.[1] ?? '';
      const big = (x: string) => x === 'major' || x === 'critical';
      return {
        decision: a.issues?.some((i) => big(i.severity)) ? vote(roleOf(s) as Agent, 'screenplay', a.issues.filter((i) => big(i.severity))) : 'approved', own_field: a.notes.find((x) => !x.startsWith('!')) ?? a.summary, summary: a.summary,
        areas: AREAS.map((area, i) => ({ area, works: !a.notes[i].startsWith('!'), note: a.notes[i].replace(/^!/, '') })),
        earlier_issues: mine.map(([, issue, sev]) => (big(sev) ? (a.solved ? { issue, status: 'resolved', reason: a.solved } : { issue, status: 'stands', reason: 'I read the scene myself and see the same fault.' }) : { issue, status: 'stands', reason: 'Unchanged, and small enough to leave on record.' })),
        issues: (a.issues ?? []).map(({ quotes, source = [], affected = [], later: l = false, ...i }) => ({ ...i, requirement: touches(i), quotes: quotes.map(([scene, quote]) => ({ scene, quote })), source, affected, needs_later_source: l, same_as: same(i), ground: 'none', what_changed: '' })),
        question: noQuestion,
      };
    },
    answer: (s: Seen) => ({
      answers: [...within(s, 'proposals').matchAll(/^(AP\d+) on ([^:\n]+):/gm)].map(([, proposal, topic]) => {
        if (!d.answers[topic]) throw new Error(`No answer to the objections on "${topic}"`);
        return { proposal, ...d.answers[topic] };
      }),
    }),
    techniques: (s: Seen) => ({ techniques: d.techniques.filter((t) => new RegExp(`^- ${t.technique} \\(`, 'm').test(s.text)) }),
    cast: (s: Seen) => ({
      characters: s.text.split('Design these people now: ')[1].split('. Give each')[0].split('; ').map((n) => n.replace(/ \(also called.*/, '')).map((name) => {
        if (!d.cast[name]) throw new Error(`No design for ${name}`);
        return { name, ...d.cast[name], outfits: (d.cast[name].outfits as Row[]).map((o) => ({ character: name, ...o })) };
      }),
    }),
    looks(s: Seen) {
      const wants = s.text.split('Give one entry for each of these: ')[1].split(/\.(?: Some are|$)/)[0].split('; ').map((x) => { const [scene, ...n] = x.split(' '); return { scene, character: n.join(' ') }; });
      return { outfits: [], looks: wants.map(({ scene, character }) => {
        const l = d.looks[scene]?.[character];
        if (!l) throw new Error(`No wardrobe record for ${character} in ${scene}`);
        const id = [...within(s, 'outfits').matchAll(/^(OF\d+) ([^\n]*?), "([^"]+)"/gm)].find((m) => m[2] === character && m[3] === l.outfit)?.[1];
        if (!id) throw new Error(`${character} has no outfit "${l.outfit}"`);
        // A record the agents have corrected since is kept as it is.
        const now = within(s, 'wardrobe_so_far').match(new RegExp(`^LK\\d+ ${scene} ${character} wears [^\\n]*`, 'm'))?.[0];
        const mended = d.mends.design?.changes(() => 'LK000').flatMap((c) => c.look as Row[]).find((x) => x.scene === scene && x.character === character);
        return mended && now?.includes(String(mended.carries)) ? { ...mended, outfit: id } : lookRow(scene, character, l, id);
      }) };
    },
    guide: (s: Seen) => ({ scenes: scenesIn(s).map(({ id }) => ({ scene: id, ...section(d.guide[id]), unclear: [] })) }),
    council(s: Seen) {
      const me = roleOf(s) as Agent;
      const { rev, key } = councilOn(s) as { rev: string; key: ArtifactKey };
      const a = d.council[key][me];
      const text = within(s, `revision_${rev}`);
      const id = finder(text);
      const keys = [...s.system.matchAll(/^- (\w+): /gm)].map((m) => m[1]);
      const mine = d.objections.filter((o) => o.artifact === key && o.agent === me);
      const now = mine.filter((o) => text.includes(o.while));
      const items = now.flatMap((o) => o.to.map(id));
      const said = Object.entries(a.verdicts ?? {}).map(([k, v]) => [id(k), v] as const);
      const old = earlier(s);
      for (const k of Object.keys(a.notes)) if (!keys.includes(k)) throw new Error(`${key} has no checklist point ${k}`);
      return {
        decision: now.some((o) => o.opposes || ['major', 'critical'].includes(o.severity)) ? vote(me, key, now) : a.vote ?? 'approved', own_field: Object.values(a.notes)[0] ?? a.summary, summary: (old.length || /You reviewed \w+\. Since then/.test(s.text)) && a.again ? a.again : a.summary,
        checks: keys.map((check) => { const o = now.find((x) => x.check === check); return { check, holds: !o, note: o ? o.problem : a.notes[check] ?? 'Checked. Nothing to raise from my field.' }; }),
        verdicts: toJudge(s).map((item) => (items.includes(item) ? { item, agrees: false, note: now.find((o) => o.to.map(id).includes(item))!.problem } : { item, agrees: true, note: said.find(([k]) => k === item)?.[1] ?? 'No objection.' })),
        earlier_issues: old.map((issue) => (now.length ? { issue, status: 'stands', reason: now[0].problem } : { issue, status: 'resolved', reason: mine[0]?.solved ?? 'It is right now.' })),
        issues: (old.length ? [] : now).map((o) => ({ area: o.area, requirement: touches(o), quotes: [], severity: o.severity, title: o.title, items: o.to.map(id), source: o.source, problem: o.problem, effect: o.effect, correction: o.correction, same_as: '', ground: 'none', what_changed: '' })), gaps: [],
      };
    },
    mend(s: Seen) {
      const key = (Object.keys(d.mends) as ArtifactKey[]).find((k) => s.system.includes(`correct it: ${{ reading: 'the interpretation', bible: 'the story bible', mandate: 'the creative mandate', outline: 'the stripped story outline', beats: 'the scene-by-scene beat sheet', treatment: 'the visual scene treatment', plan: 'the adaptation plan', design: 'the design of the film', guide: 'the Editor Guide' }[k]}`));
      if (!key) throw new Error('No correction prepared');
      const m = d.mends[key]!;
      return { changes: m.changes(finder(within(s, 'all_items'))), remove: [], answers: [...within(s, 'issues').matchAll(/^(A\d+) \[/gm)].map((x) => ({ issue: x[1], outcome: 'solved', text: m.text, source: [] })) };
    },
    fix(s: Seen) {
      const scenes = (JSON.parse(s.text.split('Scenes to revise:\n<screenplay>\n')[1].split('\n</screenplay>')[0]) as { sceneId: string }[]).map((x) => x.sceneId);
      const addressed = [...s.text.split('<issues>')[1].split('</issues>')[0].matchAll(/^(A\d+) \[/gm)].map((m) => m[1]);
      return { scenes: scenes.map((scene) => ({ scene, change_note: d.fixes[scene].note, elements: d.fixes[scene].elements, continuity: d.fixes[scene].continuity })), addressed, contested: [], changes_approved: [], undoes: [], affected: [] };
    },
  };
}

type First = { type: string; reading: string; basis: string; refs: Refs; alternatives: string };
/** kind, what the film does with it, why the passages support it, what stays unsure, who holds it */
export type Settled = [kind: string, treatment: string, justification: string, uncertainty?: string, holder?: string];
/** The answers with which the agents settle the first readings, built on the reading and the check against the whole book. */
export function settle(firsts: First[], check: { verdicts: { id: string; verdict: string; reading: string; basis: string; refs: Refs }[]; added: First[] }, by: Record<string, Settled>) {
  const all = new Map([...firsts, ...check.added].map((f, i) => [`I${String(i + 1).padStart(3, '0')}`, f]));
  return (s: Seen) => ({
    gaps: [], readings: [...within(s, 'to_settle').matchAll(/^(I\d+) \[/gm)].map(([, id]) => {
      const f = all.get(id)!;
      const v = check.verdicts.find((x) => x.id === id);
      const revised = v?.verdict === 'revised' || v?.verdict === 'open';
      const b = by[id];
      if (!f || !b) throw new Error(`Nothing prepared to settle ${id}`);
      const [kind, treatment, justification, uncertainty = '', holder = ''] = b;
      const basis = kind === 'ambiguity' ? 'uncertain' : kind === 'fact' ? 'explicit' : revised && v!.basis !== 'uncertain' ? v!.basis : f.basis;
      return { id, reading: revised ? v!.reading : f.reading, kind, basis, holder, justification, uncertainty: uncertainty || (basis === 'conflicting' ? 'The text gives two accounts.' : ''), alternatives: f.alternatives, treatment, consequential: true, refs: [...f.refs, ...(revised ? v!.refs : [])] };
    }),
  });
}
/** What the six-agent bible records beside each entry: kind, why it matters, the risk for a film, and what has to survive. */
export interface More { kind?: string; uncertainty?: string; matters: string; risk: string; related?: string[]; interpretations?: string[]; keep?: [what: string, why: string, loss: string, alternatives: string]; appearance?: string }
export function enrich(e: Record<string, unknown>, by: Record<string, More>) {
  const m = by[e.title as string];
  if (!m) throw new Error(`Nothing more prepared for "${e.title}"`);
  const [what = '', why = '', loss = '', alternatives = ''] = m.keep ?? [];
  return {
    ...e, kind: m.kind ?? (e.basis === 'explicit' ? 'fact' : 'interpretation'), uncertainty: m.uncertainty ?? '', matters: m.matters, risk: m.risk, related: m.related ?? [], interpretations: m.interpretations ?? [], preserve: { what, why, loss, alternatives },
    details: [...(e.details as object[]), ...(m.appearance ? [{ label: 'Appearance', value: m.appearance }] : [])],
  };
}
