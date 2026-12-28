import type { AdaptationDecision, AgentKey, AreaKey, ArtifactKey, Beat, DecisionKind, HandoffKey, HandoffPoint, HandoffRecord, Handoffs, MandateKey, Mandate, OutlineKey, PlanItem, Technique, Visual } from '../../shared/types';
import { AGENTS, positionOf, serious, unsettled } from '../../shared/agents';
import { blocking, POLICY, RESPONSIBLE } from '../../shared/approval';
import { ARTIFACT_LABEL, BEAT_ROLE, KIND_OF_DECISION, MANDATE_POINTS, ORIGIN_LABEL, OUTLINE_POINTS } from '../../shared/labels';
import { ADAPTERS } from '../agents/artifacts';
import { bookPart, councilOf, isSettled, votesOf } from '../agents/council';
import { ROLES_VERSION, roleText } from '../agents/roles';
import { consensus, decisionsText, studiesText } from '../agents/state';
import { ask, type Ctx } from '../ai/ask';
import { block, EDITOR, learn } from '../ai/prompts';
import { list, obj, str } from '../ai/schema';
import { finish } from '../checkpoints';
import { scopeNote, type Project } from '../project';
import { methods } from '../skills/library';
import { researchText } from '../skills/research';
import { fold, now, sha, stable, uniq, UserError } from '../util';
import { bibleHash, bibleText } from './bible';
import { castText } from './design';
import { beatFields, decisionFields, pointFields, visualFields, type DecisionAnswer, type PointAnswer, type R, type VisualAnswer } from './fields';
import { briefText, itemText, serialScenes, settledItem } from './plan';
import { techniquesText, weighTechniques } from './techniques';

/**
 * What one expert hands to the next before anyone writes a scene: the mandate, the outline with its register of
 * decisions, the beat sheet and the visual treatment. The first two are documents of their own. The other two are
 * parts of the one plan, so that nothing has to be copied from one record into another.
 */
export const emptyHandoffs = (): Handoffs => ({ mandate: null, outline: null, settled: {}, records: [] });
export const CHAIN: HandoffKey[] = ['mandate', 'outline', 'beats', 'treatment'];

// ---------- Storing ----------

const basisOf = (p: Project, entries: string[]) => Object.fromEntries(entries.map((id) => { const e = p.bible?.entries.find((x) => x.id === id); return [id, e ? bibleHash(e) : 'gone']; }));
const change = (by: AgentKey | 'user', note: string, issues?: string[]) => ({ at: now(), by, note, ...(issues?.length ? { issues } : {}) });
export const toPoint = (p: Project, prefix: 'CM' | 'SO', x: PointAnswer, by: AgentKey, note: string, old?: HandoffPoint, issues?: string[]): HandoffPoint => ({
  id: `${prefix}-${x.key}`, key: x.key as MandateKey | OutlineKey, text: x.text.trim(), origin: x.origin !== 'choice' && !x.refs.some((r) => p.checkRef(r).verified) ? 'choice' : x.origin, refs: x.refs.map((r) => p.checkRef(r)), entries: uniq(x.entries),
  ...(old?.locked ? { locked: true } : {}), madeFrom: basisOf(p, x.entries), history: [...(old?.history ?? []), change(by, note, issues)],
});
export const toDecision = (p: Project, x: DecisionAnswer, id: string, by: AgentKey, note: string, old?: AdaptationDecision, issues?: string[]): AdaptationDecision => ({
  id, kind: x.kind, title: x.title, what: x.what, why: x.why, function: x.function, gained: x.gained, lost: x.lost, effects: x.effects, preservedBy: x.preserved_by, substitute: x.substitute, bookScenes: uniq(x.book_scenes), entries: uniq(x.entries), people: x.people, refs: x.refs.map((r) => p.checkRef(r)),
  major: x.major, alternatives: x.alternatives, ...(old?.locked ? { locked: true } : {}), madeFrom: basisOf(p, x.entries), history: [...(old?.history ?? []), change(by, note, issues)],
});
/** What a treatment was made for. When the event itself changes, it has to be thought through again. */
export const visualMark = (s: PlanItem) => sha(stable([s.heading, s.whatHappens, s.characters]), 12);
export const toVisual = (p: Project, s: PlanItem, x: VisualAnswer): Visual => ({ ...x, actions: x.actions.filter((a) => a.trim()), refs: x.refs.map((r) => p.checkRef(r)), madeFrom: visualMark(s) });

// ---------- What the user settled ----------

export const settledPoint = (x: { byUser?: boolean; locked?: boolean }) => (x.byUser ? 'written by the user' : x.locked ? 'locked by the user' : undefined);

// ---------- Text for the agents ----------

