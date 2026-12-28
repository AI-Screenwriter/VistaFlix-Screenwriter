import type { AdaptationDecision, AgentKey, Alternative, AreaKey, Beat, Brief, BriefField, Plan, OverridePurpose, PlanItem, Settled, Treatment, VoteRecord } from '../../shared/types';
import { BRIEF_FIELDS } from '../../shared/labels';
import { ADAPTERS } from '../agents/artifacts';
import { isSettled, mend, presentOf, type MendTask } from '../agents/council';
import { roleText } from '../agents/roles';
import { AnswerRejected, ask, type Ctx } from '../ai/ask';
import { block, EDITOR, learn } from '../ai/prompts';
import { bool, list, num, obj, oneOf, refs, str } from '../ai/schema';
import { finish } from '../checkpoints';
import { scopeNote, type Project } from '../project';
import { now, sha, stable, uniq, UserError, words } from '../util';
import { decisionsText, studiesText } from '../agents/state';
import { researchText } from '../skills/research';
import { methods, usedSkills } from '../skills/library';
import { bibleText } from './bible';
import { castText } from './design';
import { beatFields, visualFields, type VisualAnswer } from './fields';
import { beatLine, buildTreatment, mandateText, outlineText, staleVisuals, timeScenes, toVisual, untimed, visualLine } from './handoffs';
import { unreadParagraphs } from './read';
import { mergerFaults, staleTechniques, techniquesText, weighTechniques } from './techniques';

// ---------- Brief ----------

const briefSchema = obj({
  runtime_min: num(), runtime_max: num(), runtime: num('Recommended minutes'),
  runtime_reason: str('Why this length suits this material, including whether it is really feature length'),
  audience: str(), genre: str(), tone: str(), fidelity: oneOf(['close', 'balanced', 'free']), fidelity_reason: str(),
  boundaries: str('Violence, language, sexuality and other content, and how the film should handle them'),
  scope: str('Locations, period, cast size and effects the story really needs'),
  essentials: str('Characters, scenes and elements the film cannot do without'),
  look: str('What the film\'s look has to respect: palette, period detail, realism, anything about how people are presented'),
  risks: str('The hardest problems in adapting this book, stated plainly'),
});
interface BriefAnswer { runtime_min: number; runtime_max: number; runtime: number; runtime_reason: string; audience: string; genre: string; tone: string; fidelity: Brief['fidelity']; fidelity_reason: string; boundaries: string; scope: string; essentials: string; look: string; risks: string }

const bookFacts = (p: Project) => {
  const n = p.storyParagraphs().reduce((s, x) => s + words(x.p.text), 0);
  return `The book is "${p.book!.title}"${p.book!.author ? ` by ${p.book!.author}` : ''}, ${n.toLocaleString('en-US')} words, ${p.records.scenes.length} scenes and connecting passages. ${scopeNote(p) ? `${scopeNote(p)} This is not a full feature unless the user says so. Plan the length that this part carries by itself.` : 'It is supplied whole.'}`;
};
/** Minutes that a part of a book can carry at most, at a very slow telling. A sample is never stretched into a feature. */
const carries = (p: Project) => Math.max(5, Math.ceil(p.storyParagraphs().reduce((s, x) => s + words(x.p.text), 0) / 100));

const BRIEF = () => `${EDITOR}\n\nRecommend an adaptation brief. For a full feature made from a whole book, start from a target of 90 to 120 minutes, and leave that range only for a reason in the material that you name. A sample, a chapter, a short film or an episode follows its own scope: judge its runtime from the dramatic material, not from a standard length, and never pad it or invent events to fill time. A short story may not sustain a feature; if so, say what length it does sustain and what stretching it would cost. A long novel may need more than two hours or real cuts; say which.

Fields under set_by_the_user are fixed. Repeat them as they are, and recommend the rest so that it works with them.`;
learn('brief', () => [BRIEF(), briefSchema]);

export async function recommendBrief(ctx: Ctx): Promise<void> {
  const { project, progress } = ctx;
  if (!project.bible) throw new UserError('Build the story bible first.');
  const old = project.brief;
  const fixed = old ? lockedFields(old) : [];
  progress.step('Recommending an adaptation brief', project.book!.title, 0, 1);
  const a = await ask<BriefAnswer>(ctx, {
    stage: 'brief', agent: 'story', label: 'Adaptation brief', schema: briefSchema, maxTokens: 12_000,
    system: BRIEF(),
    parts: [{ text: `${bookFacts(project)}\n${block('bible', bibleText(project.bible))}${studiesText(project, true)}\n${decisionsText(project)}` }, { text: `${roleText('story')}${methods(project, 'story')}\n\n${block('set_by_the_user', fixed.map((k) => `${BRIEF_FIELDS.find((x) => x.key === k)!.label}: ${old![k] ?? ''}`).join('\n'))}` }],
    check: (v) => (v.runtime < v.runtime_min || v.runtime > v.runtime_max || v.runtime_min < 1 ? ['The recommended runtime must lie within its own range.'] : scopeNote(project) && !fixed.includes('runtime') && v.runtime > carries(project) ? [`Only part of the book is supplied, and it carries at most about ${carries(project)} minutes. Do not stretch it to ${v.runtime}.`] : []),
  });
  const recommendation = { runtimeMin: a.runtime_min, runtimeMax: a.runtime_max, runtime: a.runtime, runtimeReason: a.runtime_reason, fidelityReason: a.fidelity_reason, risks: a.risks };
  const next: Brief = { runtime: Math.round(a.runtime), audience: a.audience, genre: a.genre, tone: a.tone, fidelity: a.fidelity, boundaries: a.boundaries, scope: a.scope, essentials: a.essentials, look: a.look, recommendation, ...(fixed.length ? { locked: fixed } : {}), ...(old?.confirmedAt ? { confirmedAt: old.confirmedAt } : {}) };
  // What the user set stays exactly as they set it.
  for (const k of fixed) Object.assign(next, { [k]: old![k] });
  project.brief = next;
  finish(ctx, 'brief');
  await project.save('brief', 'checkpoints', 'requests');
  progress.step('Recommending an adaptation brief', 'Finished', 1, 1);
}

