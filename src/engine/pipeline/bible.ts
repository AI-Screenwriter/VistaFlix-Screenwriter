import type { AgentKey, Basis, Bible, BibleEntry, BibleSection, EvidenceKind, Interpretation, Records } from '../../shared/types';
import { agentName } from '../../shared/agents';
import { BIBLE_SECTIONS } from '../../shared/labels';
import { ADAPTERS } from '../agents/artifacts';
import { isSettled, mend, presentOf, type MendTask } from '../agents/council';
import { roleText } from '../agents/roles';
import { studiesText } from '../agents/state';
import { ask, inputBudget, type Ctx } from '../ai/ask';
import { block, bookText, EDITOR, KIND_RULES, learn } from '../ai/prompts';
import { BASES, list, obj, oneOf, refs, str } from '../ai/schema';
import { finish } from '../checkpoints';
import { scopeNote, type Project } from '../project';
import { researchText } from '../skills/research';
import { methods, usedSkills } from '../skills/library';
import { now, sha, stable, tokens, uniq, UserError } from '../util';
import { around } from './crosscheck';
import { ownerOf, readingHash } from './interpret';
import { honest, unreadParagraphs } from './read';

type R = { pid: string; quote: string }[];
type Preserve = { what: string; why: string; loss: string; alternatives: string };
export interface EntryAnswer {
  section: BibleSection; title: string; summary: string; details: { label: string; value: string }[]; kind: EvidenceKind; basis: Basis; uncertainty: string; matters: string; risk: string;
  related: string[]; interpretations: string[]; preserve: Preserve; refs: R; importance: BibleEntry['importance'];
}
export interface BibleAnswer { entries: EntryAnswer[] }

/** Each part of the bible is written by the agent whose field it is. All six then review the whole. */
export const GROUPS: { key: string; lead: AgentKey; sections: BibleSection[]; label: string; task: string }[] = [
  { key: 'effect', lead: 'tone', sections: ['engine', 'themes'], label: 'What makes it work', task: 'Explain how this book works on its reader before anything else: its voice, its techniques, its humor and suspense, what it withholds, what makes it compelling. Under engine, give one entry per technique that an adaptation could lose. Then the themes and the emotional promise, each tied to what happens rather than stated as an abstraction.' },
  { key: 'story', lead: 'story', sections: ['premise', 'conflicts', 'subplots'], label: 'Premise, conflicts and subplots', task: 'State the premise: the situation, the protagonist\'s goal, what opposes it, the stakes and the dramatic question. Set out the main conflicts and each turning point in order. For subplots, say honestly what each gives the main story and what would be lost without it. If there are no subplots, give none.' },
  { key: 'people', lead: 'dialogue', sections: ['characters'], label: 'Characters', task: 'Profile every character who affects the story, main and supporting. Give the motives the text supports, contradictions included. Under Voice, describe how this person speaks, with their habits of phrasing, so their dialogue can be told apart from everyone else\'s. Under Appearance, give only what the text says or supports about how they look and dress.' },
  { key: 'order', lead: 'structure', sections: ['chronology', 'secrets', 'knowledge', 'ending'], label: 'Order, secrets, knowledge and ending', task: 'Put events in the order they happen in the story, and say where the book tells each one. Mark flashbacks, jumps, and events that are imagined or unreliable. Pair every setup with its payoff and every secret with its reveal, with the passages for both. Track what each key character and the reader know, believe or misunderstand at each stage. For the ending, list every earlier event that must be in place for it to convince.' },
  { key: 'world', lead: 'cinema', sections: ['world', 'places'], label: 'World, places and imagery', task: 'Give the rules, limits, background and historical facts the plot depends on, and the places, objects, sounds, recurring images and sensory details that carry meaning.' },
];
export const leadOf = (s: BibleSection): AgentKey => GROUPS.find((g) => g.sections.includes(s))!.lead;
const EVIDENCE: EvidenceKind[] = ['fact', 'statement', 'secondhand', 'interpretation', 'ambiguity', 'not-established'];

