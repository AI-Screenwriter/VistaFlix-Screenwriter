import type { Basis, Bible, BibleEntry, BibleSection, Records } from '../../shared/types';
import { BIBLE_SECTIONS } from '../../shared/labels';
import { ask, inputBudget, type Ctx } from '../ai/ask';
import { block, bookText, EDITOR, learn } from '../ai/prompts';
import { BASES, list, obj, oneOf, refs, str } from '../ai/schema';
import { finish } from '../checkpoints';
import type { Project } from '../project';
import { now, tokens, uniq, UserError } from '../util';
import { studiesText } from '../agents/state';
import { around } from './crosscheck';
import { honest, unreadParagraphs } from './read';

export interface BibleAnswer {
  entries: { section: BibleSection; title: string; summary: string; details: { label: string; value: string }[]; basis: Basis; refs: { pid: string; quote: string }[]; importance: BibleEntry['importance'] }[];
}

const GROUPS: { sections: BibleSection[]; label: string; task: string }[] = [
  { sections: ['engine', 'premise', 'themes'], label: 'Premise and themes', task: 'Explain how this book works on its reader before anything else: its voice, its techniques, what it withholds, what makes it compelling. Under engine, give one entry per technique that an adaptation could lose. Then the premise and the themes, each tied to what happens rather than stated as an abstraction.' },
  { sections: ['characters'], label: 'Characters', task: 'Profile every character who affects the story, main and supporting. Give motives the text supports, contradictions included. Under Voice, describe how this person speaks, with their habits of phrasing, so their dialogue can be told apart from everyone else\'s.' },
  { sections: ['chronology', 'world', 'places'], label: 'Time, world and places', task: 'Put events in the order they happen in the story, and say where the book tells each one. Mark flashbacks, jumps, and events that are imagined or unreliable. Then the rules and historical facts the plot depends on, and the places, objects and images that carry meaning.' },
  { sections: ['conflicts', 'subplots'], label: 'Conflicts and subplots', task: 'Set out the main conflicts and each turning point in order. For subplots, say honestly what each gives the main story and what would be lost without it. If there are no subplots, give none.' },
  { sections: ['secrets', 'knowledge', 'ending'], label: 'Secrets, knowledge and ending', task: 'Pair every setup with its payoff and every secret with its reveal, with the passages for both. Track what each key character and the reader know at each stage. For the ending, list every earlier event that must be in place for it to convince.' },
];

const schemaFor = (sections: BibleSection[]) => obj({
  entries: list(obj({
    section: oneOf(sections), title: str(), summary: str(), details: list(obj({ label: str(), value: str() })), basis: oneOf(BASES), refs,
    importance: oneOf(['essential', 'important', 'supporting']),
  })),
});
learn('bible', () => [RULES, GROUPS.map((g) => g.task)]);
const SCHEMAS = new Map(GROUPS.map((g) => [g, schemaFor(g.sections)]));

const RULES = `You are building the story bible from the records of a complete reading. The bible describes the book only. Do not suggest changes for the film.

Each entry needs at least one reference with exact words from the book. Use importance honestly: essential means the story breaks without it.
Where a reading is marked uncertain, conflicting, or waiting for the user, keep it that way.
Five editors have studied the book separately. Reconcile their findings with the records. Where they read a passage differently, go by the passage, and if it allows both readings mark the entry conflicting and give both.`;

export function recordsText(r: Records): string {
  const R = (x: { refs: { pid: string; quote: string }[] }) => x.refs.map((q) => `${q.pid} "${q.quote}"`).join('; ');
  return [
    block('scenes_of_the_book', r.scenes.map((s) => `${s.id} ${s.from}-${s.to} [${s.kind}, ${s.mode}; ${s.storyTime}; ${s.place}] ${s.title}. ${s.whatHappens} Function: ${s.dramaticFunction} Emotion: ${s.emotionalMovement} Characters: ${s.characters.join(', ')}`).join('\n')),
    block('interpretations', r.interpretations.map((i) => `${i.id} [${i.type}, ${i.basis}${i.question ? ', waiting for the user' : ''}${i.userDecision ? ', decided by the user' : ''}] ${i.reading}${i.alternatives ? ` Alternatives: ${i.alternatives}` : ''} (${R(i)})`).join('\n')),
    block('character_notes', r.notes.map((n) => `${n.character} [${n.aspect}] ${n.note} (${R(n)})`).join('\n')),
    block('knowledge', r.knowledge.map((k) => `${k.who} ${k.state}: ${k.what} (${R(k)})`).join('\n')),
    block('threads', r.threads.map((t) => `${t.id} [${t.kind}]${t.linkedTo.length ? ` linked to ${t.linkedTo.join(', ')}` : ''} ${t.label}: ${t.note} (${R(t)})`).join('\n')),
    block('facts', r.facts.map((f) => `[${f.kind}] ${f.note} (${R(f)})`).join('\n')),
    block('characters', r.characters.map((c) => `${c.name}${c.aliases.length ? ` (${c.aliases.join(', ')})` : ''}: ${c.description}`).join('\n')),
    block('story', r.summaries.at(-1)?.text ?? ''),
  ].join('\n');
}

