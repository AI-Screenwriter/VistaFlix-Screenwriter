import type { Companion, ElementType, PlanItem, SceneContinuity, SceneDraft, SceneVersion, ScriptElement } from '../../shared/types';
import { ask, type Ctx } from '../ai/ask';
import { block, bookText, EDITOR } from '../ai/prompts';
import { list, obj, oneOf, str } from '../ai/schema';
import type { Project } from '../project';
import { currentVersion, sceneText, scriptStats } from '../screenplay/script';
import { elementProblems } from '../screenplay/validate';
import { now, stable, uniq, UserError } from '../util';
import { leadFor, roleText } from '../agents/roles';
import { decisionsText } from '../agents/state';
import { bibleText } from './bible';
import { briefText, itemHash, planIsApproved } from './plan';

const ELEMENTS: ElementType[] = ['scene_heading', 'action', 'character', 'parenthetical', 'dialogue', 'transition'];
export const elementSchema = obj({ type: oneOf(ELEMENTS), text: str() });
export const continuitySchema = obj({
  time_elapsed: str('Time passed since the previous scene'),
  changes: list(obj({ subject: str('A person, object or place'), change: str('Injury, costume, possession, position, condition') })),
  knowledge: list(obj({ who: str(), knows: str() })),
  planted: list(str()), paid_off: list(str()),
});

const schema = obj({
  elements: list(elementSchema),
  source_use: list(obj({ pid: str(), how: str() }), 'Paragraphs this scene draws on, and how each was used'),
  departures: list(obj({ what: str(), why: str() }), 'Anything here that goes beyond both the book and the approved plan'),
  continuity: continuitySchema,
  companion: obj({
    shots: list(str(), 'Shot suggestions'), video_prompts: list(str(), 'Self-contained prompts for an AI video tool, one per key image'),
    sound: list(str(), 'Sound and music notes for production'), props: list(str(), 'Every prop the scene needs, one per item'), production: list(str(), 'Locations, wardrobe, effects and safety'),
  }),
});
export interface ContinuityAnswer { time_elapsed: string; changes: SceneContinuity['changes']; knowledge: SceneContinuity['knowledge']; planted: string[]; paid_off: string[] }
export interface DraftAnswer { elements: ScriptElement[]; source_use: { pid: string; how: string }[]; departures: { what: string; why: string }[]; continuity: ContinuityAnswer; companion: { shots: string[]; video_prompts: string[]; sound: string[]; props: string[]; production: string[] } }

export const CRAFT = `Screenplay craft:
- Write only what an audience can see or hear, in the present tense. No camera directions, shot numbers or technical notes in the script; those go in the companion notes.
- Convey thought through behavior, choice, image, sound, silence and what a person avoids saying. Voice-over only where the approved plan calls for it.
- Each scene turns: something is different at the end. Enter late and leave early.
- Dialogue is speech between people who want things. It carries subtext, it interrupts and evades, and each voice is recognizable from the bible. Nobody explains what both speakers know. Where the book's own dialogue is strong, use it.
- Keep action paragraphs to four lines or fewer. Prefer exact nouns and verbs. Do not repeat a beat the audience already has.
- Introduce each character in capitals in an action line at first appearance, with an age and one telling, visible detail.
- Put a sound or a music cue in the action only when the story turns on it.
- Mark flashbacks, imagined events, montages and intercutting clearly in headings or action, unless the film is meant to mislead the audience. If it is, write what they are meant to believe and keep the clues fair.

Format:
- elements is an ordered list. The first is a scene_heading: INT. or EXT., then place, a dash, and time of day.
- A character element is only the name, with (V.O.), (O.S.) or (CONT'D) if needed. It is followed by a parenthetical or dialogue.
- parenthetical text has no brackets. Use parentheticals and transitions sparingly.
- A scene that moves through places may contain further scene_heading elements.`;

export const toContinuity = (c: ContinuityAnswer): SceneContinuity => ({ timeElapsed: c.time_elapsed, changes: c.changes, knowledge: c.knowledge, planted: c.planted, paidOff: c.paid_off });

