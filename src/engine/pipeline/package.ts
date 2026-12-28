import type { AgentIssue, AreaKey, Design, LookbookEntry, MovementNote, PlanItem } from '../../shared/types';
import { LOOKBOOK_KIND, ORIGIN_LABEL } from '../../shared/labels';
import { bookPart } from '../agents/council';
import { note } from '../agents/ledger';
import { roleText } from '../agents/roles';
import { decisionsText, presentRevision } from '../agents/state';
import { ask, type Ctx } from '../ai/ask';
import { block, EDITOR, learn } from '../ai/prompts';
import { list, obj, oneOf, refs, str } from '../ai/schema';
import { finish } from '../checkpoints';
import type { Project } from '../project';
import { currentScript, currentVersion, sceneText } from '../screenplay/script';
import { cueName } from '../screenplay/validate';
import { methods } from '../skills/library';
import { fold, now, uniq, UserError } from '../util';
import { characterText, designOf, lookFaults, lookText, markOf, missingLooks, nameOf, outfitText, staleLooks, written, active } from './design';
import type { R } from './fields';
import { laterChanges, mandateText } from './handoffs';
import { briefText } from './plan';

/**
 * The last of the six positions: the look of the film as a whole, how people move through each scene, and a sheet
 * for each scene of what has to match. All of it follows the approved screenplay and never changes it. Where a
 * scene would have to change, that goes to the experts and the council as an issue of the screenplay.
 */
export const lookbookFields = {
  kind: oneOf(['setting', 'motif', 'palette'], 'setting: a place and how it is dressed and lit. motif: an image that comes back and what it means. palette: colors and what they stand for'),
  name: str(), text: str('Concrete enough to build, find or shoot'), scenes: list(str(), 'Ids of the scenes it belongs to'), origin: oneOf(['source', 'interpretation', 'choice'], 'source: the book says so. interpretation: the passages support it. choice: a design for the film'), refs,
};
export const movementFields = {
  scene: str(), blocking: str('Where people are and how they move against each other, in the order of the scene'), entrances: str('Who comes in and goes out, when and from where. Say so if nobody does'), interactions: str('Touch, handing over, use of objects, distance'),
  choreography: str('Fights, falls, dances, crowds, stunts and anything that has to be rehearsed. Empty if there is none'), camera: str('Only where what the camera shows or hides matters to the story. Otherwise empty'),
  required: list(str(), 'What has to match the scenes around it'), optional: list(str(), 'Ideas a production may take or leave'),
};
const lookbookSchema = obj({ lookbook: list(obj(lookbookFields)) });
const movementSchema = obj({
  movement: list(obj(movementFields)),
  screenplay_needs: list(obj({ scene: str(), quote: str('Words copied exactly from the scene'), problem: str(), correction: str('The smallest change to the scene that would solve it'), field: oneOf(['action', 'dialogue', 'timing', 'viewpoint', 'meaning']) }), 'Only where a scene cannot be staged as it is written. Usually empty'),
});
export interface LookbookAnswer { kind: LookbookEntry['kind']; name: string; text: string; scenes: string[]; origin: LookbookEntry['origin']; refs: R }
export interface MovementAnswer { scene: string; blocking: string; entrances: string; interactions: string; choreography: string; camera: string; required: string[]; optional: string[] }
type Need = { scene: string; quote: string; problem: string; correction: string; field: 'action' | 'dialogue' | 'timing' | 'viewpoint' | 'meaning' };
const FIELD: Record<Need['field'], AreaKey> = { action: 'filmability', dialogue: 'dialogue', timing: 'pacing', viewpoint: 'viewpoint', meaning: 'fidelity' };

