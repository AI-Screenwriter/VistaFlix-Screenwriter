import type {
  Basis, BookScene, CharacterNote, Fact, Interpretation, InterpretationType, KnowledgeEvent, ReadingUnit, SourceRef, Thread,
} from '../../shared/types';
import { AnswerRejected, ask, OutputTooLong, type Ctx } from '../ai/ask';
import { block, bookText, EDITOR, learn } from '../ai/prompts';
import { BASES, list, obj, oneOf, refs, str } from '../ai/schema';
import { finish } from '../checkpoints';
import { openBlocking } from '../ingest/coverage';
import type { Project } from '../project';
import { now, sha, uniq, UserError, words } from '../util';

export const TYPES: InterpretationType[] = ['idiom', 'figurative', 'sarcasm', 'irony', 'humor', 'anecdote', 'subtext', 'unreliable-narration', 'foreshadowing', 'symbol', 'context', 'contradiction', 'concealed-intention', 'say-know-do', 'theme'];

type R = { pid: string; quote: string }[];
export interface ReadingAnswer {
  scenes: { title: string; from: string; to: string; kind: BookScene['kind']; story_time: string; mode: BookScene['mode']; place: string; characters: string[]; what_happens: string; dramatic_function: string; emotional_movement: string; screen_note: string }[];
  interpretations: { type: InterpretationType; reading: string; basis: Basis; refs: R; alternatives: string; why_it_matters: string }[];
  character_notes: { character: string; aspect: CharacterNote['aspect']; note: string; refs: R }[];
  knowledge: { who: string; what: string; state: KnowledgeEvent['state']; refs: R }[];
  threads: { kind: Thread['kind']; label: string; note: string; refs: R; answers: string }[];
  facts: { kind: Fact['kind']; note: string; refs: R }[];
  revisions: { id: string; reading: string; basis: Basis; reason: string; refs: R }[];
  characters: { name: string; aliases: string[]; description: string }[];
  unclear: { pid: string; problem: string }[];
  story_so_far: string;
}

const schema = obj({
  scenes: list(obj({
    title: str(), from: str('First paragraph id'), to: str('Last paragraph id'),
    kind: oneOf(['scene', 'summary', 'reflection', 'other']),
    story_time: str('When this happens in the story, relative to other events'),
    mode: oneOf(['present', 'flashback', 'flashforward', 'imagined', 'habitual']),
    place: str(), characters: list(str()), what_happens: str(),
    dramatic_function: str('What would be lost if this were gone'),
    emotional_movement: str('How feeling shifts for the character and for the reader'),
    screen_note: str('What here is already visible or audible, and what lives only in the prose'),
  }), 'Together the scenes cover every paragraph of this passage, in order, with no gaps or overlaps'),
  interpretations: list(obj({ type: oneOf(TYPES), reading: str(), basis: oneOf(BASES), refs, alternatives: str('Other defensible readings, or empty'), why_it_matters: str('Consequence for the adaptation') })),
  character_notes: list(obj({ character: str(), aspect: oneOf(['says', 'believes', 'knows', 'does', 'wants', 'conceals', 'trait', 'voice', 'relationship', 'change']), note: str(), refs })),
  knowledge: list(obj({ who: str('A character, or "Reader"'), what: str(), state: oneOf(['learns', 'suspects', 'is-misled', 'already-knows', 'does-not-know']), refs })),
  threads: list(obj({ kind: oneOf(['setup', 'payoff', 'secret', 'reveal', 'foreshadowing', 'question']), label: str(), note: str(), refs, answers: str('Id of the earlier thread this pays off or answers, such as T004, or empty') })),
  facts: list(obj({ kind: oneOf(['world-rule', 'historical', 'chronology', 'object', 'location', 'imagery']), note: str(), refs })),
  revisions: list(obj({ id: str('Id of an earlier interpretation'), reading: str(), basis: oneOf(BASES), reason: str(), refs }), 'Earlier readings that this passage changes'),
  characters: list(obj({ name: str(), aliases: list(str()), description: str() }), 'Characters first seen here, or earlier ones with a new name or alias'),
  unclear: list(obj({ pid: str(), problem: str() }), 'Passages you could not make sense of'),
  story_so_far: str('The whole story up to the end of this passage, 150 to 300 words, including open questions'),
});

