import type { Alternative, Brief, Plan, PlanItem, Treatment } from '../../shared/types';
import { AnswerRejected, ask, type Ctx } from '../ai/ask';
import { block, EDITOR, learn } from '../ai/prompts';
import { bool, list, num, obj, oneOf, refs, str } from '../ai/schema';
import { finish } from '../checkpoints';
import type { Project } from '../project';
import { now, sha, stable, uniq, UserError, words } from '../util';
import { decisionsText, openQuestions, studiesText } from '../agents/state';
import { bibleText } from './bible';
import { unreadParagraphs } from './read';

// ---------- Brief ----------

const briefSchema = obj({
  runtime_min: num(), runtime_max: num(), runtime: num('Recommended minutes'),
  runtime_reason: str('Why this length suits this material, including whether it is really feature length'),
  audience: str(), genre: str(), tone: str(), fidelity: oneOf(['close', 'balanced', 'free']), fidelity_reason: str(),
  boundaries: str('Violence, language, sexuality and other content, and how the film should handle them'),
  scope: str('Locations, period, cast size and effects the story really needs'),
  essentials: str('Characters, scenes and elements the film cannot do without'),
  risks: str('The hardest problems in adapting this book, stated plainly'),
});
interface BriefAnswer { runtime_min: number; runtime_max: number; runtime: number; runtime_reason: string; audience: string; genre: string; tone: string; fidelity: Brief['fidelity']; fidelity_reason: string; boundaries: string; scope: string; essentials: string; risks: string }

const bookFacts = (p: Project) => {
  const n = p.storyParagraphs().reduce((s, x) => s + words(x.p.text), 0);
  return `The book is "${p.book!.title}"${p.book!.author ? ` by ${p.book!.author}` : ''}, ${n.toLocaleString('en-US')} words, ${p.records.scenes.length} scenes and connecting passages.`;
};

const BRIEF = () => `${EDITOR}\n\nRecommend an adaptation brief. Judge the runtime from the dramatic material, not from a standard length. A short story may not sustain a feature; if so, say what length it does sustain and what stretching it would cost. A long novel may need more than two hours or real cuts; say which. The user will make the final choices.`;
learn('brief', () => [BRIEF(), briefSchema]);

export async function recommendBrief(ctx: Ctx): Promise<void> {
  const { project, progress } = ctx;
  if (!project.bible) throw new UserError('Build the story bible first.');
  progress.step('Recommending an adaptation brief', project.book!.title, 0, 1);
  const a = await ask<BriefAnswer>(ctx, {
    stage: 'brief', label: 'Adaptation brief', schema: briefSchema, maxTokens: 12_000,
    system: BRIEF(),
    parts: [{ text: `${bookFacts(project)}\n${block('bible', bibleText(project.bible))}${studiesText(project, true)}` }],
    check: (v) => (v.runtime < v.runtime_min || v.runtime > v.runtime_max || v.runtime_min < 1 ? ['The recommended runtime must lie within its own range.'] : []),
  });
  const old = project.brief;
  const recommendation = { runtimeMin: a.runtime_min, runtimeMax: a.runtime_max, runtime: a.runtime, runtimeReason: a.runtime_reason, fidelityReason: a.fidelity_reason, risks: a.risks };
  project.brief = old?.confirmedAt ? { ...old, recommendation } : {
    runtime: Math.round(a.runtime), audience: a.audience, genre: a.genre, tone: a.tone, fidelity: a.fidelity, boundaries: a.boundaries, scope: a.scope, essentials: a.essentials, recommendation,
  };
  finish(ctx, 'brief');
  await project.save('brief', 'checkpoints', 'requests');
  progress.step('Recommending an adaptation brief', 'Finished', 1, 1);
}

export const briefText = (b: Brief) => `Target runtime: ${b.runtime} minutes\nAudience: ${b.audience}\nGenre: ${b.genre}\nTone: ${b.tone}\nFidelity: ${{ close: 'close to the book', balanced: 'balanced', free: 'free' }[b.fidelity]}\nContent boundaries: ${b.boundaries}\nProduction scope: ${b.scope}\nEssential elements: ${b.essentials}`;

// ---------- Plan ----------

