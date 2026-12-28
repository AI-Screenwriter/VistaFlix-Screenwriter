import type { ArtifactKey, Job } from '../../shared/types';
import { ARTIFACT_LABEL, REVIEWS } from '../../shared/labels';
import { ADAPTERS } from '../agents/artifacts';
import { isSettled, runCouncil } from '../agents/council';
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
 * so it can stop anywhere and carry on. A gate opens only when the six agree or the user takes something as it
 * stands. When a limit is reached, or only the user can decide, it stops and says so.
 */
export async function prepare(ctx: Ctx): Promise<Outcome> {
  const { project: p, progress } = ctx;
  const last = () => { const r = p.agents.runs.at(-1)!; return new Hold({ state: r.status === 'limit' ? 'limit' : 'waiting', text: r.outcome!.text, next: r.outcome!.next }); };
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
    // People the plan adds are designed once it is approved. Until then it may still change.
    if ((!p.plan && missingCast(p).length) || staleProfiles(p).length) await designCast(ctx);
    if (!p.plan) await buildPlan(ctx);
    await agree('plan');
    stop('plan', 'adaptation plan');
    if (missingCast(p).length) await designCast(ctx);
    await agree('design');

    const held = heldScenes(p);
    const todo = p.approvedPlan!.scenes.filter((s) => needsDraft(p, s) && !held.includes(s.id)).map((s) => s.id);
    if (todo.length) await draftScreenplay(ctx, todo);
    if (held.length) throw new Hold({ state: 'waiting', text: `${held.join(', ')} ${held.length === 1 ? 'was' : 'were'} written or changed by you, and the approved plan for ${held.length === 1 ? 'it' : 'them'} has changed since.`, next: 'Open each scene. Say that it still fits, change it, or have it written again. Then continue.' });

    await screenplay(ctx, agree, last);
    stop('screenplay', 'screenplay');
    for (let round = 0; ; round++) {
      await buildGuide(ctx);
      if (consensus(p).approved) break;
      // Writing the guide showed that a scene is unclear. That is settled in the scene, never in the guide.
      if (round === 2) throw new Hold({ state: 'waiting', text: 'The Editor Guide keeps finding parts of the screenplay that cannot be explained.', next: 'Read the open issues under Editorial council, settle them, then continue.' });
      progress.log('Part of the screenplay could not be explained in plain words without making something up. The agents look at that scene again.', 'warn');
      await screenplay(ctx, agree, last);
    }
    await agree('guide');
    return { state: 'finished', text: `The screenplay and its Editor Guide are approved.${mixed(p)}`, next: 'Read them yourself, then export. The agents\' approval means their checks found nothing serious. It does not prove that the work is perfect.' };
  } catch (e) {
    if (!(e instanceof Hold)) throw e;
    progress.log(e.outcome.text, e.outcome.state === 'stopped' ? 'info' : 'warn');
    return e.outcome;
  }
}

/** The written scenes and the wardrobe rest on each other, so they are approved until both hold at once. */
async function screenplay(ctx: Ctx, agree: (k: ArtifactKey) => Promise<void>, last: () => Hold) {
  const p = ctx.project;
  const never = REVIEWS.filter((r) => !p.review.runs.some((x) => x.review === r.key)).map((r) => r.key);
  if (never.length) await reviewScreenplay(ctx, never);
  for (let i = 0; i < 3; i++) {
    await agree('design');
    if ((await runPanel(ctx)) !== 'approved') throw last();
    if (isSettled(p, ADAPTERS.design) && consensus(p).approved) return;
  }
  throw new Hold({ state: 'waiting', text: 'The screenplay and the wardrobe records keep changing each other.', next: 'Lock the outfit or the wardrobe record you want to keep, then continue.' });
}

/** Has the guide made or brought up to date, and approved, on its own. */
export async function makeGuide(ctx: Ctx, again: string[]): Promise<Outcome> {
  await buildGuide(ctx, again);
  const s = consensus(ctx.project).approved ? await runCouncil(ctx, ADAPTERS.guide) : 'waiting';
  if (s === 'approved') return { state: 'finished', text: 'The Editor Guide is approved.', next: 'Read it, then export it.' };
  const r = ctx.project.agents.runs.filter((x) => x.artifact === 'guide').at(-1);
  return consensus(ctx.project).approved && r ? { state: s === 'limit' ? 'limit' : 'waiting', text: r.outcome!.text, next: r.outcome!.next } : { state: 'waiting', text: 'Part of the screenplay could not be explained without making something up.', next: 'Have the agents review the screenplay again. The issue is on their list.' };
}