const TASK = `Read the passage closely, sentence by sentence, and record what it does. This is one part of a complete sequential reading of the book. Later stages will depend on these records, and will return to the original passages through your references.

Divide the passage into its scenes and connecting stretches so that every paragraph belongs to exactly one.

Then record what a skilled adapter would need to notice:
- Meaning that is not literal: idiom, figurative language, irony, sarcasm, humor, anecdotes told for a purpose.
- Subtext: what is really being said or avoided, and what a character conceals.
- The narrator: whose view this is, what it leaves out, where it may mislead, and any sign that events are imagined, misremembered or told out of order.
- The gap between what a character says, believes, knows and does. Record contradictions; do not smooth them over.
- Cultural and historical context the text relies on, as far as the passage supports it.
- Setups, planted objects, repeated images, withheld information, and payoffs of earlier threads.
- Who learns, suspects or is misled about what, the reader included.

Use the earlier records to connect this passage to what came before. When this passage changes an earlier reading, list it under revisions. When you cannot settle a reading, mark it uncertain or conflicting and give the alternatives.

Be selective in interpretations: record those that would change how a scene is adapted. Be complete in scenes.`;

/** Splits the story into passages of readable size, preferring chapter boundaries. */
export function planUnits(project: Project, size = 4500): ReadingUnit[] {
  const units: ReadingUnit[] = [];
  let cur: { p: { id: string; text: string }; ch: { id: string; title: string } }[] = [];
  let n = 0;
  const flush = () => {
    if (!cur.length) return;
    const first = cur[0].ch;
    const last = cur.at(-1)!.ch;
    units.push({
      id: `U${String(units.length + 1).padStart(3, '0')}`,
      label: first === last ? first.title : `${first.title} to ${last.title}`,
      from: cur[0].p.id, to: cur.at(-1)!.p.id, words: n, pids: cur.map((x) => x.p.id), textHash: hashText(cur.map((x) => x.p)),
    });
    cur = [];
    n = 0;
  };
  for (const x of project.storyParagraphs()) {
    const w = words(x.p.text);
    const newChapter = cur.length > 0 && cur.at(-1)!.ch !== x.ch;
    if ((newChapter && n > size * 0.4) || (n > 0 && n + w > size * 1.25) || (n >= size && !newChapter)) flush();
    cur.push(x);
    n += w;
  }
  flush();
  return units;
}

export const hashText = (ps: { id: string; text: string }[]) => sha(ps.map((p) => `${p.id}:${p.text}`).join('\n'), 24);

/** Paragraphs of the story that no completed reading covers, or that changed after they were read. */
export function unreadParagraphs(project: Project): string[] {
  const read = new Set<string>();
  for (const u of project.records.units) {
    if (!u.readAt) continue;
    const ps = u.pids.map((id) => project.paragraph(id)?.p).filter((p) => !!p);
    if (ps.length === u.pids.length && hashText(ps) === u.textHash) u.pids.forEach((id) => read.add(id));
  }
  return project.storyParagraphs().filter((x) => !read.has(x.p.id)).map((x) => x.p.id);
}

export function assertSourceReady(project: Project) {
  if (!project.book) throw new UserError('Import a book first.');
  const open = openBlocking(project.issues);
  if (open.length) {
    throw new UserError(`${open.length === 1 ? 'One source problem has' : `${open.length} source problems have`} to be settled before the book can be read.`, 'Open Source, then fix each problem or accept it with a note.');
  }
}