const cite = (r: R) => (r.length ? ` (${r.map((x) => `${x.pid} "${x.quote}"`).join('; ')})` : '');
const labelOf = (k: string) => [...MANDATE_POINTS, ...OUTLINE_POINTS].find((x) => x.key === k)!.label;
export const pointText = (x: HandoffPoint) => `${x.id} [${labelOf(x.key)}; ${ORIGIN_LABEL[x.origin].toLowerCase()}] ${x.text}${x.entries.length ? ` Bible: ${x.entries.join(', ')}.` : ''}${cite(x.refs)}`;
export const decisionText = (d: AdaptationDecision) => `${d.id} [${KIND_OF_DECISION[d.kind].toLowerCase()}${d.major ? '; major' : ''}] ${d.title}: ${d.what} Book scenes: ${d.bookScenes.join(', ') || 'none'}.${d.people.length ? ` People: ${d.people.join(', ')}.` : ''} In the book it: ${d.function} Why: ${d.why} Gained: ${d.gained} Lost: ${d.lost} Effects: ${d.effects} Carried by: ${d.preservedBy}${d.substitute ? ` Substitute considered: ${d.substitute}` : ''}${d.entries.length ? ` Bible: ${d.entries.join(', ')}.` : ''}${d.alternatives.length ? ` Alternatives: ${d.alternatives.map((a) => `${a.title}: ${a.approach} (${a.gain} / ${a.loss})`).join('; ')}` : ''}${cite(d.refs)}`;
/** The rule about the lens says by name whose it is. */
export const mandatePoint = (m: Mandate, x: HandoffPoint) => `${pointText(x)}${x.key === 'lens' ? ` The primary lens is ${m.lens}.` : ''}`;
export const mandateText = (p: Project) => { const m = p.handoffs.mandate; return m ? block('creative_mandate', m.points.map((x) => mandatePoint(m, x)).join('\n')) : ''; };
export const outlineText = (p: Project) => { const o = p.handoffs.outline; return o ? block('story_outline_and_decision_register', [...o.points.map(pointText), ...o.decisions.map(decisionText)].join('\n')) : ''; };
/**
 * What all later work rests on, without the bookkeeping. A decision of the register reaches the scenes it is about, and
 * no others. Empty where a project was planned before there were handoffs.
 */
export const chainBasis = (p: Project) => { const { mandate: m, outline: o } = p.handoffs; return m || o ? { mandate: m ? m.points.map((x) => mandatePoint(m, x)) : [], outline: o ? o.points.map(pointText) : [] } : undefined; };
export const beatLine = (b?: Beat) => (b ? ` Beat: ${BEAT_ROLE[b.role].toLowerCase()}. ${b.day}. Since the last scene: ${b.elapsed || 'nothing'}. Because: ${b.cause} Knowledge: ${b.knowledge} Threads: ${b.threads}${b.compression ? ` Time shortened: ${b.compression}` : ''}` : '');
export const visualLine = (v?: Visual) => (v ? ` Seen: ${v.actions.map((a, i) => `(${i + 1}) ${a}`).join(' ')} Setting: ${v.setting}${v.props.length ? ` Props: ${v.props.join('; ')}.` : ''}${v.sound.length ? ` Sound: ${v.sound.map((s) => `${s.cue} (${s.purpose})`).join('; ')}.` : ''}${v.inner.length ? ` Inner made visible: ${v.inner.map((s) => `${s.state}: ${s.shown}`).join('; ')}.` : ''}${v.partners ? ` Partner: ${v.partners}` : ''}${v.silence ? ` Left unsaid: ${v.silence}` : ''}${v.speech.length ? ` Speech has to: ${v.speech.join('; ')}.` : ''}${v.inventions.length ? ` Not in the book: ${v.inventions.join('; ')}.` : ''}${cite(v.refs)}` : '');
/** A scene as the beat sheet holds it. What the treatment adds later is not part of it. */
export const beatText = (x: PlanItem) => `${itemText({ ...x, innerToOuter: '', design: '', visual: undefined, beat: undefined })}${beatLine(x.beat)}`;
export const treatmentText = (x: PlanItem) => `${x.id} ${x.heading}: ${x.whatHappens}${x.innerToOuter ? ` Made visible: ${x.innerToOuter}` : ''}${x.design ? ` Looks: ${x.design}` : ''}${visualLine(x.visual)}`;

// ---------- Checks ----------