/** Fields the user has set and the agents may not change. */
export const lockedFields = (b: Brief): BriefField[] => b.locked ?? [];
/** Whether there is still something to recommend before planning can begin. */
export const needsBrief = (p: Project) => !p.brief || (!p.brief.recommendation && BRIEF_FIELDS.some((f) => f.key !== 'look' && !String(p.brief![f.key] ?? '').trim())) || !(p.brief.runtime > 0);

export function briefText(b: Brief): string {
  const mine = new Set(lockedFields(b));
  const line = (k: BriefField, label: string, v: string | number) => `${label}${mine.has(k) ? ' (set by the user, not to be changed)' : ''}: ${v}`;
  return [
    line('runtime', 'Target runtime', `${b.runtime} minutes`), line('audience', 'Audience', b.audience), line('genre', 'Genre', b.genre), line('tone', 'Tone', b.tone),
    line('fidelity', 'Fidelity', { close: 'close to the book', balanced: 'balanced', free: 'free' }[b.fidelity]), line('boundaries', 'Content boundaries', b.boundaries), line('scope', 'Production scope', b.scope),
    line('essentials', 'Essential elements', b.essentials), ...(b.look?.trim() ? [line('look', 'Look of the film', b.look)] : []),
  ].join('\n');
}

// ---------- Plan ----------

const structureSchema = obj({
  structure_note: str('The overall shape of the film and why it suits this book, including how the telling order is handled'),
  sequences: list(obj({ title: str(), purpose: str(), turning_point: str(), minutes: num(), book_scenes: list(str()) })),
});
interface StructureAnswer { structure_note: string; sequences: { title: string; purpose: string; turning_point: string; minutes: number; book_scenes: string[] }[] }

const itemFields = {
  book_scenes: list(str(), 'Ids such as B004. Empty only for new material'), refs,
  explanation: str('Why this treatment, in two or three sentences'), gained: str('What the film gains by it'), cost: str('What is lost emotionally or narratively. Say "Nothing significant" only if true'),
  consequences: obj({ continuity: str(), pacing: str(), character: str(), payoffs: str() }),
  major: bool('True if it changes a character, event, order, theme or ending that a reader of the book would notice'),
  alternatives: list(obj({ title: str(), approach: str(), gain: str(), loss: str() })),
};
const coreFields = {
  heading: str('INT. or EXT., place, time of day'), treatment: oneOf(['retained', 'condensed', 'combined', 'reordered', 'new']),
  what_happens: str('What we see and hear, in order'), dramatic_purpose: str(), emotional_purpose: str(), experience: str('What the audience sees, understands and feels by the end of it'),
  characters: list(str()), serves: list(str(), 'Bible entry ids this scene carries, such as E012'), minutes: num(), ...itemFields,
};
/** A scene as the structure expert hands it on: what happens and when, before anyone has thought out how it looks. */
export const beatSceneFields = { ...coreFields, beat: obj(beatFields) };
export const sceneFields = {
  ...coreFields,
  inner_to_outer: str('How thought, narration or literary technique becomes something visible or audible. Empty if there is none'),
  design: str('What it asks of appearance, wardrobe, make-up or carried objects. Empty if nothing in particular'),
  beat: obj(beatFields), visual: obj(visualFields),
};
export const omissionFields = {
  title: str(), what_is_left_out: str(), function: str('What it does in the book, narratively and emotionally'), survives: str('Whether that survives elsewhere in the film, and where. Say plainly if it does not'),
  risks: str('What could go wrong for motives, relationships, themes and payoffs'), substitute: str('The smaller cinematic substitute you considered, and why it is or is not better'),
  serves: list(str(), 'Bible entry ids weakened by leaving this out'), ...itemFields,
};
const omissionSchema = obj(omissionFields);
const sceneSchema = obj(sceneFields);
const sequenceSchema = obj({ beats: list(obj(beatSceneFields)) });