export const entryFields = (sections: readonly BibleSection[]) => ({
  section: oneOf(sections), title: str(), summary: str(), details: list(obj({ label: str(), value: str() })), kind: oneOf(EVIDENCE), basis: oneOf(BASES), uncertainty: str('What stays unsure or is told differently. Empty if nothing'),
  matters: str('Why it matters to the story'), risk: str('What it means, or puts at risk, for a film'), related: list(str(), 'Titles or ids of other entries, people and events it belongs with'), interpretations: list(str(), 'Ids such as I012 that it rests on'),
  preserve: obj({ what: str('What has to survive in a film. Empty unless the entry is essential'), why: str(), loss: str('What cutting or compressing it could lose'), alternatives: str('Other acceptable ways to keep its function') }), refs,
  importance: oneOf(['essential', 'important', 'supporting']),
});
const SCHEMAS = new Map(GROUPS.map((g) => [g, obj({ entries: list(obj(entryFields(g.sections))) })]));

/** The one wording for what the supplied text does not say. */
export const notEstablished = (p: { book: Project['book'] }) => {
  if (!scopeNote(p)) return 'Not established in the book.';
  return p.book!.chapters.filter((c) => !c.excluded).length === 1 ? 'Not established in the supplied chapter.' : 'Not established in the supplied chapters.';
};

export const ENTRY_RULES = `${KIND_RULES}
- not-established: the supplied text does not say it, and a reader of the bible would expect to find it. It needs no passage. Say so and do not fill the gap.

Every other entry needs at least one passage with exact words from the book. Use importance honestly: essential means the story breaks without it, and then say what has to survive. That protects a dramatic or emotional function, not the wording.
The bible describes the book only. Do not suggest changes for the film.`;
const RULES = `You are building one part of the story bible from the records of a complete reading. Several readings have been settled already. Keep what is open open, and do not make a reading firmer than its record.

${ENTRY_RULES}

The six specialists have studied the book separately. Reconcile their findings with the records. Where they read a passage differently, go by the passage, and if it allows both readings, record both.`;
learn('bible', () => [RULES, GROUPS.map((g) => g.task)]);

const cite = (x: { refs: R }) => x.refs.map((q) => `${q.pid} "${q.quote}"`).join('; ');
/** The records of the reading without the readings themselves. */
export function bookRecords(r: Records): string {
  return parts(r).filter((x) => !x.startsWith('<interpretations>')).join('\n');
}
export const recordsText = (r: Records): string => parts(r).join('\n');
function parts(r: Records): string[] {
  const more = (i: Interpretation) => `${i.kind ? `, ${i.kind}` : ''}${i.holder ? `, held by ${i.holder}` : ''}`;
  return [
    block('scenes_of_the_book', r.scenes.map((s) => `${s.id} ${s.from}-${s.to} [${s.kind}, ${s.mode}; ${s.storyTime}; ${s.place}] ${s.title}. ${s.whatHappens} Function: ${s.dramaticFunction} Emotion: ${s.emotionalMovement} Characters: ${s.characters.join(', ')}`).join('\n')),
    block('interpretations', r.interpretations.map((i) => `${i.id} [${i.type}, ${i.basis}${more(i)}${i.question ? ', waiting for the user' : ''}${i.userDecision ? ', decided by the user' : ''}] ${i.reading}${i.uncertainty ? ` Unsure: ${i.uncertainty}` : ''}${i.treatment ? ` In the film: ${i.treatment}` : ''}${i.alternatives ? ` Alternatives: ${i.alternatives}` : ''} (${cite(i)})`).join('\n')),
    block('character_notes', r.notes.map((n) => `${n.character} [${n.aspect}] ${n.note} (${cite(n)})`).join('\n')),
    block('knowledge', r.knowledge.map((k) => `${k.who} ${k.state}: ${k.what} (${cite(k)})`).join('\n')),
    block('threads', r.threads.map((t) => `${t.id} [${t.kind}]${t.linkedTo.length ? ` linked to ${t.linkedTo.join(', ')}` : ''} ${t.label}: ${t.note} (${cite(t)})`).join('\n')),
    block('facts', r.facts.map((f) => `[${f.kind}] ${f.note} (${cite(f)})`).join('\n')),
    block('characters', r.characters.map((c) => `${c.name}${c.aliases.length ? ` (${c.aliases.join(', ')})` : ''}: ${c.description}`).join('\n')),
    block('story', r.summaries.at(-1)?.text ?? ''),
  ];
}

// ---------- What an entry rests on ----------