export async function buildBible(ctx: Ctx): Promise<void> {
  const { project, progress, settings } = ctx;
  const missing = unreadParagraphs(project);
  if (missing.length) throw new UserError(`${missing.length} paragraphs have not been read yet.`, 'Finish reading the book first.');
  if (!project.records.crossCheckedAt) throw new UserError('The first readings have not been checked against the whole book yet.', 'Run the whole-book check first.');
  // A bible made before the agents existed can still be rebuilt once they have studied the book.
  if (!project.agents.studiedAt) throw new UserError('The five agents have not studied the book yet.', 'Have them give their first findings, so the bible is built from all of them.');
  const rec = project.records;
  const all = `${recordsText(rec)}${studiesText(project, false)}`;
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

  const made: BibleEntry[] = [];
  for (let g = 0; g < GROUPS.length; g++) {
    const group = GROUPS[g];
    progress.step('Building the story bible', group.label, g, GROUPS.length);
    const labels = group.sections.map((k) => BIBLE_SECTIONS.find((s) => s.key === k)!);
    const a = await ask<BibleAnswer>(ctx, {
      stage: 'bible', label: group.label, system: `${EDITOR}\n\n${RULES}`, schema: SCHEMAS.get(group)!, maxTokens: 48_000,
      parts: [
        { text: `${block('records', all)}\n\nOriginal passages:\n${bookText(passages)}`, cache: true },
        { text: `${group.task}\n\nSections to write now, with the detail labels each entry should carry:\n${labels.map((l) => `- ${l.key} (${l.about}): ${l.details.join('; ')}`).join('\n')}` },
      ],
      check: (v) => {
        const bad: string[] = [];
        for (const e of v.entries) {
          if (!e.refs.length) bad.push(`"${e.title}" has no reference.`);
          for (const r of e.refs) if (!project.checkRef(r).verified) bad.push(`"${e.title}": the words "${r.quote.slice(0, 80)}" are not in ${r.pid}.`);
          const want = labels.find((l) => l.key === e.section)!.details;
          const lacks = want.filter((w) => !e.details.some((d) => d.label.toLowerCase() === w.toLowerCase()));
          if (lacks.length) bad.push(`"${e.title}" is missing: ${lacks.join(', ')}.`);
        }
        for (const l of labels) if (l.key !== 'subplots' && !v.entries.some((e) => e.section === l.key)) bad.push(`There is no entry for ${l.key}.`);
        return bad;
      },
    });
    for (const e of a.entries) {
      const r = e.refs.map((x) => project.checkRef(x));
      made.push({ id: '', section: e.section, title: e.title, summary: e.summary, details: e.details, basis: honest(e.basis, r), refs: r, importance: e.importance, mustPreserve: false, origin: 'model', editedByUser: false });
    }
  }
  mergeBible(project, made);
  finish(ctx, 'bible');
  await project.save('bible', 'flags', 'checkpoints', 'requests');
  progress.step('Building the story bible', 'Finished', GROUPS.length, GROUPS.length);
}

/** A rebuild never discards what the user wrote, corrected or marked. */
function mergeBible(project: Project, made: BibleEntry[]) {
  const old = project.bible?.entries ?? [];
  const keep = old.filter((e) => e.editedByUser || e.origin === 'user' || e.mustPreserve || e.filmChange);
  const same = (a: BibleEntry, b: BibleEntry) => a.section === b.section && a.title.toLowerCase() === b.title.toLowerCase();
  const next: BibleEntry[] = [];
  for (const m of made) {
    const prev = old.find((o) => same(o, m));
    if (prev && keep.includes(prev)) {
      next.push(prev.editedByUser ? prev : { ...m, id: prev.id, mustPreserve: prev.mustPreserve, ...(prev.filmChange ? { filmChange: prev.filmChange } : {}) });
    } else next.push({ ...m, id: prev?.id ?? project.nextId('E') });
  }
  for (const k of keep) if (!next.some((n) => n.id === k.id)) next.push(k);
  const order = BIBLE_SECTIONS.map((s) => s.key);
  next.sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section));
  project.bible = { entries: next, builtAt: now() } satisfies Bible;
}

export function bibleText(b: Bible, only?: (e: BibleEntry) => boolean): string {
  return b.entries.filter(only ?? (() => true)).map((e) =>
    `${e.id} [${e.section}; ${e.basis}; ${e.importance}${e.mustPreserve ? '; MUST PRESERVE' : ''}] ${e.title}: ${e.summary}${e.details.map((d) => ` ${d.label}: ${d.value}`).join('')}${e.filmChange?.approved ? ` APPROVED CHANGE FOR THE FILM: ${e.filmChange.text}` : ''} (${e.refs.map((r) => r.pid).join(', ')})`).join('\n');
}