interface ItemAnswer { book_scenes: string[]; refs: { pid: string; quote: string }[]; explanation: string; gained: string; cost: string; consequences: PlanItem['consequences']; major: boolean; alternatives: Alternative[]; serves: string[] }
export interface SceneAnswer extends ItemAnswer { heading: string; treatment: Treatment; what_happens: string; dramatic_purpose: string; emotional_purpose: string; experience: string; characters: string[]; minutes: number; inner_to_outer?: string; design?: string; beat?: Beat; visual?: VisualAnswer }
export interface OmissionAnswer extends ItemAnswer { title: string; what_is_left_out: string; function: string; survives: string; risks: string; substitute: string }

export const PLAN_RULES = `You are planning a film adaptation, scene by scene. The six specialists will challenge the plan before anything is written from it.

- Fidelity means keeping the book's emotional experience, motives, themes, tension and voice. It does not mean copying every scene.
- Translate interior material into behavior, image, sound, silence or subtext. Reach for voice-over only when the narrating voice is itself what the book is made of, and then say so.
- Protect setups that later payoffs need, and the distance between what a character knows and what the audience knows. Keep open what the book leaves open.
- For a major change, give at least two real alternatives. Each needs its own gain and its own loss; do not pad with weak options.
- State costs candidly, and what is gained as plainly as what is lost.
- Leave something out only when the film is better or clearer without it, never merely to save time or effort. Say what it did in the book, whether that survives elsewhere, what is at risk, and whether something smaller would do better. Do not say that it has no later significance unless the supplied text shows that.
- Bible entries marked MUST PRESERVE are the user's requirement and have to be carried by a scene. What the bible says has to survive needs a scene, or an omission that says honestly what is lost.
- What the user has set in the brief, decided or locked is fixed.`;

export const serialScenes = (p: Project, ids?: Set<string>) => p.records.scenes.filter((s) => !ids || ids.has(s.id)).map((s) => `${s.id} ${s.from}-${s.to} [${s.kind}, ${s.mode}; ${s.storyTime}; ${s.place}] ${s.title}. ${s.whatHappens} Function: ${s.dramaticFunction} Emotion: ${s.emotionalMovement} On screen: ${s.screenNote}`).join('\n');

export function itemProblems(p: Project, x: ItemAnswer, name: string): string[] {
  const bad: string[] = [];
  for (const b of x.book_scenes) if (!p.records.scenes.some((s) => s.id === b)) bad.push(`${name}: there is no book scene ${b}.`);
  for (const e of x.serves) if (!p.bible!.entries.some((y) => y.id === e)) bad.push(`${name}: there is no bible entry ${e}.`);
  if (!x.book_scenes.length && !('heading' in x)) bad.push(`${name} names no book scene.`);
  if (x.major && x.alternatives.length < 2) bad.push(`${name} is a major change and needs at least two alternatives.`);
  for (const r of x.refs) if (!p.checkRef(r).verified) bad.push(`${name}: the words "${r.quote.slice(0, 80)}" are not in ${r.pid}.`);
  return bad;
}

const toItem = (p: Project, x: ItemAnswer) => ({
  bookScenes: uniq(x.book_scenes), refs: x.refs.map((r) => p.checkRef(r)), explanation: x.explanation, cost: x.cost, consequences: x.consequences, serves: uniq(x.serves), major: x.major, alternatives: x.alternatives, gained: x.gained,
});
const withLead = (x: PlanItem): PlanItem => ({ ...x, lead: x.treatment === 'omitted' ? 'story' : 'structure' });
export const sceneItem = (p: Project, x: SceneAnswer, sequence: string, id: string): PlanItem => {
  const s = withLead({
  id, sequence, treatment: x.treatment, heading: x.heading.toUpperCase(), whatHappens: x.what_happens, dramaticPurpose: x.dramatic_purpose, emotionalPurpose: x.emotional_purpose,
  innerToOuter: x.inner_to_outer ?? '', characters: x.characters, minutes: x.minutes, experience: x.experience, design: x.design ?? '', decision: 'pending', note: '', ...toItem(p, x),
  });
  return { ...s, ...(x.beat ? { beat: x.beat } : {}), ...(x.visual ? { visual: toVisual(p, s, x.visual) } : {}) };
};
export const omissionItem = (p: Project, x: OmissionAnswer, sequence: string, id: string): PlanItem => withLead({
  id, sequence, treatment: 'omitted', heading: x.title, whatHappens: x.what_is_left_out, dramaticPurpose: '', emotionalPurpose: '', innerToOuter: '', characters: [], minutes: 0, decision: 'pending', note: '', omission: { function: x.function, survives: x.survives, risks: x.risks, substitute: x.substitute }, ...toItem(p, x),
});

const BEATS = `You are the third of six experts who make a film from this book, one after the other. Turn the approved outline into a beat sheet with a timeline. The outline decides what is kept and what is cut, and you do not reopen it.`;
const STRUCTURE = () => `${EDITOR}\n\n${BEATS}\n\n${PLAN_RULES}\n\nFirst decide the shape of the film as an ordered list of sequences. Place every book scene that the outline keeps in the sequence that will use it, and none that it cuts. The minutes should add up to about the target runtime. If only part of a book is supplied, shape that part and do not claim a climax or an ending it does not have.`;
const SCENES = () => `${EDITOR}\n\n${BEATS}\n\n${PLAN_RULES}\n\nPlan the scenes of one sequence as beats: what happens, in what order, on which day, because of what, and who knows what afterwards. How it looks and sounds in detail is worked out next by another expert, and the lines are written after that. Every book scene assigned to the sequence is used by a scene. Scenes should run at the length the material earns.`;
learn('plan', () => [STRUCTURE(), structureSchema, SCENES(), sequenceSchema]);