const lensOf = (p: Project, name: string) => [...p.records.characters.map((c) => [c.name, ...c.aliases]), ...(p.bible?.entries ?? []).filter((e) => e.section === 'characters').map((e) => [e.title])].find((n) => n.some((x) => fold(x) === fold(name)));
const refFaults = (p: Project, name: string, r: R) => r.filter((x) => !p.checkRef(x).verified).map((x) => `${name}: the words "${x.quote.slice(0, 80)}" are not in ${x.pid}.`);
const entryFaults = (p: Project, name: string, ids: string[]) => ids.filter((e) => !p.bible?.entries.some((y) => y.id === e)).map((e) => `${name}: there is no bible entry ${e}.`);
export function pointFaults(p: Project, x: PointAnswer): string[] {
  const name = labelOf(x.key);
  return [...(x.text.trim() ? [] : [`${name} is empty. If the text does not settle it, say so.`]), ...refFaults(p, name, x.refs), ...entryFaults(p, name, x.entries), ...(x.origin !== 'choice' && !x.refs.length ? [`${name}: this is said to come from the book, so quote the passage, or call it a choice.`] : [])];
}
export const lensFaults = (p: Project, name: string) => (lensOf(p, name) ? [] : [`The primary lens has to be one person of the records, by name. There is no "${name}".`]);
export function decisionFaults(p: Project, x: DecisionAnswer, name = `"${x.title}"`): string[] {
  const kept = (p.plan?.scenes ?? []).filter(settledItem);
  return [
    ...(['title', 'what', 'why', 'function', 'gained', 'lost', 'effects', 'preserved_by'] as const).filter((k) => !x[k].trim()).map((k) => `${name}: ${k} is empty. If there is nothing, say so.`),
    ...x.book_scenes.filter((b) => !p.records.scenes.some((s) => s.id === b)).map((b) => `${name}: there is no book scene ${b}.`), ...refFaults(p, name, x.refs), ...entryFaults(p, name, x.entries),
    ...(x.kind !== 'composite' && !x.book_scenes.length ? [`${name} names no book scene.`] : []), ...(x.kind === 'composite' && x.people.length < 2 ? [`${name}: name the people who become one.`] : []), ...(x.kind === 'combine' && x.book_scenes.length < 2 ? [`${name}: a combination needs at least two book scenes.`] : []),
    ...(x.kind === 'cut' && !x.substitute.trim() ? [`${name}: say which smaller substitute you considered.`] : []), ...(x.major && x.kind !== 'retain' && x.alternatives.length < 2 ? [`${name} is a major change and needs at least two alternatives.`] : []),
    ...(x.kind === 'cut' ? x.book_scenes.flatMap((b) => kept.filter((s) => s.bookScenes.includes(b)).map((s) => `${name}: ${b} is used by ${s.id}, which the user has settled, so it cannot be cut.`)) : []),
  ];
}
/** Whether every part of the book has a decision, and none has two that exclude each other. */
export function coverageFaults(p: Project, all: { kind: DecisionKind; bookScenes: string[]; id?: string; title: string }[]): string[] {
  const settled = new Set([...(p.plan?.scenes ?? []), ...(p.plan?.omissions ?? [])].filter(settledItem).flatMap((s) => s.bookScenes));
  const has = new Set(all.flatMap((d) => d.bookScenes));
  const cut = new Set(all.filter((d) => d.kind === 'cut').flatMap((d) => d.bookScenes));
  return [
    ...p.records.scenes.filter((s) => !has.has(s.id) && !settled.has(s.id)).map((s) => `Book scene ${s.id} ("${s.title}") has no decision.`),
    ...uniq(all.filter((d) => d.kind !== 'cut').flatMap((d) => d.bookScenes).filter((b) => cut.has(b))).map((b) => `Book scene ${b} is both cut and kept.`),
  ];
}
export function mandateFaults(p: Project): { item: string; text: string; area: AreaKey }[] {
  const m = p.handoffs.mandate;
  return m ? [...lensFaults(p, m.lens).map((text) => ({ item: 'CM-lens', text, area: 'viewpoint' as const })), ...MANDATE_POINTS.filter((k) => !m.points.some((x) => x.key === k.key)).map((k) => ({ item: '', text: `The mandate says nothing about: ${k.label}.`, area: 'viewpoint' as const }))] : [];
}
/** What the user requires to be preserved and nothing in the outline carries. */
const uncarried = (p: Project, all: { kind?: DecisionKind; entries: string[] }[]) => (p.bible?.entries ?? []).filter((e) => e.mustPreserve && !p.plan?.waivers.some((w) => w.entryId === e.id) && !all.some((x) => x.kind !== 'cut' && x.entries.includes(e.id)));
export function outlineFaults(p: Project): { item: string; text: string; area: AreaKey }[] {
  const o = p.handoffs.outline;
  if (!o) return [];
  return [
    ...coverageFaults(p, o.decisions).map((text) => ({ item: '', text, area: 'completeness' as const })), ...OUTLINE_POINTS.filter((k) => !o.points.some((x) => x.key === k.key)).map((k) => ({ item: '', text: `The outline says nothing about: ${k.label}.`, area: 'causality' as const })),
    ...uncarried(p, [...o.points, ...o.decisions]).map((e) => ({ item: '', text: `The user requires ${e.id} ("${e.title}") to be preserved, and nothing in the outline carries it.`, area: 'fidelity' as const })),
  ];
}
/** The beat sheet against the outline it was made from, while the plan is still being made. */
export function beatFaults(p: Project): { item: string; text: string; area: AreaKey }[] {
  const o = p.handoffs.outline;
  if (!o || !p.plan) return [];
  const cut = new Map(o.decisions.filter((d) => d.kind === 'cut').flatMap((d) => d.bookScenes.map((b) => [b, d.id])));
  const out: ReturnType<typeof beatFaults> = [];
  for (const s of p.plan.scenes) if (!settledItem(s)) for (const b of s.bookScenes) if (cut.has(b)) out.push({ item: s.id, area: 'completeness', text: `${s.id} uses book scene ${b}, which the approved outline cuts in ${cut.get(b)}.` });
  const used = new Set([...p.plan.scenes, ...p.plan.omissions].flatMap((s) => s.bookScenes));
  for (const s of p.records.scenes) if (!used.has(s.id) && !cut.has(s.id)) out.push({ item: '', area: 'completeness', text: `The outline keeps book scene ${s.id} ("${s.title}"), and no scene uses it.` });
  if (p.plan.scenes.every((s) => s.beat) && p.plan.scenes.length && !p.plan.scenes.some((s) => s.beat!.role === 'opening')) out.push({ item: p.plan.scenes[0].id, area: 'pacing', text: 'No scene is marked as the opening.' });
  const sum = Math.round(p.plan.scenes.reduce((n, s) => n + s.minutes, 0));
  if (p.brief && Math.abs(sum - p.brief.runtime) > Math.max(1, p.brief.runtime * 0.2)) out.push({ item: 'SHAPE', area: 'pacing', text: `The scenes add up to about ${sum} minutes, but the target is ${p.brief.runtime}.` });
  return out;
}
export const visualFaults = (p: Project, x: VisualAnswer, name: string) => [
  ...(x.actions.some((a) => a.trim()) ? [] : [`${name}: say what is seen.`]), ...(x.setting.trim() ? [] : [`${name}: say where it is and how it is staged.`]), ...refFaults(p, name, x.refs), ...x.sound.filter((s) => !s.purpose.trim()).map((s) => `${name}: the sound "${s.cue}" needs a purpose.`),
];
const stalePoint = (p: Project, x: { byUser?: boolean; locked?: boolean; entries: string[]; madeFrom: Record<string, string> }) => !settledPoint(x) && Object.entries(basisOf(p, x.entries)).some(([k, v]) => x.madeFrom[k] !== v);
/** Points and decisions whose bible entries have changed since. */
export const staleIn = (p: Project, k: 'mandate' | 'outline'): string[] => (k === 'mandate' ? p.handoffs.mandate?.points ?? [] : [...(p.handoffs.outline?.points ?? []), ...(p.handoffs.outline?.decisions ?? [])]).filter((x) => stalePoint(p, x)).map((x) => x.id);
/** They have been looked at beside the changed entries, whether or not anything had to change. */
export function freshen(p: Project, k: 'mandate' | 'outline', ids: string[]) {
  for (const x of [...(p.handoffs[k]?.points ?? []), ...(k === 'outline' ? p.handoffs.outline?.decisions ?? [] : [])]) if (ids.includes(x.id)) x.madeFrom = basisOf(p, x.entries);
}
export const staleVisuals = (p: Project) => (p.plan?.scenes ?? []).filter((s) => s.visual?.madeFrom !== visualMark(s));
export const untimed = (p: Project) => (p.plan?.scenes ?? []).filter((s) => !s.beat);