/** Fingerprints of the readings and passages behind an entry, so a later change can be traced to it and to nothing else. */
function restsOn(p: Project, e: Pick<BibleEntry, 'interpretations' | 'refs'>): Record<string, string> {
  return {
    ...Object.fromEntries((e.interpretations ?? []).map((id) => { const i = p.records.interpretations.find((x) => x.id === id); return [id, i ? readingHash(i) : 'gone']; })),
    ...Object.fromEntries(uniq(e.refs.map((r) => r.pid)).map((id) => [id, sha(p.paragraph(id)?.p.text ?? '', 12)])),
  };
}
const moved = (p: Project, e: BibleEntry) => (e.madeFrom ? Object.entries(restsOn(p, e)).filter(([k, v]) => e.madeFrom![k] !== v).map(([k]) => k) : []);
/** Entries whose readings or passages changed after they were written. */
export const staleEntries = (p: Project): string[] => (p.bible?.entries ?? []).filter((e) => moved(p, e).length).map((e) => e.id);
export const settledEntry = (e: BibleEntry) => (e.editedByUser || e.origin === 'user' ? 'written or corrected by the user' : e.locked ? 'locked by the user' : undefined);
/** Readings that matter to the film and that nobody has weighed for the bible yet. */
const unseen = (p: Project) => (p.bible?.seen ? p.records.interpretations.filter((i) => i.consequential && !p.bible!.seen!.includes(i.id)) : []);
export const staleBible = (p: Project) => [...(p.bible?.entries ?? []).filter((e) => !settledEntry(e) && moved(p, e).length).map((e) => e.id), ...unseen(p).map((i) => i.id)];

/** Brings only the entries concerned into line with what changed underneath them. */
export async function refreshBible(ctx: Ctx, guard: () => void): Promise<void> {
  const p = ctx.project;
  const by = new Map<AgentKey, { items: string[]; say: string[] }>();
  const put = (k: AgentKey, item: string | null, say: string) => { const g = by.get(k) ?? { items: [], say: [] }; if (item) g.items.push(item); g.say.push(say); by.set(k, g); };
  for (const e of p.bible!.entries) {
    const m = settledEntry(e) ? [] : moved(p, e);
    if (m.length) put(leadOf(e.section), e.id, `${e.id} rests on ${m.join(', ')}, which changed after it was written.${m.map((x) => p.records.interpretations.find((i) => i.id === x)).filter((x) => !!x).map((i) => ` ${i!.id} now reads: ${i!.reading}`).join('')}`);
  }
  for (const i of unseen(p)) put(ownerOf(i) === 'design' ? 'dialogue' : ownerOf(i), null, `${i.id} is new and matters to the film: ${i.reading} If an entry already covers it, add the id there. If none does, add one.`);
  if (by.size) {
    const tasks: MendTask[] = [...by].map(([lead, g]) => ({ lead, issues: [], items: g.items, instruction: `Something underneath the story bible has changed.\n${g.say.join('\n')}\nChange an entry only as far as this requires. If it still holds, leave it out of your answer.` }));
    await mend(ctx, ADAPTERS.bible, tasks, presentOf(p, ADAPTERS.bible)?.id ?? '', guard);
  }
  for (const e of p.bible!.entries) if (!settledEntry(e)) e.madeFrom = restsOn(p, e);
  p.bible!.seen = p.records.interpretations.map((i) => i.id);
  await p.save('bible');
}

// ---------- Building ----------

export const bibleScope = (p: Project) => sha(p.storyParagraphs().map((x) => x.p.id).join(), 16);