/** What the register cuts, as the plan records it. Nothing is decided here a second time. */
const cutItem = (p: Project, d: AdaptationDecision): PlanItem => omissionItem(p, {
  title: d.title, what_is_left_out: d.what, function: d.function, survives: d.preservedBy, risks: d.effects, substitute: d.substitute, serves: d.entries, book_scenes: d.bookScenes, refs: d.refs, explanation: d.why, gained: d.gained, cost: d.lost,
  consequences: { continuity: '', pacing: '', character: '', payoffs: '' }, major: d.major, alternatives: d.alternatives,
}, '', '');

/** The beat sheet and the timeline, from the approved outline. It is the plan of the film from here on. */
export async function buildPlan(ctx: Ctx): Promise<void> {
  const { project, progress } = ctx;
  if (!project.bible || !isSettled(project, ADAPTERS.bible)) throw new UserError('The story bible is not approved yet.', 'Let the agents finish it, or accept it as it stands, under Story Bible.');
  if (!project.brief || needsBrief(project)) throw new UserError('There is no adaptation brief yet.', 'Have one recommended, or fill it in yourself.');
  if (unreadParagraphs(project).length) throw new UserError('Part of the book has not been read yet.', 'Finish reading the book first.');
  const outline = project.handoffs.outline;
  if (!outline || !isSettled(project, ADAPTERS.outline)) throw new UserError('The story outline is not approved yet.', 'Let the agents finish it, or accept it as it stands, under Adaptation Plan.');
  // What the user wrote, chose or locked is planned around. It is put back unchanged and never planned again.
  const fixed = project.plan ? [...project.plan.scenes, ...project.plan.omissions].filter(settledItem) : [];
  const taken = new Set(fixed.flatMap((x) => x.bookScenes));
  const placed = new Set<string>();
  const settledText = fixed.length ? `\n${block('settled_by_the_user', fixed.map((x) => `${itemText(x)}`).join('\n'))}\nThese stay exactly as they are and are put in by the app. Do not plan them again.` : '';
  const techniques = outline.techniques;
  const shared = `${bookFacts(project)}\n${block('brief', briefText(project.brief))}\n${mandateText(project)}\n${outlineText(project)}\n${block('bible', bibleText(project.bible))}${studiesText(project, true)}\n${researchText(project)}\n${decisionsText(project)}\n${castText(project)}\n${techniquesText(techniques)}${settledText}`;
  const ids = project.records.scenes.map((s) => s.id);
  const cut = new Set([...outline.decisions.filter((d) => d.kind === 'cut').flatMap((d) => d.bookScenes), ...fixed.filter((x) => x.treatment === 'omitted').flatMap((x) => x.bookScenes)]);
  const film = new Set(ids.filter((i) => !cut.has(i) || fixed.some((x) => x.treatment !== 'omitted' && x.bookScenes.includes(i))));

  progress.step('Writing the beat sheet', 'Overall structure', 0, null);
  const st = await ask<StructureAnswer>(ctx, {
    stage: 'plan', agent: 'structure', label: 'Overall structure', schema: structureSchema, maxTokens: 24_000,
    system: STRUCTURE(),
    parts: [{ text: shared, cache: true }, { text: `${roleText('structure')}${methods(project, 'structure')}\n\n${block('scenes_of_the_book', serialScenes(project))}` }],
    check: (v) => {
      const used = new Set(v.sequences.flatMap((s) => s.book_scenes));
      const bad = [...film].filter((i) => !used.has(i)).map((i) => `Book scene ${i} is not placed anywhere.`);
      for (const u of used) if (!ids.includes(u)) bad.push(`There is no book scene ${u}.`); else if (!film.has(u)) bad.push(`The approved outline cuts book scene ${u}, so no sequence uses it.`);
      if (!v.sequences.length) bad.push('There are no sequences.');
      const sum = v.sequences.reduce((n, s) => n + s.minutes, 0);
      if (Math.abs(sum - project.brief!.runtime) > project.brief!.runtime * 0.2) bad.push(`The sequences add up to ${Math.round(sum)} minutes, but the target is ${project.brief!.runtime}.`);
      return bad;
    },
  });
  const plan: Plan = { techniques, sequences: [], scenes: [], omissions: [], structureNote: st.structure_note, waivers: project.plan?.waivers ?? [], builtAt: now() };
  const shape = st.sequences.map((s, i) => `Q${i + 1} ${s.title} (${s.minutes} min): ${s.purpose} Turning point: ${s.turning_point} Uses: ${s.book_scenes.join(', ')}`).join('\n');
  const total = st.sequences.length;

  for (let i = 0; i < st.sequences.length; i++) {
    const s = st.sequences[i];
    progress.step('Writing the beat sheet', s.title, i, total);
    const seqId = `Q${i + 1}`;
    const want = new Set(s.book_scenes.filter((b) => !taken.has(b)));
    const mine = fixed.filter((x) => x.treatment !== 'omitted' && !placed.has(x.id) && (x.bookScenes.length ? x.bookScenes.some((b) => s.book_scenes.includes(b)) : i === Math.min(st.sequences.length, Math.max(1, Number(x.sequence.slice(1)) || 1)) - 1));
    const soFar = plan.scenes.map((x) => `${x.heading}: ${x.whatHappens}${beatLine(x.beat)}`).join('\n');
    const a = !want.size && mine.length ? { beats: [] } : await ask<{ beats: SceneAnswer[] }>(ctx, {
      stage: 'plan', agent: 'structure', label: s.title, schema: sequenceSchema, maxTokens: 48_000,
      system: SCENES(),
      parts: [
        { text: shared, cache: true },
        { text: `${roleText('structure')}${methods(project, 'structure')}\n\n${block('structure', `${st.structure_note}\n${shape}`)}\n${block('scenes_planned_so_far', soFar)}\n\nPlan sequence ${seqId}, "${s.title}", about ${s.minutes} minutes.\n${block('book_scenes_for_this_sequence', serialScenes(project, want))}` },
      ],
      check: (v) => {
        const used = new Set(v.beats.flatMap((x) => x.book_scenes));
        const bad = [...want].filter((b) => !used.has(b)).map((b) => `Book scene ${b} is not used by any scene.`);
        if (!v.beats.length && !mine.length) bad.push('The sequence has no scenes.');
        for (const x of v.beats) {
          bad.push(...itemProblems(project, x, `"${x.heading}"`));
          if (x.treatment !== 'new' && !x.book_scenes.length) bad.push(`"${x.heading}" comes from the book but names no book scene.`);
          for (const b of x.book_scenes) if (cut.has(b) && !film.has(b)) bad.push(`"${x.heading}" uses book scene ${b}, which the approved outline cuts.`);
        }
        return bad;
      },
    });
    plan.sequences.push({ id: seqId, title: s.title, purpose: s.purpose, turningPoint: s.turning_point, minutes: s.minutes });
    const made = a.beats.map((x) => sceneItem(project, x, seqId, ''));
    const first = (x: PlanItem) => Math.min(...x.bookScenes.map((b) => ids.indexOf(b)), ids.length);
    for (const x of mine) { const at = made.findIndex((y) => first(y) > first(x)); made.splice(at < 0 ? made.length : at, 0, { ...x, sequence: seqId }); placed.add(x.id); }
    plan.scenes.push(...made);
  }
  plan.omissions.push(...fixed.filter((x) => x.treatment === 'omitted'));
  plan.scenes.push(...fixed.filter((x) => x.treatment !== 'omitted' && !placed.has(x.id)).map((x) => ({ ...x, sequence: plan.sequences.at(-1)!.id })));
  for (const d of outline.decisions) if (d.kind === 'cut' && d.bookScenes.some((b) => !taken.has(b))) plan.omissions.push(cutItem(project, d));
  // Ids are given out once, when the whole plan exists.
  // One that covers the same material as before keeps its id, and with it the scene already written for it.
  const free = (project.plan ? [...project.plan.scenes, ...project.plan.omissions] : []).filter((x) => !fixed.includes(x) && x.bookScenes.length);
  const same = (x: PlanItem) => { const i = free.findIndex((y) => (y.treatment === 'omitted') === (x.treatment === 'omitted') && [...y.bookScenes].sort().join() === [...x.bookScenes].sort().join()); return i < 0 ? undefined : free.splice(i, 1)[0].id; };
  const skills = usedSkills(project, 'structure').map((k) => `${k.id} v${k.version}`).join(', ');
  for (const x of [...plan.scenes, ...plan.omissions]) if (!x.id) {
    x.id = same(x) ?? project.nextId(x.treatment === 'omitted' ? 'OM' : 'SC');
    x.history = [{ at: now(), by: x.treatment === 'omitted' ? 'story' : 'structure', note: x.treatment === 'omitted' ? 'Taken from the approved register of decisions.' : `Proposed.${skills ? ` Working methods used: ${skills}.` : ''}` }];
  }
  if (project.plan) await project.backup('before new plan');
  project.plan = plan;
  delete project.handoffs.settled.beats;
  delete project.handoffs.settled.treatment;
  finish(ctx, 'plan');
  await project.save('plan', 'handoffs', 'checkpoints', 'requests');
  progress.step('Writing the beat sheet', 'Finished', total, total);
}