export function assertCanDraft(p: Project) {
  if (!p.plan) throw new UserError('Make an adaptation plan first.');
  if (!planIsApproved(p)) throw new UserError(p.approvedPlan ? 'The plan has changed since you approved it.' : 'The adaptation plan has not been approved.', 'Open Adaptation Plan, review the changes, and approve it. Nothing is written without your approval.');
}

/** Everything established before a scene, in film order. */
export function ledger(p: Project, beforeId: string): string {
  const out: string[] = [];
  for (const s of p.approvedPlan!.scenes) {
    if (s.id === beforeId) break;
    const d = p.drafts.find((x) => x.sceneId === s.id);
    if (!d) continue;
    const c = d.continuity;
    const stale = d.notesFromVersion !== d.current ? ' (notes from an earlier version of this scene)' : '';
    out.push(`${s.id} ${s.heading}${stale}: ${c.timeElapsed ? `Time: ${c.timeElapsed}. ` : ''}${c.changes.map((x) => `${x.subject}: ${x.change}.`).join(' ')} ${c.knowledge.map((k) => `${k.who} knows ${k.knows}.`).join(' ')}${c.planted.length ? ` Planted: ${c.planted.join('; ')}.` : ''}${c.paidOff.length ? ` Paid off: ${c.paidOff.join('; ')}.` : ''}`);
  }
  return out.join('\n');
}

export const planLine = (s: PlanItem) => `${s.id} [${s.treatment}; ${s.minutes} min] ${s.heading}: ${s.whatHappens}`;

/** The complete original passages behind a planned scene. */
export function sourceFor(p: Project, s: PlanItem) {
  const ps = s.bookScenes.flatMap((b) => {
    const x = p.records.scenes.find((y) => y.id === b);
    return x ? p.range(x.from, x.to) : [];
  });
  for (const r of s.refs) {
    const hit = p.paragraph(r.pid)?.p;
    if (hit) ps.push(hit);
  }
  return uniq(ps).sort((a, b) => p.position(a.id) - p.position(b.id));
}

/** Context shared by every scene, so it can be cached by the service. */
export const filmContext = (p: Project) => `${block('brief', briefText(p.brief!))}\n${block('bible', bibleText(p.bible!))}\n${block('plan', `${p.approvedPlan!.structureNote}\n${p.approvedPlan!.scenes.map(planLine).join('\n')}`)}\n${block('left_out_by_agreement', p.approvedPlan!.omissions.map((o) => `${o.heading}: ${o.whatHappens}`).join('\n'))}\n${decisionsText(p)}`;

