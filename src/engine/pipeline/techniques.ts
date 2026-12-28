import type { AgentKey, AreaKey, Plan, Technique, TechniqueKey } from '../../shared/types';
import { agentName, agentShort } from '../../shared/agents';
import { TECHNIQUE_DECISION, TECHNIQUES } from '../../shared/labels';
import { roleText } from '../agents/roles';
import { decisionsText, studiesText } from '../agents/state';
import { bookPart } from '../agents/council';
import { ask, type Ctx } from '../ai/ask';
import { block, EDITOR, learn } from '../ai/prompts';
import { list, obj, oneOf, refs, str } from '../ai/schema';
import { finish } from '../checkpoints';
import { scopeNote, type Project } from '../project';
import { methods } from '../skills/library';
import { researchText } from '../skills/research';
import { fold, now, sha, stable, uniq } from '../util';
import { bibleHash, bibleText } from './bible';
import { briefText, serialScenes } from './plan';

type R = { pid: string; quote: string }[];
export interface TechniqueAnswer {
  technique: TechniqueKey; decision: Technique['decision']; finding: string; gained: string; lost: string; effects: string; refs: R; entries: string[]; book_scenes: string[];
  mergers: Technique['mergers']; inventions: string[];
}
export const techniqueFields = {
  technique: oneOf(TECHNIQUES.map((t) => t.key)), decision: oneOf(['use', 'partly', 'decline'], 'decline is as good an answer as any, when the material supports it'),
  finding: str('What the film should do, or why it should leave this alone. Concrete, for this story'), gained: str(), lost: str(),
  effects: str('What it does to cause and effect, development, relationships, wardrobe and later payoffs'), refs, entries: list(str(), 'Ids of the bible entries it touches'), book_scenes: list(str(), 'Ids of the book scenes it touches'),
  mergers: list(obj({ film: str('Name in the film'), from: list(str(), 'Names in the book, two or more'), why: str() }), 'Only for composite characters. Empty if nobody is combined'),
  inventions: list(str(), 'People, talk or objects the book does not have. Empty if there are none'),
};
const schema = obj({ techniques: list(obj(techniqueFields)) });

export const TECHNIQUE_RULES = `The techniques are options, not rules. For each one, weigh whether it helps this story, and say so either way with passages from the book. Do not use one to look thorough, and do not force it on material that does not call for it. Do not invent an event that the supplied text does not contain. Whatever the book does not have is an adaptation choice and is named under inventions.`;
const WEIGH = () => `${EDITOR}\n\nA film is about to be planned from this book. You are one of six specialists, and the techniques below fall in your field.\n\n${TECHNIQUE_RULES}`;
learn('techniques', () => [WEIGH(), schema, TECHNIQUES.map((t) => t.ask)]);