// ---------- Where the chain stands ----------

const chainOf = (p: Project) => `${p.handoffs.mandate?.builtAt ?? ''}|${p.handoffs.outline?.builtAt ?? ''}|${p.plan?.builtAt ?? ''}`;
/**
 * A project whose whole plan the council approved before there were handoffs keeps that approval. It is not sent
 * back to the start, and it is not said to have passed steps that it never took.
 */
export const madeBefore = (p: Project) => !p.handoffs.mandate && !p.handoffs.outline && p.plan?.approved?.by === 'agents';
/** The beats and the treatment were approved for this very plan. After that, changes are judged with the plan as a whole. */
export const passed = (p: Project, k: 'beats' | 'treatment') => p.handoffs.records.some((r) => r.artifact === k && (r.outcome === 'approved' || r.outcome === 'override') && r.of === chainOf(p));

// ---------- The record of each handoff ----------

const IN_CHAIN: HandoffRecord['artifact'][] = ['mandate', 'outline', 'beats', 'treatment', 'screenplay', 'design'];
const MADE_OF: Record<HandoffRecord['artifact'], HandoffRecord['artifact'][]> = {
  reading: [], bible: ['reading'], mandate: ['reading', 'bible'], outline: ['bible', 'mandate'], beats: ['mandate', 'outline'], treatment: ['mandate', 'beats'], plan: ['mandate', 'outline', 'beats', 'treatment'], screenplay: ['mandate', 'plan'], design: ['bible', 'screenplay'], guide: ['screenplay', 'design'],
};
const NEXT: Record<HandoffRecord['artifact'], string> = {
  reading: 'The agents build the story bible.', bible: 'The viewpoint expert writes the creative mandate.', mandate: 'The story expert writes the outline and the register of decisions.', outline: 'The structure expert writes the beat sheet and the timeline.', beats: 'The externalization expert writes the visual treatment.',
  treatment: 'The council reviews the assembled plan as a whole.', plan: 'The dialogue expert writes the screenplay.', screenplay: 'The visual expert finishes the lookbook, wardrobe, movement notes and continuity sheets.', design: 'The app checks the documents against each other, and the Editor Guide is written.', guide: 'Read everything, then export.',
};
const nameOfWork = (k: HandoffRecord['artifact']) => (IN_CHAIN.includes(k) ? AGENTS.find((a) => a.key === RESPONSIBLE[k])!.makes : ARTIFACT_LABEL[k as ArtifactKey]);