const structureSchema = obj({
  structure_note: str('The overall shape of the film and why it suits this book, including how the telling order is handled'),
  sequences: list(obj({ title: str(), purpose: str(), turning_point: str(), minutes: num(), book_scenes: list(str()) })),
  left_out: list(str(), 'Ids of book scenes that belong to no sequence'),
});
interface StructureAnswer { structure_note: string; sequences: { title: string; purpose: string; turning_point: string; minutes: number; book_scenes: string[] }[]; left_out: string[] }

const itemFields = {
  book_scenes: list(str(), 'Ids such as B004. Empty only for new material'), refs,
  explanation: str('Why this treatment, in two or three sentences'), cost: str('What is lost emotionally or narratively. Say "Nothing significant" only if true'),
  consequences: obj({ continuity: str(), pacing: str(), character: str(), payoffs: str() }),
  major: bool('True if it changes a character, event, order, theme or ending that a reader of the book would notice'),
  alternatives: list(obj({ title: str(), approach: str(), gain: str(), loss: str() })),
};
const sceneSchema = obj({
  heading: str('INT. or EXT., place, time of day'), treatment: oneOf(['retained', 'condensed', 'combined', 'reordered', 'new']),
  what_happens: str('What we see and hear, in order'), dramatic_purpose: str(), emotional_purpose: str(),
  inner_to_outer: str('How thought, narration or literary technique becomes something visible or audible. Empty if there is none'),
  characters: list(str()), serves: list(str(), 'Bible entry ids this scene carries, such as E012'), minutes: num(), ...itemFields,
});
const omissionSchema = obj({ title: str(), what_is_left_out: str(), serves: list(str(), 'Bible entry ids weakened by leaving this out'), ...itemFields });
const sequenceSchema = obj({ scenes: list(sceneSchema), omissions: list(omissionSchema) });

interface ItemAnswer { book_scenes: string[]; refs: { pid: string; quote: string }[]; explanation: string; cost: string; consequences: PlanItem['consequences']; major: boolean; alternatives: Alternative[]; serves: string[] }
interface SceneAnswer extends ItemAnswer { heading: string; treatment: Treatment; what_happens: string; dramatic_purpose: string; emotional_purpose: string; inner_to_outer: string; characters: string[]; minutes: number }
interface OmissionAnswer extends ItemAnswer { title: string; what_is_left_out: string }
interface SequenceAnswer { scenes: SceneAnswer[]; omissions: OmissionAnswer[] }

const PLAN_RULES = `You are planning a film adaptation, scene by scene, for a user who will approve or change every consequential decision before anything is written.

- Fidelity means keeping the book's emotional experience, motives, themes, tension and voice. It does not mean copying every scene.
- Translate interior material into behavior, image, sound, silence or subtext. Reach for voice-over only when the narrating voice is itself what the book is made of, and then say so.
- Protect setups that later payoffs need, and the distance between what a character knows and what the audience knows.
- For a major change, give at least two real alternatives. Each needs its own gain and its own loss; do not pad with weak options.
- State costs candidly. The user is relying on you to say what a cut will hurt.
- Bible entries marked MUST PRESERVE have to be carried by a scene.`;

const serialScenes = (p: Project, ids?: Set<string>) => p.records.scenes.filter((s) => !ids || ids.has(s.id)).map((s) => `${s.id} ${s.from}-${s.to} [${s.kind}, ${s.mode}; ${s.storyTime}; ${s.place}] ${s.title}. ${s.whatHappens} Function: ${s.dramaticFunction} Emotion: ${s.emotionalMovement} On screen: ${s.screenNote}`).join('\n');

function itemProblems(p: Project, x: ItemAnswer, name: string): string[] {
  const bad: string[] = [];
  for (const b of x.book_scenes) if (!p.records.scenes.some((s) => s.id === b)) bad.push(`${name}: there is no book scene ${b}.`);
  for (const e of x.serves) if (!p.bible!.entries.some((y) => y.id === e)) bad.push(`${name}: there is no bible entry ${e}.`);
  if (x.major && x.alternatives.length < 2) bad.push(`${name} is a major change and needs at least two alternatives.`);
  for (const r of x.refs) if (!p.checkRef(r).verified) bad.push(`${name}: the words "${r.quote.slice(0, 80)}" are not in ${r.pid}.`);
  return bad;
}