const known = (p: Project, name: string) => [...p.records.characters.flatMap((c) => [c.name, ...c.aliases]), ...(p.bible?.entries ?? []).filter((e) => e.section === 'characters').map((e) => e.title)].some((n) => fold(n) === fold(name));
export function techniqueProblems(p: Project, x: TechniqueAnswer): string[] {
  const name = TECHNIQUES.find((t) => t.key === x.technique)!.label;
  return [
    ...(['finding', 'gained', 'lost', 'effects'] as const).filter((k) => !x[k].trim()).map((k) => `${name}: ${k} is empty. If there is nothing, say so.`),
    ...(x.refs.length ? [] : [`${name}: quote at least one passage that supports the judgment.`]),
    ...x.refs.filter((r) => !p.checkRef(r).verified).map((r) => `${name}: the words "${r.quote.slice(0, 80)}" are not in ${r.pid}.`),
    ...x.entries.filter((e) => !p.bible?.entries.some((y) => y.id === e)).map((e) => `${name}: there is no bible entry ${e}.`),
    ...x.book_scenes.filter((b) => !p.records.scenes.some((s) => s.id === b)).map((b) => `${name}: there is no book scene ${b}.`),
    ...(x.mergers.length && (x.technique !== 'composite' || x.decision === 'decline') ? [`${name}: mergers belong only to composite characters that are used.`] : []),
    ...(x.technique === 'composite' && x.decision !== 'decline' && !x.mergers.length ? [`${name}: name who is combined, and from whom.`] : []),
    ...x.mergers.flatMap((m) => [...(uniq(m.from.map(fold)).length > 1 ? [] : [`${name}: ${m.film} has to be made from at least two people of the book.`]), ...m.from.filter((n) => !known(p, n)).map((n) => `${name}: there is no ${n} in the records of the book.`)]),
  ];
}
export function toTechnique(p: Project, x: TechniqueAnswer, by: AgentKey, note: string, old?: Technique, issues?: string[]): Technique {
  const t = TECHNIQUES.find((y) => y.key === x.technique)!;
  const next: Technique = {
    id: t.id, key: t.key, decision: x.decision, finding: x.finding, gained: x.gained, lost: x.lost, effects: x.effects, refs: x.refs.map((r) => p.checkRef(r)), entries: uniq(x.entries), bookScenes: uniq(x.book_scenes), mergers: x.mergers, inventions: x.inventions.filter((y) => y.trim()),
    lead: t.lead, ...(old?.locked ? { locked: true } : {}), history: [...(old?.history ?? []), { at: now(), by, note, ...(issues?.length ? { issues } : {}) }],
  };
  next.madeFrom = basis(p, next);
  return next;
}

/** What an evaluation rests on. While none of it changes, the evaluation is used again. */
const basis = (p: Project, t: Pick<Technique, 'entries' | 'bookScenes'>): Record<string, string> => ({
  part: sha(scopeNote(p) ?? '', 12), brief: p.brief ? sha(stable([p.brief.runtime, p.brief.genre, p.brief.fidelity]), 12) : '',
  ...Object.fromEntries(t.entries.map((id) => { const e = p.bible?.entries.find((x) => x.id === id); return [id, e ? bibleHash(e) : 'gone']; })),
  ...Object.fromEntries(t.bookScenes.map((id) => { const s = p.records.scenes.find((x) => x.id === id); return [id, s ? sha(stable([s.whatHappens, s.characters]), 12) : 'gone']; })),
});
export const settledTechnique = (t: Technique) => (t.byUser ? 'decided by the user' : t.locked ? 'locked by the user' : undefined);
/** Techniques of the plan that were never weighed, or rest on something that has changed. */
export function staleTechniques(p: Project, all: Technique[] | undefined = p.plan?.techniques): string[] {
  return TECHNIQUES.filter((t) => { const x = all?.find((y) => y.key === t.key); return !x || (!settledTechnique(x) && Object.entries(basis(p, x)).some(([k, v]) => x.madeFrom?.[k] !== v)); }).map((t) => t.id);
}