export async function readBook(ctx: Ctx, unitSize?: number, again?: string): Promise<void> {
  const { project, progress } = ctx;
  assertSourceReady(project);
  const rec = project.records;
  if (!rec.units.length || (rec.units.every((u) => !u.readAt) && unreadParagraphs(project).length)) rec.units = planUnits(project, unitSize);
  else refreshUnits(project);
  await project.save('records');

  for (let i = 0; i < rec.units.length; i++) {
    const u = rec.units[i];
    const redo = u.id === again;
    if (u.readAt && !redo) continue;
    progress.step('Reading closely', u.label, i, rec.units.length);
    try {
      // The present notes on a passage give way only once the new ones have arrived.
      const before = redo ? structuredClone([rec, project.flags] as const) : null;
      if (redo) dropUnit(project, u, 'is being read again, as you asked');
      try {
        await readUnit(ctx, u);
      } catch (e) {
        if (before) { Object.assign(rec, { crossCheckedAt: undefined }, before[0]); project.flags = before[1]; }
        throw e;
      }
    } catch (e) {
      if (!(e instanceof OutputTooLong) || u.pids.length < 2 || redo) throw e;
      // Dense passages can need a longer answer than the model allows; read them in two halves.
      const half = Math.ceil(u.pids.length / 2);
      const mk = (pids: string[], suffix: string): ReadingUnit => {
        const ps = pids.map((id) => project.paragraph(id)!.p);
        return { ...u, id: `${u.id}${suffix}`, from: pids[0], to: pids.at(-1)!, pids, words: ps.reduce((n, p) => n + words(p.text), 0), textHash: hashText(ps) };
      };
      rec.units.splice(i, 1, mk(u.pids.slice(0, half), 'a'), mk(u.pids.slice(half), 'b'));
      progress.log(`"${u.label}" is dense, so it will be read in two parts.`);
      i--;
    }
  }
  progress.step('Reading closely', 'Finished', rec.units.length, rec.units.length);
}

/** After a text correction, only the passages that contain it are read again. */
function refreshUnits(project: Project) {
  const rec = project.records;
  const live = new Set(project.storyParagraphs().map((x) => x.p.id));
  const covered = new Set<string>();
  for (const u of rec.units) {
    u.pids = u.pids.filter((id) => live.has(id));
    const ps = u.pids.map((id) => project.paragraph(id)!.p);
    const h = hashText(ps);
    if (h !== u.textHash) {
      u.textHash = h;
      if (u.readAt) dropUnit(project, u);
    }
    u.pids.forEach((id) => covered.add(id));
  }
  rec.units = rec.units.filter((u) => u.pids.length);
  // Re-included material is added as its own passages, in book order.
  const missing = planUnits(project).flatMap((u) => u.pids).filter((id) => !covered.has(id));
  let run: string[] = [];
  const flush = () => {
    if (!run.length) return;
    const ps = run.map((id) => project.paragraph(id)!.p);
    rec.units.push({ id: project.nextId('UX'), label: project.paragraph(run[0])!.ch.title, from: run[0], to: run.at(-1)!, words: ps.reduce((n, p) => n + words(p.text), 0), pids: run, textHash: hashText(ps) });
    run = [];
  };
  for (const id of missing) {
    if (run.length && (project.position(id) - project.position(run.at(-1)!) > 1 || run.length > 80)) flush();
    run.push(id);
  }
  flush();
  rec.units.sort((a, b) => project.position(a.pids[0]) - project.position(b.pids[0]));
}

function dropUnit(project: Project, u: ReadingUnit, why = 'was corrected and is being read again') {
  const rec = project.records;
  const gone = rec.scenes.filter((s) => s.unit === u.id).map((s) => s.id);
  const inUnit = (r: { refs: SourceRef[] }) => r.refs.length > 0 && r.refs.every((x) => u.pids.includes(x.pid));
  rec.scenes = rec.scenes.filter((s) => s.unit !== u.id);
  rec.interpretations = rec.interpretations.filter((i) => i.unit !== u.id || i.userDecision);
  rec.notes = rec.notes.filter((n) => !inUnit(n));
  rec.knowledge = rec.knowledge.filter((n) => !inUnit(n));
  rec.threads = rec.threads.filter((n) => !inUnit(n));
  rec.facts = rec.facts.filter((n) => !inUnit(n));
  rec.summaries = rec.summaries.filter((s) => s.unit !== u.id);
  rec.unclear = rec.unclear.filter((x) => !u.pids.includes(x.pid));
  delete u.readAt;
  // Readings that rest on this passage are tested again. The rest keep the check they have passed.
  for (const i of rec.interpretations) if (i.unit === u.id || i.refs.some((r) => u.pids.includes(r.pid))) delete i.checked;
  delete rec.crossCheckedAt;
  // An acceptance by the user covered the readings as they were.
  delete rec.settled;
  if (gone.length) project.flagImpact({ pids: u.pids }, `The source text of "${u.label}" ${why}.`);
}