const toItem = (p: Project, x: ItemAnswer) => ({
  bookScenes: uniq(x.book_scenes), refs: x.refs.map((r) => p.checkRef(r)), explanation: x.explanation, cost: x.cost, consequences: x.consequences, serves: uniq(x.serves), major: x.major, alternatives: x.alternatives,
});
const sceneItem = (p: Project, x: SceneAnswer, sequence: string, id: string): PlanItem => ({
  id, sequence, treatment: x.treatment, heading: x.heading.toUpperCase(), whatHappens: x.what_happens, dramaticPurpose: x.dramatic_purpose, emotionalPurpose: x.emotional_purpose,
  innerToOuter: x.inner_to_outer, characters: x.characters, minutes: x.minutes, decision: 'pending', note: '', ...toItem(p, x),
});
const omissionItem = (p: Project, x: OmissionAnswer, sequence: string, id: string): PlanItem => ({
  id, sequence, treatment: 'omitted', heading: x.title, whatHappens: x.what_is_left_out, dramaticPurpose: '', emotionalPurpose: '', innerToOuter: '', characters: [], minutes: 0, decision: 'pending', note: '', ...toItem(p, x),
});

const STRUCTURE = () => `${EDITOR}\n\n${PLAN_RULES}\n\nFirst decide the shape of the film as an ordered list of sequences. Place every book scene in the sequence that will use it, or under left_out. The minutes should add up to about the target runtime.`;
learn('plan', () => [STRUCTURE(), structureSchema]);