export async function draftScreenplay(ctx: Ctx, only?: string[]): Promise<void> {
  const { project, progress } = ctx;
  assertCanDraft(project);
  const scenes = project.approvedPlan!.scenes;
  const todo = scenes.filter((s) => (only ? only.includes(s.id) : needsDraft(project, s)));
  if (only && project.drafts.some((d) => only.includes(d.sceneId))) await project.backup('before rewriting scenes');
  const shared = filmContext(project);
  for (let i = 0; i < todo.length; i++) {
    const s = todo[i];
    const at = scenes.indexOf(s);
    progress.step('Writing the screenplay', `Scene ${at + 1} of ${scenes.length}: ${s.heading}`, i, todo.length);
    const prevDraft = project.drafts.find((d) => d.sceneId === scenes[at - 1]?.id);
    const next = scenes[at + 1];
    const inf = project.records.interpretations.filter((x) => x.refs.some((r) => sourceFor(project, s).some((p) => p.id === r.pid)));
    const lead = leadFor(s);
    const a = await ask<DraftAnswer>(ctx, {
      stage: 'draft', agent: lead, label: `${s.id} ${s.heading}`, schema, maxTokens: 32_000,
      system: `${EDITOR}\n\nYou are writing one scene of a complete feature screenplay from an adaptation plan the user has approved. Follow the approved plan. Do not reopen its decisions. If the scene needs something neither the book nor the plan provides, keep it small and list it under departures.\n\n${CRAFT}`,
      parts: [
        { text: shared, cache: true },
        { text: `${block('continuity_so_far', ledger(project, s.id))}\n${prevDraft ? block('previous_scene_as_written', sceneText(currentVersion(prevDraft).elements)) : 'This is the first scene of the film.'}` },
        { text: `The book's own text for this scene:\n${bookText(sourceFor(project, s))}\n${block('interpretations_of_these_passages', inf.map((x) => `[${x.basis}] ${x.reading}`).join('\n'))}` },
        { text: `${roleText(lead)}\nThis scene has been given to you to write.\n\nWrite ${s.id} now. The approved plan for it:\n${JSON.stringify({ heading: s.heading, treatment: s.treatment, what_happens: s.whatHappens, dramatic_purpose: s.dramaticPurpose, emotional_purpose: s.emotionalPurpose, inner_to_outer: s.innerToOuter, characters: s.characters, minutes: s.minutes, explanation: s.explanation, consequences: s.consequences, user_note: s.note })}\n\nAim for about ${s.minutes} ${s.minutes === 1 ? 'page' : 'pages'}; a page runs about a minute.\n${next ? `It is followed by: ${planLine(next)}` : 'This is the final scene. End the film.'}` },
      ],
      check: (v) => [
        ...elementProblems(v.elements),
        ...v.source_use.filter((u) => !project.paragraph(u.pid)).map((u) => `There is no paragraph ${u.pid}.`),
      ],
    });
    const len = scriptStats([{ sceneId: s.id, elements: a.elements }]).pages;
    if (s.minutes >= 1 && (len > s.minutes * 1.8 || len < s.minutes * 0.45)) progress.log(`${s.id} runs about ${len} pages against ${s.minutes} planned.`, 'warn');
    const companion: Companion = { shots: a.companion.shots, videoPrompts: a.companion.video_prompts, sound: a.companion.sound, props: a.companion.props, production: a.companion.production };
    const old = project.drafts.find((d) => d.sceneId === s.id);
    // A resumed job replays saved answers; do not store the same text as another version.
    if (old && currentVersion(old).planHash === itemHash(s) && stable(currentVersion(old).elements) === stable(a.elements)) continue;
    const version: SceneVersion = { v: (old?.versions.at(-1)?.v ?? 0) + 1, at: now(), by: 'model', agent: lead, reason: old ? 'Written again' : 'First draft', elements: a.elements, planHash: itemHash(s) };
    const d: SceneDraft = { sceneId: s.id, current: version.v, versions: [...(old?.versions ?? []), version], sourceUse: a.source_use, departures: a.departures, continuity: toContinuity(a.continuity), companion, notesFromVersion: version.v };
    project.drafts = [...project.drafts.filter((x) => x.sceneId !== s.id), d];
    clearFlags(project, s.id, 'The scene was written again.');
    await project.save('drafts', 'flags');
  }
  progress.step('Writing the screenplay', 'Finished', todo.length, todo.length);
}

export function needsDraft(p: Project, s: PlanItem): boolean {
  const d = p.drafts.find((x) => x.sceneId === s.id);
  return !d || currentVersion(d).planHash !== itemHash(s);
}

export function clearFlags(p: Project, target: string, note: string) {
  for (const f of p.flags) if (f.target === target && !f.cleared) f.cleared = { at: now(), note };
}

/** Adds a version. Earlier versions are never changed or removed. */
export function addVersion(p: Project, sceneId: string, by: SceneVersion['by'], elements: ScriptElement[], reason: string, planOk = false): SceneDraft {
  const d = p.drafts.find((x) => x.sceneId === sceneId);
  if (!d) throw new UserError('That scene has not been written yet.');
  const cur = currentVersion(d);
  const plan = p.approvedPlan?.scenes.find((s) => s.id === sceneId);
  const v = d.versions.at(-1)!.v + 1;
  d.versions.push({ v, at: now(), by, reason, elements, planHash: planOk && plan ? itemHash(plan) : cur.planHash });
  d.current = v;
  return d;
}