/** Writes down how a review ended, from the records themselves. The same end is not written down twice. */
export function recordHandoff(p: Project, k: HandoffRecord['artifact'], outcome: HandoffRecord['outcome']): void {
  const state = (x: HandoffRecord['artifact']) => (x === 'screenplay' ? consensus(p) : councilOf(p, ADAPTERS[x]));
  const c = state(k);
  const mine = p.agents.issues.filter((i) => (k === 'screenplay' ? !i.artifact : i.artifact === k));
  const of = ['beats', 'treatment'].includes(k) ? chainOf(p) : undefined;
  const last = p.handoffs.records.filter((r) => r.artifact === k).at(-1);
  if (last && last.revision === c.revision && last.outcome === outcome && last.of === of) return;
  const revised = mine.filter((i) => !last || i.history.some((h) => h.at > last.at));
  const line = (i: (typeof mine)[number]) => `${i.id} ${i.title}`;
  const items = k === 'screenplay' ? [] : ADAPTERS[k].items(p);
  const scenes = k === 'screenplay' ? p.approvedPlan?.scenes ?? [] : ['beats', 'treatment', 'plan', 'design', 'guide'].includes(k) ? p.plan?.scenes ?? [] : [];
  const expert = RESPONSIBLE[k];
  const given = c.revision ? (k === 'screenplay' ? p.agents.reviews : p.agents.artifactReviews.filter((r) => r.artifact === k)).filter((r) => r.revision === c.revision && !r.superseded) : [];
  p.handoffs.records.push({
    id: p.nextId('HO'), at: now(), artifact: k, title: nameOfWork(k), position: IN_CHAIN.includes(k) ? positionOf(expert) : null, expert, revision: c.revision, outcome, label: c.label, scope: scopeNote(p) ?? 'The whole book.',
    sources: uniq(items.length ? items.flatMap((i) => i.pids) : scenes.flatMap((s) => s.refs.map((r) => r.pid))), inputs: MADE_OF[k].filter((x) => x === 'screenplay' || ADAPTERS[x].exists(p)).map((x) => { const s = state(x); return { artifact: x, revision: s.revision, label: s.label }; }),
    ...(c.revision ? { votes: votesOf(c) } : {}), ...(given.length ? { outcomes: AGENTS.flatMap((a) => given.filter((r) => r.agent === a.key).slice(-1).map((r) => ({ agent: r.agent, decision: r.decision, ...(r.checked ? { checked: r.checked } : {}) }))) } : {}), findings: revised.map(line), decisions: p.agents.questions.filter((q) => q.stage === (k === 'screenplay' ? 'review' : k) && q.answer).map((q) => `${q.id} ${q.answer!.text}`),
    reservations: mine.filter((i) => i.status === 'reserved' || (i.status === 'open' && !serious(i))).map(line), blockers: outcome === 'approved' ? [] : [...c.why, ...mine.filter((i) => unsettled(i) && blocking(i)).map(line)],
    affected: { scenes: scenes.map((s) => s.id), characters: ['design', 'guide'].includes(k) ? (p.design?.characters ?? []).filter((x) => !x.absent).map((x) => x.id) : uniq(scenes.flatMap((s) => s.characters)), outfits: ['design', 'guide'].includes(k) ? (p.design?.outfits ?? []).map((o) => o.id) : [] },
    next: outcome === 'approved' || outcome === 'override' ? NEXT[k] : outcome === 'inspect' ? 'You opened the later stages to look at them. The agents still have to review this.' : 'It is not passed on until this is settled.', policy: POLICY.version, roles: ROLES_VERSION, ...(of ? { of } : {}),
  });
}

// ---------- 1. The mandate ----------

const mandateSchema = obj({ primary_lens: str('The name of the one person whose experience the film follows first'), points: list(obj(pointFields(MANDATE_POINTS.map((x) => x.key))), 'One entry for each point') });
export const MANDATE_RULES = `The mandate binds everyone who works after you. State rules that can be followed and checked, not wishes. Say what the book supports, with passages, and call the rest a choice. Keep open what the book leaves open. If only part of the book is supplied, do not settle what the rest would settle. What the user has set in the brief or decided is fixed.`;
const MANDATE = () => `${EDITOR}\n\nYou are the first of six experts who make a film from this book, one after the other. Write the creative mandate and lens brief that the other five work from. Choose one clear primary lens.\n\n${MANDATE_RULES}\n\nThe points:\n${MANDATE_POINTS.map((x) => `- ${x.key}: ${x.ask}`).join('\n')}`;
learn('mandate', () => [MANDATE(), mandateSchema]);

const material = (ctx: Ctx) => {
  const p = ctx.project;
  return [{ text: bookPart(ctx, p.records.scenes.flatMap((s) => [s.from, s.to])), cache: true as const }, { text: `${block('brief', briefText(p.brief!))}\n${block('bible', bibleText(p.bible!))}${studiesText(p, true)}\n${researchText(p)}\n${decisionsText(p)}`, cache: true as const }];
};
const each = (keys: string[], got: string[]) => keys.filter((k) => got.filter((x) => x === k).length !== 1).map((k) => `Give exactly one entry for ${k}.`);