/** Rewrites one item of the plan to the user's instruction or chosen alternative. */
export async function reworkItem(ctx: Ctx, id: string, instruction: string, chosen = false): Promise<void> {
  const { project, progress } = ctx;
  const plan = project.plan;
  const old = plan && [...plan.scenes, ...plan.omissions].find((x) => x.id === id);
  if (!plan || !old) throw new UserError('That scene is no longer in the plan.');
  progress.step('Reworking the plan', old.heading, 0, 1);
  const omission = old.treatment === 'omitted';
  const outline = plan.scenes.map((s) => `${s.id}${s.id === id ? ' (THIS ONE)' : ''} ${s.heading}: ${s.whatHappens}`).join('\n');
  const run = (check: (v: SceneAnswer | OmissionAnswer) => string[]) => ask<SceneAnswer | OmissionAnswer>(ctx, {
    stage: 'plan', step: `rework:${id}`, agent: old.lead ?? 'story', label: `Rework ${id}`, schema: omission ? omissionSchema : sceneSchema, check, maxTokens: 12_000,
    system: `${EDITOR}\n\n${PLAN_RULES}\n\nRework one item of the plan as the user asks. Follow the instruction even where you would have chosen otherwise, and state its real cost. Under consequences, name other scenes that will have to change.`,
    parts: [
      { text: `${bookFacts(project)}\n${block('brief', briefText(project.brief!))}\n${block('bible', bibleText(project.bible!))}\n${mandateText(project)}\n${decisionsText(project)}\n${castText(project)}\n${techniquesText(plan.techniques)}`, cache: true },
      { text: `${block('plan', outline)}\n${block('current_version', JSON.stringify(old))}\n${block('book_scenes', serialScenes(project, new Set(old.bookScenes)))}\n\nThe user's instruction: ${instruction}` },
    ],
  });
  let a: SceneAnswer | OmissionAnswer;
  try {
    a = await run((v) => itemProblems(project, v, 'This item'));
  } catch (e) {
    if (!(e instanceof AnswerRejected) || !e.answer) throw e;
    a = e.answer as SceneAnswer;
    progress.log('Some references in the reworked scene could not be verified. They are marked.', 'warn');
  }
  const next = omission ? omissionItem(project, a as OmissionAnswer, old.sequence, id) : sceneItem(project, a as SceneAnswer, old.sequence, id);
  next.note = instruction;
  next.history = [...(old.history ?? []), { at: now(), by: 'user', note: `${chosen ? 'You chose an alternative' : 'You asked for a change'}: ${instruction}` }];
  // Which way to go was the user's decision. The agents review what came of it, and do not go back on it.
  if (chosen) Object.assign(next, { decision: 'approved', decidedBy: 'user' });
  const arr = omission ? plan.omissions : plan.scenes;
  const at = arr.findIndex((x) => x.id === id);
  if (at < 0) throw new UserError('That scene was removed while it was being reworked.');
  arr[at] = next;
  await project.save('plan');
  progress.step('Reworking the plan', 'Finished', 1, 1);
}