export const PACKAGE_RULES = `- The screenplay is approved. Stage what is written. Do not add events, lines, people or meaning, and do not move anything to another scene.
- Keep required continuity apart from ideas that a production may leave. Do not present a preference as a requirement.
- Suggest a camera only where the story depends on what is seen or hidden.
- Name places, people and clothes as the records do. What the book does not say is a choice for the film.`;
const LAST = 'You are the last of six experts who make a film from this book, one after the other. The screenplay is approved.';
const LOOKBOOK = () => `${EDITOR}\n\n${LAST} Write the lookbook: the settings, the recurring images and the palettes that hold the whole film together.\n\n${PACKAGE_RULES}`;
const MOVEMENT = () => `${EDITOR}\n\n${LAST} Write the movement notes: how people move through each scene, for the director, the performers and the choreographer.\n\n${PACKAGE_RULES}\n- If a scene cannot be staged as it is written, do not solve it in the notes. Say under screenplay_needs what the scene would have to change. The experts for it and the council then decide.`;
learn('lookbook', () => [LOOKBOOK(), lookbookSchema]);
learn('movement', () => [MOVEMENT(), movementSchema]);

/** Projects that were finished before there was such a package are complete without it. It can be asked for. */
export const wantsPackage = (p: Project) => !!p.design && (!!p.handoffs.mandate || !!p.design.lookbook);
export const staleMovement = (p: Project): PlanItem[] => (p.plan?.scenes ?? []).filter((s) => { const m = p.design?.movement?.find((x) => x.scene === s.id); return !m?.locked && m?.madeFrom !== markOf(p, s.id); });
export const packageGaps = (p: Project): string[] => (wantsPackage(p) && written(p) ? [...(p.design!.lookbook?.length ? [] : ['Lookbook']), ...staleMovement(p).map((s) => p.design!.movement?.find((m) => m.scene === s.id)?.id ?? `${s.id} movement`)] : []);

const film = (p: Project) => new Set(p.plan?.scenes.map((s) => s.id));
export const lookbookFaults = (p: Project, x: LookbookAnswer) => [
  ...(x.name.trim() && x.text.trim() ? [] : [`"${x.name}" needs a name and a description.`]), ...x.scenes.filter((s) => !film(p).has(s)).map((s) => `"${x.name}": there is no scene ${s}.`), ...x.refs.filter((r) => !p.checkRef(r).verified).map((r) => `"${x.name}": the words "${r.quote.slice(0, 80)}" are not in ${r.pid}.`),
  ...(x.origin !== 'choice' && !x.refs.length ? [`"${x.name}" is said to come from the book, so quote the passage, or call it a choice.`] : []), ...(x.kind !== 'palette' && !x.scenes.length ? [`"${x.name}" names no scene.`] : []),
];
export const movementFaults = (p: Project, x: MovementAnswer) => [
  ...(film(p).has(x.scene) ? [] : [`There is no scene ${x.scene}.`]), ...(['blocking', 'entrances', 'interactions'] as const).filter((k) => !x[k].trim()).map((k) => `${x.scene}: ${k} is empty. If there is nothing, say so.`),
  ...[x.blocking, x.entrances, x.interactions, x.choreography, x.camera, ...x.required, ...x.optional].flatMap((t) => [...t.matchAll(/\bOF\d{3}\b/g)].map((m) => m[0])).filter((o) => !p.design?.looks.some((l) => l.scene === x.scene && l.outfit === o)).map((o) => `${x.scene}: ${o} is not worn in this scene.`),
];
export function storeLookbook(p: Project, x: LookbookAnswer, id: string, by: 'design' | 'user', why: string, issues?: string[]) {
  const all = (p.design!.lookbook ??= []);
  const old = all.find((y) => y.id === id);
  const next: LookbookEntry = { id: old?.id ?? p.nextId('LB'), kind: x.kind, name: x.name, text: x.text, scenes: uniq(x.scenes), origin: x.origin !== 'choice' && !x.refs.some((r) => p.checkRef(r).verified) ? 'choice' : x.origin, refs: x.refs.map((r) => p.checkRef(r)), ...(old?.locked ? { locked: true } : {}), history: [...(old?.history ?? []), { at: now(), by, note: why, ...(issues?.length ? { issues } : {}) }] };
  if (old) all[all.indexOf(old)] = next; else all.push(next);
}
export function storeMovement(p: Project, x: MovementAnswer, by: 'design' | 'user', why: string, issues?: string[]) {
  const all = p.design!.movement ?? [];
  const old = all.find((y) => y.scene === x.scene);
  const next: MovementNote = { id: old?.id ?? p.nextId('MN'), ...x, madeFrom: markOf(p, x.scene), ...(old?.locked ? { locked: true } : {}), history: [...(old?.history ?? []), { at: now(), by, note: why, ...(issues?.length ? { issues } : {}) }] };
  const order = (p.plan?.scenes ?? []).map((s) => s.id);
  p.design!.movement = [...all.filter((y) => y !== old), next].filter((m) => order.includes(m.scene)).sort((a, b) => order.indexOf(a.scene) - order.indexOf(b.scene));
}