export async function buildPlan(ctx: Ctx): Promise<void> {
  const { project, progress } = ctx;
  if (!project.bible?.confirmedAt) throw new UserError('Review and confirm the story bible first.');
  if (!project.brief?.confirmedAt) throw new UserError('Confirm the adaptation brief first.');
  if (unreadParagraphs(project).length) throw new UserError('Part of the book has not been read yet.', 'Finish reading the book first.');
  const undecided = openQuestions(project, 'study').length;
  if (undecided) throw new UserError(`The agents disagree about ${undecided === 1 ? 'a choice' : `${undecided} choices`} that only you can settle.`, 'Open Editorial agents, then Decisions. The plan is made from what you choose.');
  const shared = `${bookFacts(project)}\n${block('brief', briefText(project.brief))}\n${block('bible', bibleText(project.bible))}${studiesText(project, true)}`;
  const ids = project.records.scenes.map((s) => s.id);

  progress.step('Planning the adaptation', 'Overall structure', 0, null);
  const st = await ask<StructureAnswer>(ctx, {
    stage: 'plan', label: 'Overall structure', schema: structureSchema, maxTokens: 24_000,
    system: STRUCTURE(),
    parts: [{ text: shared, cache: true }, { text: block('scenes_of_the_book', serialScenes(project)) }],
    check: (v) => {
      const used = new Set([...v.sequences.flatMap((s) => s.book_scenes), ...v.left_out]);
      const bad = ids.filter((i) => !used.has(i)).map((i) => `Book scene ${i} is not placed anywhere.`);
      for (const u of used) if (!ids.includes(u)) bad.push(`There is no book scene ${u}.`);
      if (!v.sequences.length) bad.push('There are no sequences.');
      const sum = v.sequences.reduce((n, s) => n + s.minutes, 0);
      if (Math.abs(sum - project.brief!.runtime) > project.brief!.runtime * 0.2) bad.push(`The sequences add up to ${Math.round(sum)} minutes, but the target is ${project.brief!.runtime}.`);
      return bad;
    },
  });
  const plan: Plan = { sequences: [], scenes: [], omissions: [], structureNote: st.structure_note, waivers: project.plan?.waivers ?? [], builtAt: now() };
  const outline = st.sequences.map((s, i) => `Q${i + 1} ${s.title} (${s.minutes} min): ${s.purpose} Turning point: ${s.turning_point} Uses: ${s.book_scenes.join(', ')}`).join('\n');
  const total = st.sequences.length + (st.left_out.length ? 1 : 0);

  for (let i = 0; i < st.sequences.length; i++) {
    const s = st.sequences[i];
    progress.step('Planning scenes', s.title, i, total);
    const seqId = `Q${i + 1}`;
    const want = new Set(s.book_scenes);
    const soFar = plan.scenes.map((x) => `${x.heading}: ${x.whatHappens}`).join('\n');
    const a = await ask<SequenceAnswer>(ctx, {
      stage: 'plan', label: s.title, schema: sequenceSchema, maxTokens: 48_000,
      system: `${EDITOR}\n\n${PLAN_RULES}\n\nPlan the scenes of one sequence. Every book scene assigned to it must be used by a scene or explained as an omission. Scenes should run at the length the material earns.`,
      parts: [
        { text: shared, cache: true },
        { text: `${block('structure', `${st.structure_note}\n${outline}`)}\n${block('scenes_planned_so_far', soFar)}\n\nPlan sequence ${seqId}, "${s.title}", about ${s.minutes} minutes.\n${block('book_scenes_for_this_sequence', serialScenes(project, want))}` },
      ],
      check: (v) => {
        const used = new Set([...v.scenes, ...v.omissions].flatMap((x) => x.book_scenes));
        const bad = [...want].filter((b) => !used.has(b)).map((b) => `Book scene ${b} is neither used nor explained as an omission.`);
        if (!v.scenes.length) bad.push('The sequence has no scenes.');
        for (const x of v.scenes) {
          bad.push(...itemProblems(project, x, `"${x.heading}"`));
          if (x.treatment !== 'new' && !x.book_scenes.length) bad.push(`"${x.heading}" comes from the book but names no book scene.`);
        }
        for (const x of v.omissions) bad.push(...itemProblems(project, x, `Omission "${x.title}"`));
        return bad;
      },
    });
    plan.sequences.push({ id: seqId, title: s.title, purpose: s.purpose, turningPoint: s.turning_point, minutes: s.minutes });
    for (const x of a.scenes) plan.scenes.push(sceneItem(project, x, seqId, ''));
    for (const x of a.omissions) plan.omissions.push(omissionItem(project, x, seqId, ''));
  }
  if (st.left_out.length) {
    progress.step('Planning scenes', 'What is left out', total - 1, total);
    const want = new Set(st.left_out);
    const a = await ask<{ omissions: OmissionAnswer[] }>(ctx, {
      stage: 'plan', label: 'What is left out', schema: obj({ omissions: list(omissionSchema) }), maxTokens: 24_000,
      system: `${EDITOR}\n\n${PLAN_RULES}\n\nExplain each part of the book that the film leaves out. Group scenes that are cut for the same reason.`,
      parts: [{ text: shared, cache: true }, { text: `${block('structure', `${st.structure_note}\n${outline}`)}\n${block('scenes_left_out', serialScenes(project, want))}` }],
      check: (v) => {
        const used = new Set(v.omissions.flatMap((x) => x.book_scenes));
        return [...[...want].filter((b) => !used.has(b)).map((b) => `Book scene ${b} is not explained.`), ...v.omissions.flatMap((x) => itemProblems(project, x, `"${x.title}"`))];
      },
    });
    for (const x of a.omissions) plan.omissions.push(omissionItem(project, x, '', ''));
  }
  // Ids are given out once, when the whole plan exists.
  for (const x of plan.scenes) x.id = project.nextId('SC');
  for (const x of plan.omissions) x.id = project.nextId('OM');
  if (project.plan) await project.backup('before new plan');
  project.plan = plan;
  finish(ctx, 'plan');
  await project.save('plan', 'checkpoints', 'requests');
  progress.step('Planning scenes', 'Finished', total, total);
}