/** Has the leads weigh what needs weighing and returns all four. Nothing is stored here. */
export async function weighTechniques(ctx: Ctx, have: Technique[], guard: () => void = () => ctx.progress.check()): Promise<Technique[]> {
  const { project: p, progress } = ctx;
  const todo = TECHNIQUES.filter((t) => staleTechniques(p, have).includes(t.id));
  const out = [...have];
  const leads = uniq(todo.map((t) => t.lead));
  for (const [i, lead] of leads.entries()) {
    guard();
    const mine = todo.filter((t) => t.lead === lead);
    progress.step('Weighing the craft techniques', mine.map((t) => t.label).join(', '), i, leads.length);
    const step = `techniques:${lead}`;
    const a = await ask<{ techniques: TechniqueAnswer[] }>(ctx, {
      stage: 'plan', step, agent: lead, label: `Craft techniques: ${agentShort(lead)}`, system: WEIGH(), schema, maxTokens: 12_000,
      parts: [
        { text: bookPart(ctx, p.records.scenes.flatMap((s) => [s.from, s.to])), cache: true },
        { text: `${block('brief', briefText(p.brief!))}\n${block('bible', bibleText(p.bible!))}${studiesText(p, true)}\n${researchText(p)}\n${decisionsText(p)}\n${block('scenes_of_the_book', serialScenes(p))}`, cache: true },
        { text: `${roleText(lead)}${methods(p, lead)}\n\nWeigh ${mine.length === 1 ? 'this technique' : 'these techniques'}, with one entry for each:\n${mine.map((t) => { const old = have.find((x) => x.key === t.key); return `- ${t.key} (${t.label}): ${t.ask} ${t.with.map(agentName).join(' and ')} will test your answer.${old ? ` It was weighed before, and something it rests on has changed. Earlier answer: ${techniqueText(old)}` : ''}`; }).join('\n')}` },
      ],
      check: (v) => [
        ...mine.filter((t) => v.techniques.filter((x) => x.technique === t.key).length !== 1).map((t) => `Give exactly one entry for ${t.key}.`),
        ...v.techniques.filter((x) => !mine.some((t) => t.key === x.technique)).map((x) => `${x.technique} was not given to you.`),
        ...v.techniques.flatMap((x) => techniqueProblems(p, x)),
      ],
    });
    for (const x of a.techniques) {
      const old = out.find((y) => y.key === x.technique);
      const next = toTechnique(p, x, lead, old ? 'Weighed again after a change underneath it.' : 'Weighed.', old);
      if (old) out[out.indexOf(old)] = next; else out.push(next);
    }
    finish(ctx, step);
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

export const techniqueText = (t: Technique) => `${t.id} [${TECHNIQUES.find((x) => x.key === t.key)!.label}; ${TECHNIQUE_DECISION[t.decision].toLowerCase()}] ${t.finding} Gained: ${t.gained} Lost: ${t.lost} Effects: ${t.effects}${t.mergers.length ? ` Combined: ${t.mergers.map((m) => `${m.from.join(' and ')} become ${m.film} (${m.why})`).join('; ')}.` : ''}${t.inventions.length ? ` Not in the book, a choice for the film: ${t.inventions.join('; ')}.` : ''}${t.entries.length ? ` Entries: ${t.entries.join(', ')}.` : ''}${t.bookScenes.length ? ` Book scenes: ${t.bookScenes.join(', ')}.` : ''} (${t.refs.map((r) => `${r.pid} "${r.quote}"`).join('; ')})`;
export const techniquesText = (all: Technique[] | undefined) => (all?.length ? `${block('craft_techniques', all.map((t) => `${techniqueText(t)}${settledTechnique(t) ? ` [${settledTechnique(t)}]` : ''}`).join('\n'))}\nFollow what was decided about them.` : '');

/** The scenes of the film in which a technique shows. */
export function techniqueScenes(plan: Plan | null, t: Technique): string[] {
  if (t.decision === 'decline') return [];
  return (plan?.scenes ?? []).filter((s) => s.bookScenes.some((b) => t.bookScenes.includes(b)) || s.characters.some((c) => t.mergers.some((m) => fold(m.film) === fold(c)))).map((s) => s.id);
}
/** A person who was merged into another may not walk through the film under the old name. */
export function mergerFaults(p: Project): { item: string; text: string; area: AreaKey }[] {
  return (p.plan?.techniques ?? []).filter((t) => t.decision !== 'decline').flatMap((t) => t.mergers.flatMap((m) => {
    const gone = m.from.filter((n) => fold(n) !== fold(m.film));
    const at = (p.plan?.scenes ?? []).filter((s) => s.characters.some((c) => gone.some((n) => fold(n) === fold(c))));
    return [
      ...at.map((s) => ({ item: s.id, area: 'completeness' as const, text: `${s.id} still names ${s.characters.filter((c) => gone.some((n) => fold(n) === fold(c))).join(' and ')}, who became ${m.film} under ${t.id}.` })),
      ...((p.plan?.scenes ?? []).some((s) => s.characters.some((c) => fold(c) === fold(m.film))) ? [] : [{ item: t.id, area: 'completeness' as const, text: `${t.id} combines ${m.from.join(' and ')} into ${m.film}, but no scene has ${m.film} in it.` }]),
    ];
  }));
}
