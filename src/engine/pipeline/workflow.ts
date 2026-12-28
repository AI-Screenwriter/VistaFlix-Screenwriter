import type { ArtifactKey, Job } from '../../shared/types';
import { ARTIFACT_LABEL, REVIEWS } from '../../shared/labels';
import { ADAPTERS } from '../agents/artifacts';
import { councilOf, runCouncil } from '../agents/council';
import { runPanel } from '../agents/consensus';
import { consensus } from '../agents/state';
import { studyBook } from '../agents/study';
import type { Ctx } from '../ai/ask';
import type { Project } from '../project';
import { currentVersion } from '../screenplay/script';
import { pin } from '../skills/library';
import { bibleScope, buildBible } from './bible';
import { crossCheck } from './crosscheck';
import { designCast, missingCast, staleProfiles } from './design';
import { draftScreenplay, needsDraft } from './draft';
import { buildGuide } from './guide';
import { buildMandate, buildOutline, buildTreatment, madeBefore, passed } from './handoffs';
import { documentsCheck } from './package';
import { buildPlan, needsBrief, recommendBrief } from './plan';
import { readBook } from './read';
import { reviewScreenplay } from './review';

export type Outcome = NonNullable<Job['outcome']>;
class Hold extends Error { constructor(readonly outcome: Outcome) { super(outcome.text); } }

/** Scenes the user wrote or changed by hand, whose approved plan has since become a different one. */
export const heldScenes = (p: Project) => (p.approvedPlan?.scenes ?? []).filter((s) => { const d = p.drafts.find((x) => x.sceneId === s.id); return d && currentVersion(d).by === 'user' && needsDraft(p, s); }).map((s) => s.id);
/** What is unusual about how the work was approved, so that nobody takes one kind of approval for the other. */
function mixed(p: Project): string {
  const mine = (Object.keys(ADAPTERS) as ArtifactKey[]).filter((k) => ADAPTERS[k].accepted?.(p)).map((k) => ARTIFACT_LABEL[k]);
  return mine.length ? ` You accepted ${mine.join(', ')} yourself.` : '';
}

/**
 * From the book to a reviewed screenplay and its Editor Guide. Every step first looks at what is already there,
 * so it can stop anywhere and carry on. A gate opens only when the council approves or the user takes something as
 * their final decision. When a limit is reached, or only the user can decide, it stops and says so.
 */
export async function prepare(ctx: Ctx): Promise<Outcome> {
  const { project: p, progress } = ctx;
  const last = () => new Hold(outcomeOf(p));
  const agree = async (k: ArtifactKey) => { if ((await runCouncil(ctx, ADAPTERS[k])) !== 'approved') throw last(); };
  const stop = (at: NonNullable<typeof p.meta.stopAfter>, what: string) => { if (p.meta.stopAfter === at) throw new Hold({ state: 'stopped', text: `The ${what} is approved. The work stops here, as you asked.`, next: 'Look it over, change what you like, then continue. You can remove this stop on the project page.' }); };
  try {
    await readBook(ctx);
    await crossCheck(ctx);
    // Methods and looked-up facts are fixed once a plan is approved, so later work does not shift under it.
    if (!p.approvedPlan && pin(p, ctx.library)) await p.save('skills');
    await agree('reading');
    if (!p.agents.studiedAt) await studyBook(ctx);

    if (!p.bible || (p.bible.scope && p.bible.scope !== bibleScope(p))) await buildBible(ctx);
    await agree('bible');
    stop('bible', 'story bible');

    if (needsBrief(p)) await recommendBrief(ctx);
    if (!madeBefore(p)) await planInOrder(ctx, agree);
    await agree('plan');
    stop('plan', 'adaptation plan');

    const held = heldScenes(p);
    const todo = p.approvedPlan!.scenes.filter((s) => needsDraft(p, s) && !held.includes(s.id)).map((s) => s.id);
    if (todo.length) await draftScreenplay(ctx, todo);
    if (held.length) throw new Hold({ state: 'waiting', text: `${held.join(', ')} ${held.length === 1 ? 'was' : 'were'} written or changed by you, and the approved plan for ${held.length === 1 ? 'it' : 'them'} has changed since.`, next: 'Open each scene. Say that it still fits, change it, or have it written again. Then continue.' });

    await screenplay(ctx, last);
    stop('screenplay', 'screenplay');
    await finalDesign(ctx, agree, last);
    for (let round = 0; ; round++) {
      await buildGuide(ctx);
      if (consensus(p).approved) break;
      // Writing the guide showed that a scene is unclear. That is settled in the scene, never in the guide.
      if (round === 2) throw new Hold({ state: 'waiting', text: 'The Editor Guide keeps finding parts of the screenplay that cannot be explained.', next: 'Read the open issues under Editorial council, settle them, then continue.' });
      progress.log('Part of the screenplay could not be explained in plain words without making something up. The agents look at that scene again.', 'warn');
      await screenplay(ctx, last);
      await finalDesign(ctx, agree, last);
    }
    await agree('guide');
    return { state: 'finished', text: `The screenplay, its designs and its Editor Guide are approved.${mixed(p)}`, next: 'Read them yourself, then export. The agents\' approval means their checks found nothing serious. It does not prove that the work is perfect.' };
  } catch (e) {
    if (!(e instanceof Hold)) throw e;
    progress.log(e.outcome.text, e.outcome.state === 'stopped' ? 'info' : 'warn');
    return e.outcome;
  }
}