export const lookbookText = (x: LookbookEntry) => `${x.id} [${LOOKBOOK_KIND[x.kind].toLowerCase()}; ${ORIGIN_LABEL[x.origin].toLowerCase()}] ${x.name}: ${x.text} Scenes: ${x.scenes.join(', ') || 'the whole film'}.${x.refs.length ? ` (${x.refs.map((r) => `${r.pid} "${r.quote}"`).join('; ')})` : ''}`;
export const movementText = (x: MovementNote) => `${x.id} ${x.scene} Blocking: ${x.blocking} In and out: ${x.entrances} Between people: ${x.interactions}${x.choreography ? ` To rehearse: ${x.choreography}` : ''}${x.camera ? ` Camera: ${x.camera}` : ''} Has to match: ${x.required.join('; ') || 'nothing in particular'}.${x.optional.length ? ` May be left: ${x.optional.join('; ')}.` : ''}`;

/** What a scene cannot do as written is an issue of the screenplay. It is never settled in a design document. */
function fileNeeds(p: Project, needs: Need[]) {
  const rev = presentRevision(p)?.id ?? '';
  for (const n of needs) {
    if (p.agents.issues.some((i) => !i.artifact && i.scenes.includes(n.scene) && i.evidence.some((e) => e.quote === n.quote) && i.title === STAGED)) continue;
    const i: AgentIssue = { id: p.nextId('A'), agent: 'design', revision: rev, area: FIELD[n.field], severity: 'major', title: STAGED, problem: n.problem, effect: 'The scene cannot be staged as it is written.', correction: n.correction, scenes: [n.scene], affected: [], evidence: [{ sceneId: n.scene, quote: n.quote, verified: true }], refs: [], status: 'open', history: [] };
    note(i, 'design', rev, 'raised', 'Raised while the movement notes were written.');
    p.agents.issues.push(i);
  }
}
const STAGED = 'The scene cannot be staged as written';