/** Rewrites one item of the plan to the user's instruction or chosen alternative. */
export async function reworkItem(ctx: Ctx, id: string, instruction: string): Promise<void> {
  const { project, progress } = ctx;
  const plan = project.plan;
  const old = plan && [...plan.scenes, ...plan.omissions].find((x) => x.id === id);
  if (!plan || !old) throw new UserError('That scene is no longer in the plan.');
  progress.step('Reworking the plan', old.heading, 0, 1);
  const omission = old.treatment === 'omitted';
  const outline = plan.scenes.map((s) => `${s.id}${s.id === id ? ' (THIS ONE)' : ''} ${s.heading}: ${s.whatHappens}`).join('\n');
  const run = (check: (v: SceneAnswer | OmissionAnswer) => string[]) => ask<SceneAnswer | OmissionAnswer>(ctx, {
    stage: 'plan', step: `rework:${id}`, label: `Rework ${id}`, schema: omission ? omissionSchema : sceneSchema, check, maxTokens: 12_000,
    system: `${EDITOR}\n\n${PLAN_RULES}\n\nRework one item of the plan as the user asks. Follow the instruction even where you would have chosen otherwise, and state its real cost. Under consequences, name other scenes that will have to change.`,
    parts: [
      { text: `${bookFacts(project)}\n${block('brief', briefText(project.brief!))}\n${block('bible', bibleText(project.bible!))}\n${decisionsText(project)}`, cache: true },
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
  const arr = omission ? plan.omissions : plan.scenes;
  const at = arr.findIndex((x) => x.id === id);
  if (at < 0) throw new UserError('That scene was removed while it was being reworked.');
  arr[at] = next;
  await project.save('plan');
  progress.step('Reworking the plan', 'Finished', 1, 1);
}

// ---------- Approval ----------

/** Only what drafting depends on. Notes and decisions do not change the hash. */
export const itemHash = (x: PlanItem) => {
  const { decision: _d, note: _n, ...core } = x;
  return sha(stable(core), 16);
};
export const planHash = (p: Plan) => sha(stable([p.scenes.map(itemHash), p.omissions.map(itemHash)]), 24);

/** Reasons the plan cannot be approved yet. Empty means it can. */
export function planBlockers(p: Project): string[] {
  const plan = p.plan;
  if (!plan) return ['There is no plan yet.'];
  const out: string[] = [];
  if (!plan.scenes.length) out.push('The plan has no scenes.');
  if (!p.brief?.confirmedAt) out.push('The adaptation brief changed and is not confirmed.');
  if (!p.bible?.confirmedAt) out.push('The story bible changed and is not confirmed.');
  const all = [...plan.scenes, ...plan.omissions];
  const major = all.filter((x) => x.major && x.decision === 'pending');
  if (major.length) out.push(`${major.length === 1 ? '1 major change needs' : `${major.length} major changes need`} your decision.`);
  const rejected = all.filter((x) => x.decision === 'rejected');
  if (rejected.length) out.push(`${rejected.length === 1 ? `${rejected[0].id} was` : `${rejected.length} items were`} turned down and still ${rejected.length === 1 ? 'needs' : 'need'} to be reworked or removed.`);
  const used = new Set(all.flatMap((x) => x.bookScenes));
  const lost = p.records.scenes.filter((s) => !used.has(s.id));
  if (lost.length) out.push(`${lost.length === 1 ? `Book scene ${lost[0].id} ("${lost[0].title}") is` : `${lost.length} book scenes (${lost.slice(0, 4).map((s) => s.id).join(', ')}${lost.length > 4 ? '…' : ''}) are`} not accounted for.`);
  for (const e of unpreserved(p)) out.push(`"${e.title}" is marked must preserve, but no scene carries it.`);
  return out;
}

export function unpreserved(p: Project) {
  const carried = new Set(p.plan?.scenes.flatMap((s) => s.serves));
  return (p.bible?.entries ?? []).filter((e) => e.mustPreserve && !carried.has(e.id) && !p.plan?.waivers.some((w) => w.entryId === e.id));
}

export async function approvePlan(p: Project): Promise<void> {
  const why = planBlockers(p);
  if (why.length) throw new UserError('The plan cannot be approved yet.', why.join(' '));
  const plan = p.plan!;
  for (const x of [...plan.scenes, ...plan.omissions]) if (x.decision === 'pending') x.decision = 'approved';
  const before = p.approvedPlan;
  plan.approved = { at: now(), hash: planHash(plan), version: (before?.approved?.version ?? 0) + 1 };
  p.approvedPlan = structuredClone(plan);
  if (before) {
    const old = new Map(before.scenes.map((s) => [s.id, itemHash(s)]));
    for (const s of plan.scenes) {
      if (p.drafts.some((d) => d.sceneId === s.id) && old.get(s.id) !== itemHash(s)) p.flags.push({ id: p.nextId('X'), target: s.id, reason: 'The approved plan for this scene changed after it was written.', at: now() });
    }
  }
  await p.save('plan', 'approvedPlan', 'flags');
}

export const planIsApproved = (p: Project) => !!p.plan?.approved && !!p.approvedPlan && p.plan.approved.hash === planHash(p.plan) && planBlockers(p).length === 0;