export function entryProblems(p: Project, e: EntryAnswer): string[] {
  const bad: string[] = [];
  const name = `"${e.title}"`;
  if (!e.refs.length && e.kind !== 'not-established') bad.push(`${name} has no passage. If the text does not say it, its kind is not-established.`);
  for (const r of e.refs) if (!p.checkRef(r).verified) bad.push(`${name}: the words "${r.quote.slice(0, 80)}" are not in ${r.pid}.`);
  const lacks = BIBLE_SECTIONS.find((l) => l.key === e.section)!.details.filter((w) => !e.details.some((d) => d.label.toLowerCase() === w.toLowerCase()));
  if (lacks.length) bad.push(`${name} is missing: ${lacks.join(', ')}. Where the text is silent, write "${notEstablished(p)}"`);
  if (e.kind === 'fact' && e.basis !== 'explicit') bad.push(`${name} is called a fact, so its basis has to be explicit.`);
  if (e.kind === 'ambiguity' && !['uncertain', 'conflicting'].includes(e.basis)) bad.push(`${name} is open, so its basis is uncertain or conflicting.`);
  if (['uncertain', 'conflicting'].includes(e.basis) && e.kind !== 'not-established' && !e.uncertainty.trim()) bad.push(`${name}: say what stays unsure.`);
  if (e.importance === 'essential' && e.kind !== 'not-established' && !e.preserve.what.trim()) bad.push(`${name} is essential, so say what has to survive in a film.`);
  for (const i of e.interpretations) if (!p.records.interpretations.some((x) => x.id === i)) bad.push(`${name}: there is no reading ${i}.`);
  return bad;
}

export function toEntry(p: Project, e: EntryAnswer, id: string, by: AgentKey): BibleEntry {
  const r = e.refs.map((x) => p.checkRef(x));
  const basis = e.kind === 'not-established' ? 'uncertain' : honest(e.basis, r);
  const made: BibleEntry = {
    id, section: e.section, title: e.title, summary: e.summary, details: e.details, basis, kind: e.kind === 'fact' && basis !== 'explicit' ? 'interpretation' : e.kind, refs: r, importance: e.importance, mustPreserve: false, origin: 'model', editedByUser: false,
    uncertainty: e.uncertainty, matters: e.matters, risk: e.risk, related: uniq(e.related), interpretations: uniq(e.interpretations), lead: leadOf(e.section), skills: usedSkills(p, by), history: [],
    ...(e.preserve.what.trim() ? { preserve: { ...e.preserve, by } } : {}),
  };
  made.madeFrom = restsOn(p, made);
  return made;
}

/** Builds the bible, or only the parts named in `only`. A finished part is never paid for twice. */
export async function buildBible(ctx: Ctx, only?: string[]): Promise<void> {
  const { project, progress, settings } = ctx;
  const missing = unreadParagraphs(project);
  if (missing.length) throw new UserError(`${missing.length} paragraphs have not been read yet.`, 'Finish reading the book first.');
  if (!project.records.crossCheckedAt) throw new UserError('The first readings have not been checked against the whole book yet.', 'Run the whole-book check first.');
  if (!isSettled(project, ADAPTERS.reading)) throw new UserError('The interpretation is not approved yet.', 'Let the agents finish it, or accept it as it stands, under Interpretation.');
  if (!project.agents.studiedAt) throw new UserError('The six agents have not all studied the book yet.', 'Have them give their first findings, so the bible is built from all of them.');
  const rec = project.records;
  const all = `${recordsText(rec)}${studiesText(project, false)}${researchText(project)}`;
  if (tokens(all) > inputBudget(settings) * 0.85) {
    throw new UserError(
      `The records of this book come to about ${Math.round(tokens(all) / 1000)}k tokens, too many for ${settings.model} to weigh together.`,
      'Choose a model with a larger context window in Settings. The bible has to consider the whole book at once.',
    );
  }
  // The most telling original passages go in beside the records.
  const key = uniq([...rec.threads, ...rec.interpretations].flatMap((x) => x.refs.map((r) => r.pid)));
  let room = Math.min(120_000, inputBudget(settings) - tokens(all) - 6000);
  const passages = around(project, key, 0).filter((p) => (room -= tokens(p.text) + 8) > 0);

  const groups = GROUPS.filter((g) => !only?.length || !project.bible || only.includes(g.key));
  const made: BibleEntry[] = [];
  for (const [n, group] of groups.entries()) {
    progress.step('Building the story bible', `${group.label}, by ${agentName(group.lead)}`, n, groups.length);
    const labels = group.sections.map((k) => BIBLE_SECTIONS.find((s) => s.key === k)!);
    const a = await ask<BibleAnswer>(ctx, {
      stage: 'bible', step: `bible:${group.key}`, agent: group.lead, label: group.label, system: `${EDITOR}\n\n${RULES}`, schema: SCHEMAS.get(group)!, maxTokens: 48_000,
      parts: [
        { text: `${block('records', all)}\n\nOriginal passages:\n${bookText(passages)}`, cache: true },
        { text: `${roleText(group.lead)}${methods(project, group.lead)}\n\n${group.task}\n\nSections to write now, with the detail labels each entry should carry. Where the text is silent on one, write "${notEstablished(project)}"\n${labels.map((l) => `- ${l.key} (${l.about}): ${l.details.join('; ')}`).join('\n')}` },
      ],
      check: (v) => [
        ...v.entries.flatMap((e) => entryProblems(project, e)),
        ...labels.filter((l) => l.key !== 'subplots' && !v.entries.some((e) => e.section === l.key)).map((l) => `There is no entry for ${l.key}. If the text establishes nothing, give one entry of the kind not-established.`),
      ],
    });
    made.push(...a.entries.map((e) => toEntry(project, e, '', group.lead)));
    finish(ctx, `bible:${group.key}`);
  }
  mergeBible(project, made, groups.flatMap((g) => g.sections));
  finish(ctx, 'bible');
  await project.save('bible', 'flags', 'checkpoints', 'requests');
  progress.step('Building the story bible', 'Finished', groups.length, groups.length);
}