/** Writes the lookbook and the movement notes that are missing or no longer fit the scenes, and nothing else. */
export async function buildPackage(ctx: Ctx, guard: () => void = () => ctx.progress.check()): Promise<void> {
  const { project: p, progress } = ctx;
  const d = p.design;
  if (!d || !p.plan || !written(p)) throw new UserError('Write the screenplay first.', 'The lookbook and the movement notes describe the finished scenes.');
  const text = (id: string) => `[${id}]\n${sceneText(currentVersion(p.drafts.find((x) => x.sceneId === id)!).elements)}`;
  const people = `${block('characters', active(d).map(characterText).join('\n'))}\n${block('outfits', d.outfits.map((o) => outfitText(o, nameOf(d, o.character))).join('\n'))}`;
  const shared = [
    { text: bookPart(ctx, p.plan.scenes.flatMap((s) => s.refs.map((r) => r.pid))), cache: true as const },
    { text: `${p.brief ? block('brief', briefText(p.brief)) : ''}\n${mandateText(p)}\n${people}\n${decisionsText(p)}\n${block('screenplay', p.plan.scenes.map((s) => text(s.id)).join('\n\n'))}`, cache: true as const },
  ];
  if (!d.lookbook?.length) {
    guard();
    progress.step('Writing the lookbook', p.book!.title, 0, 1);
    const a = await ask<{ lookbook: LookbookAnswer[] }>(ctx, {
      stage: 'design', step: 'lookbook', agent: 'design', label: 'Lookbook', system: LOOKBOOK(), schema: lookbookSchema, maxTokens: 24_000,
      parts: [...shared, { text: `${roleText('design')}${methods(p, 'design')}\n\nWrite the lookbook now. Cover every place of the film, at least one palette, and a recurring image only where the scenes carry one.` }],
      check: (v) => [...v.lookbook.flatMap((x) => lookbookFaults(p, x)), ...(['setting', 'palette'] as const).filter((k) => !v.lookbook.some((x) => x.kind === k)).map((k) => `There is no ${k}.`)],
    });
    d.lookbook = [];
    for (const x of a.lookbook) storeLookbook(p, x, '', 'design', 'Designed from the approved screenplay.');
    finish(ctx, 'lookbook');
    await p.save('design', 'checkpoints', 'requests');
  }
  const todo = staleMovement(p);
  const groups = Array.from({ length: Math.ceil(todo.length / 8) }, (_, i) => todo.slice(i * 8, i * 8 + 8));
  for (const [i, g] of groups.entries()) {
    guard();
    progress.step('Writing the movement notes', g.length > 1 ? `${g[0].id} to ${g.at(-1)!.id}` : g[0].id, i, groups.length);
    const step = `movement:${g[0].id}`;
    const old = d.movement?.filter((m) => g.some((s) => s.id === m.scene)) ?? [];
    const a = await ask<{ movement: MovementAnswer[]; screenplay_needs: Need[] }>(ctx, {
      stage: 'design', step, agent: 'design', label: `Movement notes: ${g.map((s) => s.id).join(', ')}`, system: MOVEMENT(), schema: movementSchema, maxTokens: 24_000,
      parts: [...shared, { text: `${roleText('design')}${methods(p, 'design')}\n\n${block('wardrobe', d.looks.filter((l) => g.some((s) => s.id === l.scene)).map((l) => lookText(l, nameOf(d, l.character))).join('\n'))}\n${old.length ? `${block('present_notes', old.map(movementText).join('\n'))}\nThe scenes have changed since. Keep what still holds.\n` : ''}\nGive one entry for each of these: ${g.map((s) => s.id).join(', ')}.` }],
      check: (v) => [
        ...g.filter((s) => v.movement.filter((x) => x.scene === s.id).length !== 1).map((s) => `Give exactly one entry for ${s.id}.`), ...v.movement.filter((x) => !g.some((s) => s.id === x.scene)).map((x) => `${x.scene} was not asked for.`), ...v.movement.flatMap((x) => movementFaults(p, x)),
        ...v.screenplay_needs.filter((n) => { const x = p.drafts.find((y) => y.sceneId === n.scene); return !x || !n.quote.trim() || !fold(sceneText(currentVersion(x).elements)).includes(fold(n.quote).trim()); }).map((n) => `screenplay_needs: the words "${n.quote.slice(0, 80)}" are not in ${n.scene}.`),
      ],
    });
    for (const x of a.movement) storeMovement(p, x, 'design', old.some((m) => m.scene === x.scene) ? 'Brought up to date with the scene.' : 'Written from the approved screenplay.');
    fileNeeds(p, a.screenplay_needs);
    finish(ctx, step);
    await p.save('design', 'agents', 'checkpoints', 'requests');
  }
}

// ---------- One sheet for each scene, put together by the app ----------