// ---------- Approval ----------

/**
 * Only what a written scene depends on. Notes and decisions do not change the hash. The beat and the treatment do not either:
 * they are reviewed as part of the plan, and reach a written scene through the review of the screenplay.
 */
export const itemHash = (x: PlanItem) => {
  const { decision: _d, note: _n, decidedBy: _b, locked: _l, byUser: _u, viaOverride: _v, lead: _a, history: _h, beat: _t, visual: _s, ...core } = x;
  return sha(stable(core), 16);
};
export const planHash = (p: Plan) => sha(stable([p.scenes.map(itemHash), p.omissions.map(itemHash), ...(p.techniques?.length ? [p.techniques.map((t) => [t.id, t.decision, t.finding, t.mergers, t.inventions])] : [])]), 24);

/** Reasons the plan cannot be approved yet. Empty means it can. */
export function planBlockers(p: Project): string[] {
  const plan = p.plan;
  if (!plan) return ['There is no plan yet.'];
  const out: string[] = [];
  if (!plan.scenes.length) out.push('The plan has no scenes.');
  const all = [...plan.scenes, ...plan.omissions];
  const rejected = all.filter((x) => x.decision === 'rejected');
  if (rejected.length) out.push(`${rejected.length === 1 ? `${rejected[0].id} was` : `${rejected.length} items were`} turned down and still ${rejected.length === 1 ? 'needs' : 'need'} to be reworked or removed.`);
  const used = new Set(all.flatMap((x) => x.bookScenes));
  const lost = p.records.scenes.filter((s) => !used.has(s.id));
  if (lost.length) out.push(`${lost.length === 1 ? `Book scene ${lost[0].id} ("${lost[0].title}") is` : `${lost.length} book scenes (${lost.slice(0, 4).map((s) => s.id).join(', ')}${lost.length > 4 ? '…' : ''}) are`} not accounted for.`);
  for (const e of unpreserved(p)) out.push(`"${e.title}" is locked by you as something to preserve, but no scene carries it.`);
  return out;
}

export function unpreserved(p: Project) {
  const carried = new Set(p.plan?.scenes.flatMap((s) => s.serves));
  return (p.bible?.entries ?? []).filter((e) => e.mustPreserve && !carried.has(e.id) && !p.plan?.waivers.some((w) => w.entryId === e.id));
}