/**
 * The first four positions. Each expert starts only from what the one before handed on, and that only after the
 * council approved it or the user took it as final. `again` names what the user wants made anew.
 */
async function planInOrder(ctx: Ctx, agree: (k: ArtifactKey) => Promise<void>, again: { what?: 'mandate' | 'outline' | 'plan' | 'treatment'; since?: string } = {}) {
  const p = ctx.project;
  const redo = (k: typeof again.what, at?: string) => !at || (again.what === k && at < (again.since ?? ''));
  if (redo('mandate', p.handoffs.mandate?.builtAt)) await buildMandate(ctx);
  await agree('mandate');
  // Before there is a plan these designs are preliminary. They are finished after the screenplay.
  if ((!p.plan && missingCast(p).length) || staleProfiles(p).length) await designCast(ctx);
  if (redo('outline', p.handoffs.outline?.builtAt)) await buildOutline(ctx);
  await agree('outline');
  if (redo('plan', p.plan?.builtAt)) await buildPlan(ctx);
  if (!passed(p, 'beats')) await agree('beats');
  const since = again.since ?? '';
  const all = again.what === 'treatment' ? p.plan!.scenes.filter((s) => (p.checkpoints[`treatment:${s.id}`]?.at ?? '') < since).map((s) => s.id) : [];
  if (all.length || !passed(p, 'treatment')) {
    await buildTreatment(ctx, all);
    if (!passed(p, 'treatment')) await agree('treatment');
  }
}

/** Has one of the documents made anew, and everything after it in the planning that rests on it reviewed again. */
export async function remake(ctx: Ctx, what: 'mandate' | 'outline' | 'plan' | 'treatment', since: string): Promise<Outcome> {
  const p = ctx.project;
  const agree = async (k: ArtifactKey) => { if ((await runCouncil(ctx, ADAPTERS[k])) !== 'approved') throw new Hold(outcomeOf(p)); };
  try {
    await planInOrder(ctx, agree, { what, since });
    return { state: 'finished', text: `The ${ARTIFACT_LABEL[what].toLowerCase()} is ready.`, next: 'Read it, then continue. The council reviews the plan as a whole before anything is written from it.' };
  } catch (e) {
    if (!(e instanceof Hold)) throw e;
    return e.outcome;
  }
}
const outcomeOf = (p: Project): Outcome => { const r = p.agents.runs.at(-1)!; return { state: r.status === 'limit' ? 'limit' : 'waiting', text: r.outcome!.text, next: r.outcome!.next }; };

/** The fifth position: the written scenes, checked and then reviewed by the council. */
async function screenplay(ctx: Ctx, last: () => Hold) {
  const p = ctx.project;
  const never = REVIEWS.filter((r) => !p.review.runs.some((x) => x.review === r.key)).map((r) => r.key);
  if (never.length) await reviewScreenplay(ctx, never);
  if ((await runPanel(ctx)) !== 'approved') throw last();
}

/** The sixth position. It follows the approved scenes. Where one cannot be staged, the scene goes back to its experts, and the designs follow again. */
async function finalDesign(ctx: Ctx, agree: (k: ArtifactKey) => Promise<void>, last: () => Hold) {
  const p = ctx.project;
  for (let round = 0; ; round++) {
    if (councilOf(p, ADAPTERS.design).approved && consensus(p).approved) break;
    if (missingCast(p).length) await designCast(ctx);
    await ADAPTERS.design.refresh!(ctx, () => ctx.progress.check());
    if (consensus(p).approved) { await agree('design'); if (consensus(p).approved) break; }
    if (round === 2) throw new Hold({ state: 'waiting', text: 'The designs keep finding scenes that cannot be staged as they are written.', next: 'Read the open issues under Editorial council, settle them, then continue.' });
    ctx.progress.log('A scene cannot be staged as it is written. The experts for it and the council look at it again.', 'warn');
    await screenplay(ctx, last);
  }
  const bad = documentsCheck(p);
  if (bad.length) throw new Hold({ state: 'waiting', text: `The documents do not agree with each other in ${bad.length === 1 ? 'one point' : `${bad.length} points`}: ${bad.slice(0, 3).join(' ')}`, next: 'Open Characters and wardrobe, correct what is named here, then continue.' });
}

/** Has the guide made or brought up to date, and approved, on its own. */
export async function makeGuide(ctx: Ctx, again: string[]): Promise<Outcome> {
  await buildGuide(ctx, again);
  const s = consensus(ctx.project).approved ? await runCouncil(ctx, ADAPTERS.guide) : 'waiting';
  if (s === 'approved') return { state: 'finished', text: 'The Editor Guide is approved.', next: 'Read it, then export it.' };
  const r = ctx.project.agents.runs.filter((x) => x.artifact === 'guide').at(-1);
  return consensus(ctx.project).approved && r ? { state: s === 'limit' ? 'limit' : 'waiting', text: r.outcome!.text, next: r.outcome!.next } : { state: 'waiting', text: 'Part of the screenplay could not be explained without making something up.', next: 'Have the agents review the screenplay again. The issue is on their list.' };
}