const READ = () => `${EDITOR}\n\n${TASK}`;
learn('read', () => [READ(), schema]);

async function readUnit(ctx: Ctx, u: ReadingUnit) {
  const { project } = ctx;
  const rec = project.records;
  const before = rec.units.slice(0, rec.units.indexOf(u));
  const summary = rec.summaries.find((s) => s.unit === before.at(-1)?.id)?.text ?? '';
  const known = rec.characters.map((c) => `${c.name}${c.aliases.length ? ` (also ${c.aliases.join(', ')})` : ''}: ${c.description}`).join('\n');
  const threads = rec.threads.map((t) => `${t.id} [${t.kind}] ${t.label}: ${t.note}`).join('\n');
  const open = rec.interpretations.slice(-120).map((i) => `${i.id} [${i.type}, ${i.basis}] ${i.reading}`).join('\n');
  const tail = before.length ? before.at(-1)!.pids.slice(-3).map((id) => project.paragraph(id)!.p) : [];
  const ps = u.pids.map((id) => project.paragraph(id)!.p);

  const check = (a: ReadingAnswer) => {
    const bad: string[] = [];
    const at = new Map(u.pids.map((id, i) => [id, i]));
    let next = 0;
    for (const s of a.scenes) {
      const f = at.get(s.from);
      const t = at.get(s.to);
      if (f === undefined || t === undefined || t < f) {
        bad.push(`Scene "${s.title}" has a paragraph range that is not in this passage (${s.from} to ${s.to}).`);
        continue;
      }
      if (f > next) bad.push(`No scene covers ${u.pids[next]}${f - 1 > next ? ` to ${u.pids[f - 1]}` : ''}.`);
      if (f < next) bad.push(`Scene "${s.title}" overlaps the one before it.`);
      next = Math.max(next, t + 1);
    }
    if (next < u.pids.length) bad.push(`No scene covers ${u.pids[next]} to ${u.pids.at(-1)}.`);
    const all = [...a.interpretations, ...a.character_notes, ...a.knowledge, ...a.threads, ...a.facts, ...a.revisions].flatMap((x) => x.refs);
    const wrong = all.map((r) => project.checkRef(r)).filter((r) => !r.verified);
    for (const r of wrong.slice(0, 12)) bad.push(`The words "${r.quote.slice(0, 80)}" are not in ${r.pid}.`);
    if (a.interpretations.some((i) => !i.refs.length)) bad.push('Every interpretation needs at least one reference.');
    return bad;
  };

  let a: ReadingAnswer;
  try {
    a = await ask<ReadingAnswer>(ctx, {
      stage: 'read', step: `read:${u.id}`, label: u.label, system: READ(), schema, check, maxTokens: 48_000,
      parts: [
        { text: `${block('story_so_far', summary)}\n${block('known_characters', known)}\n${block('earlier_threads', threads)}\n${block('earlier_interpretations', open)}` },
        ...(tail.length ? [{ text: `The end of the previous passage, for continuity only. It has already been read:\n${bookText(tail, 'previous_text')}` }] : []),
        { text: `The passage to read now, from ${u.from} to ${u.to}:\n${bookText(ps)}` },
      ],
    });
  } catch (e) {
    // Bad quotations are kept but marked; a gap in coverage is never accepted.
    if (!(e instanceof AnswerRejected) || !e.answer || e.problems.some((p) => /scene/i.test(p) && !/words "/.test(p))) throw e;
    ctx.progress.log(`Some quotations in "${u.label}" could not be matched to the book. They are marked unverified.`, 'warn');
    a = e.answer as ReadingAnswer;
  }
  storeReading(project, u, a);
  u.readAt = now();
  finish(ctx, `read:${u.id}`);
  await project.save('records', 'flags', 'checkpoints', 'requests');
}

/** An unmatched quotation cannot support an "explicit" claim. */
export const honest = (basis: Basis, refs: SourceRef[]): Basis => (basis === 'explicit' && !refs.some((r) => r.verified) ? 'uncertain' : basis);

export function storeReading(project: Project, u: ReadingUnit, a: ReadingAnswer) {
  const rec = project.records;
  const R = (rs: R) => rs.map((r) => project.checkRef(r));
  for (const s of a.scenes) {
    rec.scenes.push({
      id: project.nextId('B'), unit: u.id, title: s.title, from: s.from, to: s.to, kind: s.kind, storyTime: s.story_time, mode: s.mode, place: s.place,
      characters: s.characters, whatHappens: s.what_happens, dramaticFunction: s.dramatic_function, emotionalMovement: s.emotional_movement, screenNote: s.screen_note,
    });
  }
  rec.scenes.sort((x, y) => project.position(x.from) - project.position(y.from));
  for (const i of a.interpretations) {
    const r = R(i.refs);
    const basis = honest(i.basis, r);
    rec.interpretations.push({
      id: project.nextId('I'), unit: u.id, type: i.type, reading: i.reading, basis, refs: r, alternatives: i.alternatives, whyItMatters: i.why_it_matters,
      history: [{ at: now(), by: 'model', reading: i.reading, basis, reason: 'First reading' }],
    });
  }
  for (const n of a.character_notes) rec.notes.push({ id: project.nextId('N'), character: n.character, aspect: n.aspect, note: n.note, refs: R(n.refs) });
  for (const k of a.knowledge) rec.knowledge.push({ id: project.nextId('K'), who: k.who, what: k.what, state: k.state, refs: R(k.refs) });
  for (const t of a.threads) {
    const id = project.nextId('T');
    const earlier = rec.threads.find((x) => x.id === t.answers);
    earlier?.linkedTo.push(id);
    rec.threads.push({ id, kind: t.kind, label: t.label, note: t.note, refs: R(t.refs), linkedTo: earlier ? [earlier.id] : [] });
  }
  for (const f of a.facts) rec.facts.push({ id: project.nextId('F'), kind: f.kind, note: f.note, refs: R(f.refs) });
  for (const v of a.revisions) reviseInterpretation(project, v.id, { reading: v.reading, basis: v.basis, reason: v.reason, refs: R(v.refs) }, 'model');
  for (const c of a.characters) {
    const same = rec.characters.find((x) => [x.name, ...x.aliases].some((n) => [c.name, ...c.aliases].map((m) => m.toLowerCase()).includes(n.toLowerCase())));
    if (same) same.aliases = uniq([...same.aliases, c.name, ...c.aliases]).filter((n) => n !== same.name);
    else rec.characters.push({ name: c.name, aliases: c.aliases, description: c.description });
  }
  rec.unclear.push(...a.unclear);
  rec.summaries = [...rec.summaries.filter((s) => s.unit !== u.id), { unit: u.id, text: a.story_so_far }];
}

/** Updates a reading, keeps its history, and marks the scenes that were built on it. */
export function reviseInterpretation(
  project: Project, id: string, next: { reading: string; basis: Basis; reason: string; refs?: SourceRef[] }, by: 'model' | 'user',
): string[] {
  const i: Interpretation | undefined = project.records.interpretations.find((x) => x.id === id);
  // A person's ruling outranks a later pass by the model.
  if (!i || (by === 'model' && i.userDecision)) return [];
  if (next.refs?.length) i.refs = [...i.refs, ...next.refs.filter((r) => !i.refs.some((x) => x.pid === r.pid && x.quote === r.quote))];
  const basis = honest(next.basis, i.refs);
  if (i.reading === next.reading && i.basis === basis && by === 'model') return [];
  i.reading = next.reading;
  i.basis = basis;
  i.history.push({ at: now(), by, reading: next.reading, basis, reason: next.reason });
  // Its owner has to weigh it again. What the user decides needs nobody's confirmation.
  delete i.resolvedAt;
  if (by === 'user') {
    i.userDecision = { at: now(), note: next.reason };
    i.kind = { explicit: 'fact', interpretation: 'interpretation', uncertain: 'ambiguity', conflicting: 'ambiguity', proposal: 'interpretation' }[basis] as Interpretation['kind'];
    delete i.question;
    delete i.toSettle;
  }
  return project.flagImpact({ pids: i.refs.map((r) => r.pid) }, `Interpretation ${id} changed: ${next.reason || next.reading}`.slice(0, 240));
}