/** A rebuild never discards what the user wrote, corrected or marked. Sections that were not rebuilt stay as they are. */
function mergeBible(project: Project, made: BibleEntry[], sections: BibleSection[]) {
  const old = project.bible?.entries ?? [];
  const keep = old.filter((e) => settledEntry(e) || e.mustPreserve || e.filmChange || !sections.includes(e.section));
  const same = (a: BibleEntry, b: BibleEntry) => a.section === b.section && a.title.toLowerCase() === b.title.toLowerCase();
  const next: BibleEntry[] = [];
  for (const m of made) {
    const prev = old.find((o) => same(o, m));
    if (prev && keep.includes(prev)) {
      next.push(settledEntry(prev) ? prev : { ...m, id: prev.id, mustPreserve: prev.mustPreserve, ...(prev.preserve?.by === 'user' ? { preserve: prev.preserve } : {}), ...(prev.filmChange ? { filmChange: prev.filmChange } : {}), history: prev.history ?? [] });
    } else next.push({ ...m, id: prev?.id ?? project.nextId('E'), history: prev?.history ?? [] });
  }
  for (const k of keep) if (!next.some((n) => n.id === k.id)) next.push(k);
  // Titles the makers used to point at each other become ids where they can.
  for (const e of next) if (e.related) e.related = uniq(e.related.map((r) => next.find((x) => x.id === r || x.title.toLowerCase() === r.toLowerCase())?.id ?? r)).filter((r) => r !== e.id);
  sortEntries(next);
  project.bible = { entries: next, builtAt: now(), scope: bibleScope(project), seen: project.records.interpretations.map((i) => i.id) } satisfies Bible;
}
export function sortEntries(all: BibleEntry[]) {
  const order = BIBLE_SECTIONS.map((s) => s.key);
  all.sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section));
}

export const entryText = (e: BibleEntry) =>
  `${e.id} [${e.section}; ${e.kind ? `${e.kind}; ` : ''}${e.basis}; ${e.importance}${e.mustPreserve ? '; MUST PRESERVE' : ''}] ${e.title}: ${e.summary}${e.details.map((d) => ` ${d.label}: ${d.value}`).join('')}${e.uncertainty ? ` Unsure: ${e.uncertainty}` : ''}${e.matters ? ` Matters because: ${e.matters}` : ''}${e.risk ? ` For a film: ${e.risk}` : ''}${e.preserve ? ` Has to survive${e.preserve.by === 'user' ? ' (set by the user)' : ''}: ${e.preserve.what} Because: ${e.preserve.why} Otherwise: ${e.preserve.loss} Or by: ${e.preserve.alternatives}` : ''}${e.filmChange?.approved ? ` APPROVED CHANGE FOR THE FILM: ${e.filmChange.text}` : ''}`;
export function bibleText(b: Bible, only?: (e: BibleEntry) => boolean): string {
  return b.entries.filter(only ?? (() => true)).map((e) => `${entryText(e)} (${e.refs.map((r) => r.pid).join(', ')})`).join('\n');
}
export const bibleHash = (e: BibleEntry) => sha(stable([e.title, e.summary, e.details, e.kind ?? '', e.filmChange?.approved ? e.filmChange.text : '']), 12);