export interface ContinuitySheet { scene: string; heading: string; day: string; elapsed: string; people: { name: string; outfit: string; entering: string; leaving: string; cleared: string; hair: string; carries: string }[]; props: string[]; required: string[]; optional: string[]; knowledge: string[]; changes: string[] }
/** Nothing here is written anew. Every line is copied from an approved record, so the sheets cannot contradict them. */
export function continuitySheets(p: Project): ContinuitySheet[] {
  const d = p.design;
  return (p.approvedPlan?.scenes ?? []).map((s) => {
    const c = p.drafts.find((x) => x.sceneId === s.id)?.continuity;
    const looks = d?.looks.filter((l) => l.scene === s.id) ?? [];
    const m = d?.movement?.find((x) => x.scene === s.id);
    const now = p.plan?.scenes.find((x) => x.id === s.id);
    return {
      scene: s.id, heading: s.heading, day: uniq(looks.map((l) => `${l.strand === 'main' ? 'Day' : `${l.strand}, day`} ${l.day}`)).join(' and ') || now?.beat?.day || 'Not stated', elapsed: c?.timeElapsed || now?.beat?.elapsed || 'Not stated',
      people: looks.map((l) => ({ name: nameOf(d, l.character), outfit: `${l.outfit} ${d!.outfits.find((o) => o.id === l.outfit)?.name ?? ''}`.trim(), entering: l.entering.join(', ') || 'No marks or damage', leaving: l.leaving.join(', ') || 'No marks or damage', cleared: l.cleared.map((x) => `${x.mark} (${x.how})`).join(', '), hair: l.hair, carries: l.carries || 'Nothing' })),
      props: uniq([...(now?.visual?.props ?? []), ...(p.drafts.find((x) => x.sceneId === s.id)?.companion.props ?? [])]), required: m?.required ?? [], optional: m?.optional ?? [], knowledge: c?.knowledge.map((k) => `${k.who} knows ${k.knows}`) ?? [], changes: c?.changes.map((x) => `${x.subject}: ${x.change}`) ?? [],
    };
  });
}

/** The last look, by the app itself: do the documents still say the same? */
export function documentsCheck(p: Project): string[] {
  const out: string[] = [];
  const d = p.design;
  const plan = p.approvedPlan;
  if (!plan || !d) return ['There is no approved plan or no design to compare.'];
  const script = currentScript(p);
  for (const s of plan.scenes) if (!script.some((x) => x.sceneId === s.id)) out.push(`${s.id} is planned and not written.`);
  for (const x of missingLooks(p)) out.push(`${x.c.name} has no wardrobe record for ${x.s.id}.`);
  for (const l of staleLooks(p)) out.push(`${l.id} describes an earlier version of ${l.scene}.`);
  out.push(...lookFaults(p).map((f) => f.text), ...packageGaps(p).map((x) => `${x} is missing or describes an earlier version of the scene.`));
  for (const b of d.lookbook ?? []) for (const s of b.scenes) if (!plan.scenes.some((x) => x.id === s)) out.push(`${b.id} belongs to ${s}, which is no longer in the film.`);
  const lens = p.handoffs.mandate?.lens;
  if (lens && !plan.scenes.some((s) => s.characters.some((c) => fold(c) === fold(lens) || (!!designOf(p, c) && designOf(p, c) === designOf(p, lens))))) out.push(`${lens} is the primary lens of the mandate and is in no scene.`);
  // Someone who is planned for a scene, and who neither speaks nor is seen there.
  for (const s of plan.scenes) {
    const els = script.find((x) => x.sceneId === s.id)?.elements ?? [];
    const speak = uniq(els.filter((e) => e.type === 'character').map((e) => cueName(e.text)));
    for (const n of speak) if (d.characters.length && !designOf(p, n) && p.records.characters.some((c) => [c.name, ...c.aliases].some((y) => fold(y) === fold(n)))) out.push(`${n} speaks in ${s.id} and has no design.`);
  }
  return uniq(out);
}
/** Where the plan as approved differs from the outline it was made from. It is reported, and is not a fault: the council approved the plan. */
export const registerNotes = (p: Project) => laterChanges(p);
export const packageItems = (d: Design) => [...(d.lookbook ?? []).map(lookbookText), ...(d.movement ?? []).map(movementText)];