export async function buildMandate(ctx: Ctx): Promise<void> {
  const { project: p, progress } = ctx;
  if (!p.bible || !isSettled(p, ADAPTERS.bible)) throw new UserError('The story bible is not approved yet.', 'Let the agents finish it, or accept it as it stands, under Story Bible.');
  if (!p.brief) throw new UserError('There is no adaptation brief yet.', 'Have one recommended, or fill it in yourself.');
  const old = p.handoffs.mandate;
  const fixed = old?.points.filter(settledPoint) ?? [];
  progress.step('Writing the creative mandate', p.book!.title, 0, 1);
  const a = await ask<{ primary_lens: string; points: PointAnswer[] }>(ctx, {
    stage: 'handoff', step: 'mandate', agent: 'tone', label: 'Creative mandate and lens brief', system: MANDATE(), schema: mandateSchema, maxTokens: 16_000,
    parts: [...material(ctx), { text: `${roleText('tone')}${methods(p, 'tone')}\n\n${fixed.length ? `${block('settled_by_the_user', fixed.map(pointText).join('\n'))}\nThese stay exactly as they are. Repeat them, and write the rest so that it works with them.\n\n` : ''}Write the mandate now.` }],
    check: (v) => [...lensFaults(p, v.primary_lens), ...each(MANDATE_POINTS.map((x) => x.key), v.points.map((x) => x.key)), ...v.points.flatMap((x) => pointFaults(p, x))],
  });
  const at = (k: string) => MANDATE_POINTS.findIndex((x) => x.key === k);
  p.handoffs.mandate = {
    lens: fixed.some((x) => x.key === 'lens') ? old!.lens : lensOf(p, a.primary_lens)![0], builtAt: now(),
    points: a.points.map((x) => fixed.find((f) => f.key === x.key) ?? toPoint(p, 'CM', x, 'tone', old ? 'Written again.' : 'Written.', old?.points.find((y) => y.key === x.key))).sort((x, y) => at(x.key) - at(y.key)),
  };
  delete p.handoffs.settled.mandate;
  finish(ctx, 'mandate');
  await p.save('handoffs', 'checkpoints', 'requests');
}

// ---------- 2. The outline and the register ----------

const outlineSchema = obj({ points: list(obj(pointFields(OUTLINE_POINTS.map((x) => x.key))), 'One entry for each point'), decisions: list(obj(decisionFields), 'Together they cover every scene of the book') });
export const OUTLINE_RULES = `- Fidelity means keeping the book's emotional experience, motives, themes, tension and voice. It does not mean copying every scene.
- Every scene of the book is covered by a decision: kept, compressed, combined, moved or cut. A scene cannot be both cut and kept.
- Leave something out only when the film is better or clearer without it. Say what it did in the book, whether that lives on, what is at risk, and whether something smaller would do better.
- State costs as candidly as gains. A major change needs at least two real alternatives.
- What is marked MUST PRESERVE, and what the user set, decided or locked, is fixed. The approved mandate is binding.
- Do not write scenes of the film. The next expert does that from what you decide here.`;
const OUTLINE = () => `${EDITOR}\n\nYou are the second of six experts who make a film from this book, one after the other. Strip the story to what the film needs, and record what becomes of every part of the book.\n\n${OUTLINE_RULES}\n\nThe points of the outline:\n${OUTLINE_POINTS.map((x) => `- ${x.key}: ${x.ask}`).join('\n')}`;
learn('outline', () => [OUTLINE(), outlineSchema]);