/** Fixes the plan as approved and marks written scenes that no longer match it. */
function seal(p: Project, by: Settled['by'], o: { revision?: string; votes?: VoteRecord; purpose?: OverridePurpose } = {}) {
  const { revision } = o;
  const plan = p.plan!;
  for (const x of [...plan.scenes, ...plan.omissions]) {
    if (x.decision === 'pending') { x.decision = 'approved'; x.decidedBy = by; if (by === 'user') x.viaOverride = true; }
    else if (by === 'agents' && x.viaOverride) { x.decidedBy = 'agents'; delete x.viaOverride; }
  }
  const before = p.approvedPlan;
  const hash = planHash(plan);
  if (plan.approved?.hash === hash && plan.approved.by === by && before && planHash(before) === hash) {
    if (revision) plan.approved.revision = revision;
    if (by === 'user' && o.purpose) plan.approved.purpose = o.purpose;
    p.approvedPlan = structuredClone(plan);
    return;
  }
  plan.approved = { at: now(), hash, version: (before?.approved?.version ?? 0) + 1, by, ...(by === 'agents' ? { revision, team: 6, votes: o.votes } : { purpose: o.purpose ?? 'final' }) };
  p.approvedPlan = structuredClone(plan);
  if (!before) return;
  const old = new Map(before.scenes.map((s) => [s.id, itemHash(s)]));
  const why = 'The approved plan for this scene changed after it was written.';
  for (const s of plan.scenes) {
    if (p.drafts.some((d) => d.sceneId === s.id) && old.get(s.id) !== itemHash(s) && !p.flags.some((f) => f.target === s.id && !f.cleared && f.reason === why)) p.flags.push({ id: p.nextId('X'), target: s.id, reason: why, at: now(), seen: now() });
  }
}
/** The user takes the plan as it stands, without the agents' agreement. It is recorded as theirs. */
export async function approvePlan(p: Project, purpose: OverridePurpose = 'final'): Promise<void> {
  const why = planBlockers(p);
  if (why.length) throw new UserError('The plan cannot be accepted yet.', why.join(' '));
  seal(p, 'user', { purpose });
  await p.save('plan', 'approvedPlan', 'flags');
}
export function approvedByTeam(p: Project, revision: string, votes: VoteRecord) {
  seal(p, 'agents', { revision, votes });
  for (const x of p.agents.proposals) if (x.status === 'contested') { x.status = 'agreed'; x.outcome = `Answered by the plan that the council approved, ${revision}.`; }
}

export const planIsApproved = (p: Project) => !!p.plan?.approved && !!p.approvedPlan && p.plan.approved.hash === planHash(p.plan) && planBlockers(p).length === 0;

// ---------- What the agents' council works with ----------

/** Set by the user. The agents may comment on it, and never change it. */
export const planLead = (x: PlanItem): AgentKey => x.lead ?? (x.treatment === 'omitted' ? 'story' : 'structure');
export const settledItem = (x: PlanItem) => (x.byUser ? 'written by the user' : x.locked ? 'locked by the user' : x.decision === 'approved' && x.decidedBy !== 'agents' && !x.viaOverride ? 'approved by the user' : undefined);
const cite = (x: PlanItem) => x.refs.map((r) => `${r.pid} "${r.quote}"`).join('; ');
export const itemText = (x: PlanItem) => (x.treatment === 'omitted'
  ? `${x.id} [left out${x.major ? '; major' : ''}] ${x.heading}: ${x.whatHappens} From ${x.bookScenes.join(', ')}. Why: ${x.explanation}${x.omission ? ` In the book it: ${x.omission.function} Survives: ${x.omission.survives} At risk: ${x.omission.risks} Smaller substitute: ${x.omission.substitute}` : ''} Gained: ${x.gained ?? ''} Lost: ${x.cost}`
  : `${x.id} [${x.treatment}${x.major ? '; major' : ''}; ${x.sequence}; ${x.minutes} min] ${x.heading}: ${x.whatHappens} From ${x.bookScenes.join(', ') || 'nothing in the book'}. With: ${x.characters.join(', ')}. Drama: ${x.dramaticPurpose} Feeling: ${x.emotionalPurpose}${x.experience ? ` Audience: ${x.experience}` : ''}${x.innerToOuter ? ` Made visible: ${x.innerToOuter}` : ''}${x.design ? ` Looks: ${x.design}` : ''} Why: ${x.explanation} Gained: ${x.gained ?? ''} Lost: ${x.cost}`)
  + `${x.serves.length ? ` Carries: ${x.serves.join(', ')}.` : ''} Consequences: ${Object.values(x.consequences).filter(Boolean).join(' ')}${x.alternatives.length ? ` Alternatives: ${x.alternatives.map((a) => `${a.title}: ${a.approach} (${a.gain} / ${a.loss})`).join('; ')}` : ''}${beatLine(x.beat)}${visualLine(x.visual)} (${cite(x)})`;
export const shapeText = (plan: Plan) => `SHAPE ${plan.structureNote} Sequences: ${plan.sequences.map((s) => `${s.id} ${s.title} (${s.minutes} min): ${s.purpose} Turns on: ${s.turningPoint}`).join(' ')} Order of the scenes: ${plan.scenes.map((s) => s.id).join(', ')}`;