export async function buildOutline(ctx: Ctx): Promise<void> {
  const { project: p, progress } = ctx;
  if (!p.handoffs.mandate || !isSettled(p, ADAPTERS.mandate)) throw new UserError('The creative mandate is not approved yet.', 'Let the agents finish it, or accept it as it stands, under Adaptation Plan.');
  const old = p.handoffs.outline;
  const techniques: Technique[] = await weighTechniques(ctx, old?.techniques ?? p.plan?.techniques ?? []);
  const points = old?.points.filter(settledPoint) ?? [];
  const decisions = old?.decisions.filter(settledPoint) ?? [];
  const items = [...(p.plan?.scenes ?? []), ...(p.plan?.omissions ?? [])];
  const settled = items.filter(settledItem);
  const covered = new Set(settled.flatMap((s) => s.bookScenes));
  progress.step('Writing the story outline', p.book!.title, 0, 1);
  const a = await ask<{ points: PointAnswer[]; decisions: DecisionAnswer[] }>(ctx, {
    stage: 'handoff', step: 'outline', agent: 'story', label: 'Story outline and decision register', system: OUTLINE(), schema: outlineSchema, maxTokens: 48_000,
    parts: [
      ...material(ctx),
      { text: [
        `${roleText('story')}${methods(p, 'story')}`, mandateText(p), castText(p), techniquesText(techniques), block('scenes_of_the_book', serialScenes(p)),
        items.length ? `${block('plan_made_earlier', items.map((x) => `${itemText(x)}${settledItem(x) ? ` [${settledItem(x)}]` : ''}`).join('\n'))}\nThis plan was made before there was an outline. Keep what is good in it, and change what does not hold.${settled.length ? ` What the user settled stays as it is, so ${[...covered].join(', ') || 'none of it'} needs no decision unless you want to explain it.` : ''}` : '',
        points.length || decisions.length ? `${block('settled_by_the_user', [...points.map(pointText), ...decisions.map(decisionText)].join('\n'))}\nThese stay exactly as they are and are put in by the app. Leave the decisions among them out of your answer, and repeat the points.` : '',
        'Write the outline and the register now.',
      ].filter(Boolean).join('\n\n') },
    ],
    check: (v) => [
      ...each(OUTLINE_POINTS.map((x) => x.key), v.points.map((x) => x.key)), ...v.points.flatMap((x) => pointFaults(p, x)), ...v.decisions.flatMap((x) => decisionFaults(p, x)),
      ...coverageFaults(p, [...v.decisions.map((d) => ({ ...d, bookScenes: d.book_scenes })), ...decisions]),
      ...uncarried(p, [...v.points, ...v.decisions, ...decisions]).map((e) => `${e.id} ("${e.title}") is marked MUST PRESERVE. Name it in the entries of the point or the decision that carries it.`),
    ],
  });
  const at = (k: string) => OUTLINE_POINTS.findIndex((x) => x.key === k);
  // A decision about the same material keeps its number, so that what refers to it still finds it.
  const free = (old?.decisions ?? []).filter((d) => !decisions.includes(d));
  const same = (x: DecisionAnswer) => { const i = free.findIndex((d) => d.kind === x.kind && [...d.bookScenes].sort().join() === [...x.book_scenes].sort().join() && d.people.join() === x.people.join()); return i < 0 ? undefined : free.splice(i, 1)[0]; };
  p.handoffs.outline = {
    techniques, builtAt: now(),
    points: a.points.map((x) => points.find((f) => f.key === x.key) ?? toPoint(p, 'SO', x, 'story', old ? 'Written again.' : 'Written.', old?.points.find((y) => y.key === x.key))).sort((x, y) => at(x.key) - at(y.key)),
    decisions: [...decisions, ...a.decisions.map((x) => { const had = same(x); return toDecision(p, x, had?.id ?? p.nextId('AD'), 'story', had ? 'Weighed again.' : 'Proposed.', had); })].sort((x, y) => x.id.localeCompare(y.id)),
  };
  delete p.handoffs.settled.outline;
  finish(ctx, 'outline');
  await p.save('handoffs', 'checkpoints', 'requests');
}
/** What became of each cut since the outline was approved. The plan has the last word on what is left out, and this says so. */
export function laterChanges(p: Project): string[] {
  const o = p.handoffs.outline;
  if (!o || !p.plan) return [];
  const out = new Set(p.plan.omissions.flatMap((s) => s.bookScenes));
  const use = (b: string) => p.plan!.scenes.filter((s) => s.bookScenes.includes(b)).map((s) => s.id);
  const cut = new Set(o.decisions.filter((d) => d.kind === 'cut').flatMap((d) => d.bookScenes));
  return [
    ...o.decisions.filter((d) => d.kind === 'cut').flatMap((d) => d.bookScenes.filter((b) => use(b).length).map((b) => `${d.id} cut ${b}. The approved plan uses it in ${use(b).join(', ')}.`)),
    ...o.decisions.filter((d) => d.kind !== 'cut').flatMap((d) => d.bookScenes.filter((b) => out.has(b) && !use(b).length && !cut.has(b)).map((b) => `${d.id} kept ${b}. The approved plan leaves it out.`)),
  ];
}

// ---------- 3. The timeline of scenes that have none ----------

const timelineSchema = obj({ timeline: list(obj({ scene: str(), ...beatFields })) });
const TIMELINE = () => `${EDITOR}\n\nYou are the third of six experts who make a film from this book, one after the other. The scenes below exist already. Say for each where it stands in the time and the shape of the film. Do not change what happens in them. If only part of a book is supplied, a crisis, a climax or a resolution may be missing. Do not claim one that is not there.`;
learn('timeline', () => [TIMELINE(), timelineSchema]);
export async function timeScenes(ctx: Ctx, guard: () => void = () => ctx.progress.check()): Promise<void> {
  const { project: p, progress } = ctx;
  const todo = untimed(p);
  if (!todo.length) return;
  guard();
  progress.step('Placing the scenes in time', `${todo.length} ${todo.length === 1 ? 'scene' : 'scenes'}`, 0, 1);
  const a = await ask<{ timeline: ({ scene: string } & Beat)[] }>(ctx, {
    stage: 'handoff', step: 'timeline', agent: 'structure', label: 'Timeline of the scenes', system: TIMELINE(), schema: timelineSchema, maxTokens: 24_000,
    parts: [{ text: `${mandateText(p)}\n${outlineText(p)}\n${block('scenes_of_the_book', serialScenes(p))}\n${block('scenes_of_the_film', p.plan!.scenes.map(beatText).join('\n'))}` }, { text: `${roleText('structure')}${methods(p, 'structure')}\n\nGive one entry for each of these: ${todo.map((s) => s.id).join(', ')}.` }],
    check: (v) => [...each(todo.map((s) => s.id), v.timeline.map((x) => x.scene)), ...v.timeline.filter((x) => !todo.some((s) => s.id === x.scene)).map((x) => `${x.scene} was not asked for.`)],
  });
  for (const { scene, ...b } of a.timeline) p.plan!.scenes.find((s) => s.id === scene)!.beat = b;
  finish(ctx, 'timeline');
  await p.save('plan', 'checkpoints', 'requests');
}

// ---------- 4. The visual treatment ----------

const treatmentSchema = obj({ treatment: list(obj({ scene: str(), inner_to_outer: str('In one sentence, how what is internal becomes visible or audible. Empty if nothing is'), looks: str('What it asks of appearance, wardrobe or carried objects. Empty if nothing in particular'), ...visualFields })) });
export const TREATMENT_RULES = `- Turn thought and narration into behavior, choice, image, sound and silence an audience can follow with the dialogue taken away.
- Keep to the approved beats: do not add, drop, move or change an event. Small actions that carry an inner state are yours to invent, and are listed under inventions.
- Do not write dialogue. Say what speech has to achieve, and leave the lines to the dialogue expert.
- Every prop and every sound has a purpose. Keep what is meant to stay unsaid or unclear, and do not explain it.
- Follow the mandate's rules for the lens, voice-over and flashbacks.`;
const TREATMENT = () => `${EDITOR}\n\nYou are the fourth of six experts who make a film from this book, one after the other. Write the visual treatment of the scenes below.\n\n${TREATMENT_RULES}`;
learn('treatment', () => [TREATMENT(), treatmentSchema]);

export async function buildTreatment(ctx: Ctx, again: string[] = [], guard: () => void = () => ctx.progress.check()): Promise<void> {
  const { project: p, progress } = ctx;
  const plan = p.plan;
  if (!plan) throw new UserError('There is no beat sheet yet.');
  const old = new Set([...staleVisuals(p).map((s) => s.id), ...again]);
  const groups = uniq(plan.scenes.map((s) => s.sequence)).map((q) => plan.scenes.filter((s) => s.sequence === q && old.has(s.id))).filter((g) => g.length).flatMap((g) => Array.from({ length: Math.ceil(g.length / 8) }, (_, i) => g.slice(i * 8, i * 8 + 8)));
  const shared = `${mandateText(p)}\n${castText(p)}\n${techniquesText(plan.techniques)}\n${decisionsText(p)}`;
  for (const [i, g] of groups.entries()) {
    guard();
    progress.step('Writing the visual treatment', g.length > 1 ? `${g[0].id} to ${g.at(-1)!.id}` : g[0].id, i, groups.length);
    const step = `treatment:${g[0].id}`;
    const pids = uniq(g.flatMap((s) => [...s.bookScenes.flatMap((b) => { const x = p.records.scenes.find((y) => y.id === b); return x ? p.range(x.from, x.to).map((y) => y.id) : []; }), ...s.refs.map((r) => r.pid)]));
    const a = await ask<{ treatment: ({ scene: string; inner_to_outer: string; looks: string } & VisualAnswer)[] }>(ctx, {
      stage: 'handoff', step, agent: 'cinema', label: `Visual treatment: ${g.map((s) => s.id).join(', ')}`, system: TREATMENT(), schema: treatmentSchema, maxTokens: 32_000,
      parts: [
        { text: bookPart(ctx, pids), cache: true }, { text: `${shared}\n${block('beat_sheet', plan.scenes.map(beatText).join('\n'))}`, cache: true },
        { text: `${roleText('cinema')}${methods(p, 'cinema')}\n\n${g.some((s) => s.visual) ? `${block('present_treatment', g.filter((s) => s.visual).map(treatmentText).join('\n'))}\nThese scenes have changed since, or the user asked for them again. Keep what still holds.\n\n` : ''}Give one entry for each of these: ${g.map((s) => s.id).join(', ')}.` },
      ],
      check: (v) => [...each(g.map((s) => s.id), v.treatment.map((x) => x.scene)), ...v.treatment.filter((x) => !g.some((s) => s.id === x.scene)).map((x) => `${x.scene} was not asked for.`), ...v.treatment.flatMap((x) => visualFaults(p, x, x.scene))],
    });
    for (const { scene, inner_to_outer, looks, ...v } of a.treatment) setVisual(p, plan.scenes.find((s) => s.id === scene)!, v, inner_to_outer, looks);
    finish(ctx, step);
    await p.save('plan', 'checkpoints', 'requests');
  }
}
/** A scene that was written already keeps the wording it was written from, so that adding a treatment does not call for writing it again. */
export function setVisual(p: Project, s: PlanItem, v: VisualAnswer, inner: string, looks: string) {
  s.visual = toVisual(p, s, v);
  if (settledItem(s) || p.drafts.some((d) => d.sceneId === s.id)) return;
  s.innerToOuter = inner;
  s.design = looks;
}