/** What the app can see for itself is wrong with the plan as a whole. */
export function planFaults(p: Project): { item: string; text: string; area: AreaKey }[] {
  const plan = p.plan;
  if (!plan) return [];
  const all = [...plan.scenes, ...plan.omissions];
  const used = new Set(all.flatMap((x) => x.bookScenes));
  const carried = new Set(all.flatMap((x) => x.serves));
  const out: ReturnType<typeof planFaults> = [];
  for (const s of p.records.scenes) if (!used.has(s.id)) out.push({ item: '', area: 'completeness', text: `Book scene ${s.id} ("${s.title}") is neither used nor accounted for as left out.` });
  for (const e of unpreserved(p)) out.push({ item: '', area: 'fidelity', text: `The user requires ${e.id} ("${e.title}") to be preserved, and no scene carries it.` });
  for (const e of p.bible?.entries ?? []) {
    if (e.importance === 'essential' && !e.mustPreserve && e.kind !== 'not-established' && !carried.has(e.id) && !plan.waivers.some((w) => w.entryId === e.id)) out.push({ item: '', area: 'fidelity', text: `The bible calls ${e.id} ("${e.title}") essential. No scene carries it, and nothing left out says what becomes of it.` });
  }
  const sum = Math.round(plan.scenes.reduce((n, s) => n + s.minutes, 0));
  if (p.brief && plan.scenes.length && Math.abs(sum - p.brief.runtime) > Math.max(1, p.brief.runtime * 0.2)) out.push({ item: 'SHAPE', area: 'pacing', text: `The scenes add up to about ${sum} minutes, but the target is ${p.brief.runtime}.` });
  for (const x of all) if (x.decision === 'rejected') out.push({ item: x.id, area: 'fidelity', text: `The user turned down ${x.id}.${x.note ? ` ${x.note}` : ''} It has to be replaced by something else.` });
  return [...out, ...mergerFaults(p)];
}
const waiting = (p: Project) => { const ids = new Map([...(p.plan?.scenes ?? []), ...(p.plan?.omissions ?? [])].map((x) => [x.id, x])); return p.flags.filter((f) => !f.cleared && !f.seen && ids.has(f.target)).map((f) => ({ f, x: ids.get(f.target)! })); };
/** Scenes without a time or a treatment, where the project works with the ordered handoffs. */
const unfinished = (p: Project) => (p.handoffs.outline ? [...untimed(p), ...staleVisuals(p)].map((s) => s.id) : []);
export const stalePlan = (p: Project) => (p.plan ? [...staleTechniques(p), ...uniq([...waiting(p).map((w) => w.x.id), ...unfinished(p)])] : []);

/** Has only the items concerned brought into line with what changed underneath them. */
export async function refreshPlan(ctx: Ctx, guard: () => void): Promise<void> {
  await refreshItems(ctx, guard);
  if (!ctx.project.handoffs.outline) return;
  await timeScenes(ctx, guard);
  await buildTreatment(ctx, [], guard);
}
async function refreshItems(ctx: Ctx, guard: () => void): Promise<void> {
  const p = ctx.project;
  if (staleTechniques(p).length) {
    // The outline weighed them first. Where its answer still holds, it is not asked for twice.
    const fresh = p.handoffs.outline?.techniques.filter((t) => !staleTechniques(p, p.handoffs.outline!.techniques).includes(t.id)) ?? [];
    const old = staleTechniques(p);
    p.plan!.techniques = await weighTechniques(ctx, [...(p.plan!.techniques ?? []).filter((t) => !old.includes(t.id) || !fresh.some((f) => f.id === t.id)), ...fresh.filter((f) => old.includes(f.id))], guard);
    await p.save('plan', 'checkpoints', 'requests');
  }
  const all = waiting(p);
  if (!all.length) return;
  const before = new Map(all.map(({ x }) => [x.id, itemHash(x)]));
  const by = new Map<AgentKey, typeof all>();
  for (const w of all.filter(({ x }) => !settledItem(x))) { const k = planLead(w.x); by.set(k, [...(by.get(k) ?? []), w]); }
  const tasks: MendTask[] = [...by].map(([lead, ws]) => ({ lead, issues: [], items: uniq(ws.map((w) => w.x.id)), instruction: `Something underneath the plan has changed.\n${ws.map((w) => `${w.x.id}: ${w.f.reason}`).join('\n')}\nChange an item only as far as this requires. If it still holds, leave it out of your answer.` }));
  if (tasks.length) await mend(ctx, ADAPTERS.plan, tasks, presentOf(p, ADAPTERS.plan)?.id ?? '', guard);
  for (const { f, x } of all) {
    f.seen = now();
    const y = [...p.plan!.scenes, ...p.plan!.omissions].find((z) => z.id === x.id);
    // A written scene still has to be looked at. An item that was only planned has now been checked.
    if (!y || (!p.drafts.some((d) => d.sceneId === y.id) && !settledItem(y))) f.cleared = { at: now(), note: y && itemHash(y) === before.get(y.id) ? 'The agents checked it against the change. It still holds.' : 'The agents brought it into line with the change.' };
  }
  await p.save('flags', 'plan');
}
