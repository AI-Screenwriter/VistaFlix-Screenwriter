import type { AreaKey, BibleEntry, CharacterDesign, Design, DesignDetail, Outfit, PlanItem, SceneLook } from '../../shared/types';
import { FEATURES, ORIGIN_LABEL } from '../../shared/labels';
import { bookPart } from '../agents/council';
import { PANEL, roleText } from '../agents/roles';
import { decisionsText, studiesText } from '../agents/state';
import { ask, type Ctx } from '../ai/ask';
import { block, EDITOR, learn } from '../ai/prompts';
import { list, num, obj, oneOf, refs, str } from '../ai/schema';
import { finish } from '../checkpoints';
import type { Project } from '../project';
import { currentVersion, sceneText } from '../screenplay/script';
import { methods, usedSkills } from '../skills/library';
import { researchText } from '../skills/research';
import { fold, now, sha, stable, uniq, UserError } from '../util';
import { entryText, notEstablished } from './bible';
import { briefText, itemHash, itemText } from './plan';

type R = { pid: string; quote: string }[];
export const MUST = FEATURES.slice(0, 6);
const NAME = /\s*\((?:V\.?O\.?|O\.?S\.?|O\.?C\.?|CONT[’']?D)\)\s*/gi;

// ---------- Who is in the film ----------

const tidy = (n: string) => n.replace(NAME, ' ').trim();
/** Everyone the records call by this name, so that one person never gets two designs. */
function namesOf(p: Project, name: string): string[] {
  const n = tidy(name);
  const same = (c: { name: string; aliases: string[] }) => [c.name, ...c.aliases].some((x) => fold(x) === fold(n));
  const hit = p.design?.characters.find(same) ?? p.records.characters.find(same);
  return hit ? uniq([hit.name, ...hit.aliases]) : [n];
}
export const designOf = (p: Project, name: string): CharacterDesign | undefined => { const all = namesOf(p, name).map(fold); return p.design?.characters.find((c) => [c.name, ...c.aliases].some((x) => all.includes(fold(x)))); };
/** The people of the approved plan, or of the present plan, or before there is one, of the story bible. */
export function castOf(p: Project): { name: string; aliases: string[] }[] {
  const film = (p.plan?.scenes ?? []).flatMap((s) => s.characters);
  const from = film.length ? film : (p.bible?.entries ?? []).filter((e) => e.section === 'characters' && e.kind !== 'not-established').map((e) => e.title);
  const out: { name: string; aliases: string[] }[] = [];
  for (const n of from.map(tidy).filter(Boolean)) {
    const [name, ...aliases] = namesOf(p, n);
    if (!out.some((x) => fold(x.name) === fold(name))) out.push({ name, aliases });
  }
  return out;
}
export const missingCast = (p: Project) => castOf(p).filter((c) => !designOf(p, c.name));
export const active = (d: Design | null) => d?.characters.filter((c) => !c.absent) ?? [];
const inScene = (p: Project, s: PlanItem) => uniq(s.characters.map((n) => designOf(p, n)).filter((c) => !!c));

// ---------- Answers ----------

const ORIGINS = ['source', 'interpretation', 'choice'] as const;
const detail = obj({ feature: oneOf(FEATURES), value: str(), origin: oneOf(ORIGINS, 'source: the book says so. interpretation: the passages support it. choice: the book is silent and this is your design'), refs, why: str('Why, in a few words') });
export const outfitFields = {
  character: str('The character\'s name'), name: str('A short name, such as "Travel clothes"'), garments: list(obj({ piece: str(), description: str('Cut, fit, layering, fabric, pattern and condition') })), palette: list(str()), footwear: str(), accessories: str('Jewelry, accessories and carried items'),
  grooming: str('Hair, make-up and grooming with this outfit'), why: str('Why this person owns and wears it here: period, place, weather, means, activity, feeling'), origin: oneOf(ORIGINS), refs,
};
export const profileFields = {
  name: str(), role: str('Narrative role'), personality: str(), background: str('Social background, occupation, habits and how they present themselves'), entries: list(str(), 'Ids of the bible entries about this person'),
  source: list(detail, 'Only what the book states or supports about how they look, with passages. Empty if it says nothing'), film: list(detail, `The design for the film. Always ${MUST.join(', ')}. The others only where they help production`),
  approach: str('The wardrobe approach and why it suits them'), palette: list(str()), signature: str('What lets an audience know them at a glance'), changes: str('Changes in appearance the supplied text supports. Otherwise say there are none'),
  withhold: list(obj({ what: str('The visible thing, in the words you would use to describe it'), until: str('Id of the scene from which it may be seen. Empty if no scene of the film may show it') })),
};
const castSchema = obj({ characters: list(obj({ ...profileFields, outfits: list(obj(outfitFields)) })) });
type D = { feature: string; value: string; origin: DesignDetail['origin']; refs: R; why: string };
export interface OutfitAnswer { character: string; name: string; garments: Outfit['garments']; palette: string[]; footwear: string; accessories: string; grooming: string; why: string; origin: DesignDetail['origin']; refs: R }
export interface ProfileAnswer { name: string; role: string; personality: string; background: string; entries: string[]; source: D[]; film: D[]; approach: string; palette: string[]; signature: string; changes: string; withhold: { what: string; until: string }[] }
interface CastAnswer { characters: (ProfileAnswer & { outfits: OutfitAnswer[] })[] }

export const lookFields = {
  scene: str(), character: str(), outfit: str('Id of the outfit worn, or the label of a new one'), day: num('Story day, counted from 1'), strand: str('main, or a short name for a stretch that is not part of the same continuous reality, such as a dream or a memory'),
  time: str(), weather: str(), activity: str(), entering: list(str(), 'Dirt, water, sweat, blood, damage, injuries, and clothing taken off, borrowed or lost, as the scene begins. One each, always in the same words'), leaving: list(str(), 'The same as the scene ends'),
  cleared: list(obj({ mark: str(), how: str('How the story lets it go: washed, changed, healed, repaired, returned') }), 'Marks this person had when last seen that are gone as this scene begins'),
  hair: str('Hair and make-up now'), carries: str('Accessories and important objects on them'), changes: str('What is different from their last appearance'), reason: str('Why the outfit is a different one. Empty if it is the same'),
};
const looksSchema = obj({ outfits: list(obj({ label: str('Such as new1'), ...outfitFields })), looks: list(obj(lookFields)) });
export interface LookAnswer { scene: string; character: string; outfit: string; day: number; strand: string; time: string; weather: string; activity: string; entering: string[]; leaving: string[]; cleared: SceneLook['cleared']; hair: string; carries: string; changes: string; reason: string }
interface LooksAnswer { outfits: (OutfitAnswer & { label: string })[]; looks: LookAnswer[] }

export const DESIGN_RULES = `- Build on the character records in the bible. Never make a second, contradictory version of someone.
- The book comes first. A feature it states has origin source, with the passage. A feature it supports has origin interpretation, with the passage. Everything else is a choice for the film, and is called one.
- A detail that contradicts the book is allowed only as a choice whose reason says what the book has and why the film departs from it.
- Keep it useful to production. Leave out what nobody needs.
- Clothes are owned and worn. The same outfit comes back where a real person would wear it. A new scene or a new day is not in itself a reason to change.
- What happens to clothes, skin and hair stays until the story gives a chance to change it. Use the same words for the same mark from scene to scene, because the app compares them.
- If a person's look would give away something the audience should not know yet, list it under withhold.
- Features and outfits marked as locked by the user stay as they are. Do not bring back a design the user turned down.
- Say nothing about parts of the story that are not supplied.`;
const CAST = () => `${EDITOR}\n\n${PANEL}\n\nDesign how people look in this film.\n\n${DESIGN_RULES}`;
const LOOKS = () => `${EDITOR}\n\n${PANEL}\n\nMap what every person wears and how they look, scene by scene, for one part of the film. Use existing outfits. Add one only when the story calls for a change of clothes.\n\n${DESIGN_RULES}\n\nIn film order, and within one strand, whatever is under leaving in a person's last scene is either still there under entering in the next, or is listed under cleared with how the story let it go. A scene that happens on an earlier day, or in a dream or a memory, follows its own strand.`;
learn('cast', () => [CAST(), castSchema]);
learn('looks', () => [LOOKS(), looksSchema]);

// ---------- Checks ----------

const refFaults = (p: Project, name: string, r: R) => r.filter((x) => !p.checkRef(x).verified).map((x) => `${name}: the words "${x.quote.slice(0, 80)}" are not in ${x.pid}.`);
function detailFaults(p: Project, who: string, d: D, inBook: boolean): string[] {
  const bad = refFaults(p, `${who}, ${d.feature}`, d.refs);
  if (d.origin !== 'choice' && !d.refs.length) bad.push(`${who}, ${d.feature}: this is said to come from the book, so quote the passage. If the book is silent, its origin is choice.`);
  if (inBook && d.origin === 'choice') bad.push(`${who}, ${d.feature}: a choice for the film does not belong under source.`);
  return bad;
}
export function profileFaults(p: Project, x: ProfileAnswer): string[] {
  const have = designOf(p, x.name);
  const scenes = new Set(p.plan?.scenes.map((s) => s.id));
  return [
    ...MUST.filter((f) => !x.film.some((d) => d.feature === f)).map((f) => `${x.name} has no ${f} under film.`),
    ...uniq(x.film.map((d) => d.feature)).filter((f) => x.film.filter((d) => d.feature === f).length > 1).map((f) => `${x.name} has ${f} twice under film.`),
    ...x.source.flatMap((d) => detailFaults(p, x.name, d, true)), ...x.film.flatMap((d) => detailFaults(p, x.name, d, false)),
    ...x.source.filter((s) => s.origin === 'source').flatMap((s) => x.film.filter((f) => f.feature === s.feature && f.origin === 'choice' && !f.why.trim()).map(() => `${x.name}, ${s.feature}: the book says something about it. Take it from there, or say why the film departs from it.`)),
    ...x.film.filter((f) => have?.rejected.some((r) => r.feature === f.feature && fold(r.value) === fold(f.value))).map((f) => `${x.name}, ${f.feature}: the user turned down "${f.value}".`),
    ...x.entries.filter((e) => !p.bible?.entries.some((y) => y.id === e)).map((e) => `${x.name}: there is no bible entry ${e}.`),
    ...(p.plan ? x.withhold.filter((w) => w.until && !scenes.has(w.until)).map((w) => `${x.name}: there is no scene ${w.until}.`) : []),
    ...x.withhold.filter((w) => !w.what.trim()).map(() => `${x.name}: say what is withheld.`),
  ];
}
export const outfitFaults = (p: Project, x: OutfitAnswer) => [
  ...(x.garments.length ? [] : [`"${x.name}" for ${x.character} has no garments.`]), ...(x.why.trim() ? [] : [`"${x.name}" for ${x.character}: say why they would wear it.`]),
  ...refFaults(p, `"${x.name}"`, x.refs), ...(x.origin !== 'choice' && !x.refs.length ? [`"${x.name}" for ${x.character} is said to come from the book, so quote the passage, or call it a choice.`] : []),
];

type Look = Pick<SceneLook, 'id' | 'scene' | 'character' | 'outfit' | 'day' | 'strand' | 'entering' | 'leaving' | 'cleared' | 'reason' | 'hair' | 'carries' | 'changes'>;
/** Follows each person through the film and reports everything that resets, jumps or is given away. */
export function followLooks(p: Project, looks: Look[], outfits: Pick<Outfit, 'id' | 'character' | 'name'>[]): { item: string; scene: string; character: string; text: string }[] {
  const out: ReturnType<typeof followLooks> = [];
  const order = (p.plan?.scenes ?? []).map((s) => s.id);
  const has = (all: string[], m: string) => all.some((x) => fold(x) === fold(m));
  for (const c of active(p.design)) {
    const mine = looks.filter((l) => l.character === c.id && order.includes(l.scene));
    const say = (l: Look, text: string) => out.push({ item: l.id, scene: l.scene, character: c.id, text: `${c.name} in ${l.scene}: ${text}` });
    for (const l of mine) {
      if (!outfits.some((o) => o.id === l.outfit && o.character === c.id)) say(l, `there is no outfit ${l.outfit} for this person.`);
      for (const w of c.withhold) {
        const early = !w.until || order.indexOf(l.scene) < order.indexOf(w.until);
        if (early && [...l.entering, ...l.leaving, l.hair, l.carries, l.changes].some((t) => fold(t).includes(fold(w.what)))) say(l, `it shows "${w.what}", which must not be seen ${w.until ? `before ${w.until}` : 'in this film'}.`);
      }
    }
    for (const strand of uniq(mine.map((l) => fold(l.strand) || 'main'))) {
      const line = mine.filter((l) => (fold(l.strand) || 'main') === strand).sort((a, b) => a.day - b.day || order.indexOf(a.scene) - order.indexOf(b.scene));
      line.forEach((l, i) => {
        const prev = line[i - 1];
        if (!prev) return;
        for (const m of prev.leaving) if (!has(l.entering, m) && !l.cleared.some((x) => fold(x.mark) === fold(m) && x.how.trim())) say(l, `"${m}" was there at the end of ${prev.scene} and is gone, with no reason given.`);
        if (l.outfit !== prev.outfit && !l.reason.trim()) say(l, `the outfit is different from ${prev.scene}, with no reason given.`);
      });
    }
  }
  return out;
}
export function lookFaults(p: Project): { item: string; text: string; area: AreaKey }[] {
  const d = p.design;
  if (!d) return [];
  const gaps = missingLooks(p).map(({ s, c }) => ({ item: '', area: 'appearance' as const, text: `${c.name} has no wardrobe record for ${s.id}.` }));
  return [...(d.looks.length ? gaps : []), ...followLooks(p, d.looks, d.outfits).map((x) => ({ item: x.item, area: 'appearance' as const, text: x.text }))];
}
export function missingLooks(p: Project): { s: PlanItem; c: CharacterDesign }[] {
  return p.design && p.plan ? p.plan.scenes.flatMap((s) => inScene(p, s).filter((c) => !p.design!.looks.some((l) => l.scene === s.id && l.character === c.id)).map((c) => ({ s, c }))) : [];
}
/** Wardrobe rests on the plan at first, and on the written scenes once all of them exist. */
export const written = (p: Project) => !!p.plan?.scenes.length && p.plan.scenes.every((s) => p.drafts.some((d) => d.sceneId === s.id));
export const markOf = (p: Project, scene: string): string => {
  const d = written(p) ? p.drafts.find((x) => x.sceneId === scene) : undefined;
  if (d) return `w${sha(stable(currentVersion(d).elements), 12)}`;
  const s = p.plan?.scenes.find((x) => x.id === scene);
  return s ? itemHash(s) : '';
};
export const staleLooks = (p: Project): SceneLook[] => (p.design?.looks ?? []).filter((l) => !l.locked && l.madeFrom !== markOf(p, l.scene));
/** Characters whose bible entries changed after they were designed. */
export const staleProfiles = (p: Project): CharacterDesign[] => active(p.design).filter((c) => c.madeFrom && Object.entries(basisOf(p, c.entries)).some(([k, v]) => c.madeFrom![k] !== v));
const basisOf = (p: Project, entries: string[]) => Object.fromEntries(entries.map((id) => { const e = p.bible?.entries.find((x) => x.id === id); return [id, e ? sha(stable([e.title, e.summary, e.details, e.filmChange?.approved ? e.filmChange.text : '']), 12) : 'gone']; }));

// ---------- Storing ----------

const toDetail = (p: Project, d: D): DesignDetail => ({ feature: d.feature, value: d.value, origin: d.origin !== 'choice' && !d.refs.some((r) => p.checkRef(r).verified) ? 'choice' : d.origin, refs: d.refs.map((r) => p.checkRef(r)), why: d.why });
/** Stores a profile. What the user locked is laid back over it, whatever the answer says. */
export function storeProfile(p: Project, x: ProfileAnswer, note: string, issues?: string[]): CharacterDesign {
  const d = p.design!;
  const old = designOf(p, x.name);
  const [name, ...aliases] = old ? [old.name, ...old.aliases] : namesOf(p, x.name);
  const locked = old?.film.filter((f) => f.locked) ?? [];
  const film = [...x.film.filter((f) => !locked.some((l) => l.feature === f.feature)).map((f) => toDetail(p, f)), ...locked].sort((a, b) => FEATURES.indexOf(a.feature) - FEATURES.indexOf(b.feature));
  const entries = uniq([...x.entries, ...(p.bible?.entries ?? []).filter((e) => e.section === 'characters' && [name, ...aliases].some((n) => fold(n) === fold(e.title))).map((e: BibleEntry) => e.id)]);
  const next: CharacterDesign = {
    id: old?.id ?? p.nextId('CH'), name, aliases, role: x.role, personality: x.personality, background: x.background, entries, source: x.source.map((f) => toDetail(p, f)), film, approach: x.approach, palette: x.palette, signature: x.signature, changes: x.changes,
    withhold: x.withhold, rejected: old?.rejected ?? [], ...(old?.approved ? { approved: old.approved } : {}), ...(old?.byUser ? { byUser: true } : {}), madeFrom: basisOf(p, entries), history: [...(old?.history ?? []), { at: now(), by: 'design', note, ...(issues?.length ? { issues } : {}) }], skills: usedSkills(p, 'design'),
  };
  if (old) d.characters[d.characters.indexOf(old)] = next; else d.characters.push(next);
  return next;
}
/** An outfit this person has already under the same name. Offered again, it is the same one and not a second. */
const outfitNamed = (p: Project, x: OutfitAnswer) => { const c = designOf(p, x.character); return p.design!.outfits.find((o) => o.character === c?.id && fold(o.name) === fold(x.name)); };
const sameClothes = (o: Outfit, x: OutfitAnswer) => o.garments.map((g) => fold(g.piece)).sort().join() === x.garments.map((g) => fold(g.piece)).sort().join();
export function storeOutfit(p: Project, x: OutfitAnswer, id: string, note: string, issues?: string[]): string {
  const d = p.design!;
  const old = d.outfits.find((o) => o.id === id);
  if (old?.locked) return old.id;
  const c = designOf(p, x.character);
  if (!c) throw new UserError(`${x.character} has no design.`);
  const next: Outfit = {
    id: old?.id ?? p.nextId('OF'), character: c.id, name: x.name, garments: x.garments, palette: x.palette, footwear: x.footwear, accessories: x.accessories, grooming: x.grooming, why: x.why, origin: x.origin, refs: x.refs.map((r) => p.checkRef(r)),
    ...(old?.approved ? { approved: old.approved } : {}), history: [...(old?.history ?? []), { at: now(), by: 'design', note, ...(issues?.length ? { issues } : {}) }],
  };
  if (old) d.outfits[d.outfits.indexOf(old)] = next; else d.outfits.push(next);
  return next.id;
}
export function storeLook(p: Project, x: LookAnswer): void {
  const d = p.design!;
  const c = designOf(p, x.character)!;
  const old = d.looks.find((l) => l.scene === x.scene && l.character === c.id);
  if (old?.locked) return;
  const next: SceneLook = {
    id: old?.id ?? p.nextId('LK'), scene: x.scene, character: c.id, outfit: x.outfit, day: Math.max(1, Math.round(x.day)), strand: x.strand.trim() || 'main', time: x.time, weather: x.weather, activity: x.activity, entering: x.entering, leaving: x.leaving, cleared: x.cleared,
    hair: x.hair, carries: x.carries, changes: x.changes, reason: x.reason, madeFrom: markOf(p, x.scene),
  };
  if (old) d.looks[d.looks.indexOf(old)] = next; else d.looks.push(next);
  sortLooks(p);
}
function sortLooks(p: Project) {
  const at = new Map(p.plan?.scenes.map((s, i) => [s.id, i]));
  p.design!.looks.sort((a, b) => (at.get(a.scene) ?? 1e6) - (at.get(b.scene) ?? 1e6) || a.character.localeCompare(b.character));
}

// ---------- Text for the agents ----------

const dt = (d: DesignDetail) => `${d.feature}: ${d.value} [${ORIGIN_LABEL[d.origin].toLowerCase()}${d.locked ? '; locked by the user' : ''}]${d.refs.length ? ` (${d.refs.map((r) => `${r.pid} "${r.quote}"`).join('; ')})` : ''}${d.origin !== 'source' && d.why ? ` because ${d.why}` : ''}`;
export const characterText = (c: CharacterDesign) => `${c.id} ${c.name}${c.aliases.length ? ` (${c.aliases.join(', ')})` : ''}, ${c.role}. ${c.personality} Background: ${c.background} In the book: ${c.source.map(dt).join('; ') || 'nothing about how they look'}. For the film: ${c.film.map(dt).join('; ')}. Wardrobe: ${c.approach} Palette: ${c.palette.join(', ')}. Known by: ${c.signature} Changes: ${c.changes}${c.withhold.length ? ` Not to be shown yet: ${c.withhold.map((w) => `${w.what}${w.until ? ` (before ${w.until})` : ''}`).join('; ')}.` : ''}${c.entries.length ? ` Bible: ${c.entries.join(', ')}.` : ''}`;
export const outfitText = (o: Outfit, who: string) => `${o.id} ${who}, "${o.name}" [${ORIGIN_LABEL[o.origin].toLowerCase()}]: ${o.garments.map((g) => `${g.piece}, ${g.description}`).join('; ')}. Footwear: ${o.footwear}. Accessories: ${o.accessories}. Palette: ${o.palette.join(', ')}. Grooming: ${o.grooming} Why: ${o.why}${o.refs.length ? ` (${o.refs.map((r) => `${r.pid} "${r.quote}"`).join('; ')})` : ''}`;
export const lookText = (l: SceneLook, who: string) => `${l.id} ${l.scene} ${who} wears ${l.outfit}, day ${l.day}${l.strand === 'main' ? '' : ` of "${l.strand}"`}, ${l.time}, ${l.weather}, ${l.activity}. Entering: ${l.entering.join(', ') || 'clean'}. Leaving: ${l.leaving.join(', ') || 'clean'}.${l.cleared.length ? ` Gone since last seen: ${l.cleared.map((x) => `${x.mark} (${x.how})`).join(', ')}.` : ''} Hair: ${l.hair}. Carries: ${l.carries || 'nothing'}.${l.changes ? ` Changed: ${l.changes}` : ''}${l.reason ? ` New clothes because: ${l.reason}` : ''}`;
export const nameOf = (d: Design | null, id: string) => d?.characters.find((c) => c.id === id)?.name ?? id;
export const designItems = (d: Design) => [...active(d).map(characterText), ...d.outfits.filter((o) => active(d).some((c) => c.id === o.character)).map((o) => outfitText(o, nameOf(d, o.character))), ...d.looks.map((l) => lookText(l, nameOf(d, l.character)))].join('\n');
/** For the other agents before there are scenes, and beside the plan: who looks how, in one line each. */
export const castText = (p: Project) => (p.design ? block('character_designs', active(p.design).map((c) => `${c.id} ${c.name}: ${c.film.slice(0, 6).map((f) => f.value).join('; ')}. Wardrobe: ${c.approach}${c.withhold.length ? ` Not to be shown yet: ${c.withhold.map((w) => w.what).join('; ')}.` : ''}`).join('\n')) : '');
/** For the writer of one scene. Only what an audience has to notice goes on the page. */
export function wardrobeFor(p: Project, scene: string): string {
  const d = p.design;
  // A record made from an earlier version of the scene would hold the writer to something that is no longer true.
  const old = new Set(staleLooks(p));
  const ls = d?.looks.filter((l) => l.scene === scene && !old.has(l)) ?? [];
  if (!d || !ls.length) return '';
  return `${block('how_people_look_in_this_scene', ls.map((l) => `${lookText(l, nameOf(d, l.character))} The outfit: ${d.outfits.find((o) => o.id === l.outfit)?.garments.map((g) => g.piece).join(', ') ?? ''}`).join('\n'))}\nKeep to it. Put on the page only what matters dramatically: a first impression, a change, a mark that means something. The rest is in the costume documents.`;
}

// ---------- Making them ----------

function material(ctx: Ctx) {
  const p = ctx.project;
  const people = (p.bible?.entries ?? []).filter((e) => ['characters', 'world', 'places', 'chronology', 'secrets', 'engine'].includes(e.section));
  return [
    { text: bookPart(ctx, p.records.notes.flatMap((n) => n.refs.map((r) => r.pid))), cache: true as const },
    { text: `${p.brief ? block('brief', briefText(p.brief)) : ''}\n${block('bible', people.map(entryText).join('\n'))}\n${researchText(p)}\n${decisionsText(p)}`, cache: true as const },
  ];
}

/** Profiles and first outfits for everyone who has none yet, or whose records have changed. */
export async function designCast(ctx: Ctx, again: string[] = [], guard: () => void = () => ctx.progress.check()): Promise<void> {
  const { project: p, progress } = ctx;
  if (!p.bible) throw new UserError('Build the story bible first.');
  p.design ??= { characters: [], outfits: [], looks: [], notes: [], builtAt: now() };
  const cast = castOf(p);
  // Nobody is deleted. Someone who is no longer in the film is set aside, and comes back if the plan brings them back.
  if (p.plan?.scenes.length) for (const c of p.design.characters) {
    const here = cast.some((x) => designOf(p, x.name) === c);
    if (here) delete c.absent; else c.absent = true;
  }
  const redo = [...staleProfiles(p).map((c) => c.id), ...again];
  const todo = [...missingCast(p), ...cast.filter((x) => { const c = designOf(p, x.name); return c && redo.includes(c.id); })];
  for (let i = 0; i < todo.length; i += 6) {
    const some = todo.slice(i, i + 6);
    guard();
    progress.step('Designing the characters', some.map((c) => c.name).join(', '), i, todo.length);
    const olds = some.map((c) => designOf(p, c.name)).filter((c) => !!c);
    const a = await ask<CastAnswer>(ctx, {
      stage: 'design', step: `cast:${fold(some[0].name).replace(/[^\p{L}\p{N}]+/gu, '-')}`, agent: 'design', label: `Character design: ${some.map((c) => c.name).join(', ')}`, system: CAST(), schema: castSchema, maxTokens: 32_000,
      parts: [
        ...material(ctx),
        { text: [
          `${roleText('design')}${methods(p, 'design')}`, studiesText(p, false),
          p.plan ? block('plan', p.plan.scenes.map((s) => `${s.id} ${s.heading}: ${s.whatHappens} With: ${s.characters.join(', ')}${s.design ? ` Looks: ${s.design}` : ''}`).join('\n')) : 'The film is not planned yet. These are preliminary designs, for the planning to work with.',
          active(p.design).length ? castText(p) : '',
          olds.length ? `${block('present_designs', olds.map((c) => `${characterText(c)}${c.rejected.length ? ` TURNED DOWN BY THE USER: ${c.rejected.map((r) => `${r.feature} "${r.value}" (${r.why})`).join('; ')}` : ''}\n${p.design!.outfits.filter((o) => o.character === c.id).map((o) => outfitText(o, c.name) + (o.locked ? ' [locked by the user]' : '')).join('\n')}`).join('\n'))}\nSomething these rest on has changed, or the user asked for them again. Change only what that calls for. Give outfits only for new ones.` : '',
          `Design these people now: ${some.map((c) => `${c.name}${c.aliases.length ? ` (also called ${c.aliases.join(', ')})` : ''}`).join('; ')}. Give each at least one outfit${olds.length ? ' unless they have one' : ''}. Where the text is silent on something a reader of the design would look for, "${notEstablished(p)}" is the honest answer for the book, and the film's design is a choice.`,
        ].filter(Boolean).join('\n\n') },
      ],
      check: (v) => [
        ...some.filter((c) => !v.characters.some((x) => namesOf(p, x.name).some((n) => fold(n) === fold(c.name)))).map((c) => `${c.name} is missing.`),
        ...v.characters.filter((x) => !some.some((c) => namesOf(p, x.name).some((n) => fold(n) === fold(c.name)))).map((x) => `${x.name} was not asked for.`),
        ...v.characters.flatMap((x) => [...profileFaults(p, x), ...x.outfits.flatMap((o) => outfitFaults(p, { ...o, character: x.name })), ...(x.outfits.length || p.design!.outfits.some((o) => o.character === designOf(p, x.name)?.id) ? [] : [`${x.name} needs at least one outfit.`])]),
      ],
    });
    for (const x of a.characters) {
      const had = !!designOf(p, x.name);
      const c = storeProfile(p, x, had ? 'Brought up to date.' : p.plan ? 'Designed.' : 'Preliminary design.');
      const mine = p.design.outfits.filter((o) => o.character === c.id);
      for (const o of x.outfits) storeOutfit(p, { ...o, character: c.name }, mine.find((y) => fold(y.name) === fold(o.name))?.id ?? '', 'Designed.');
    }
    p.design.builtAt = now();
    finish(ctx, 'design');
    await p.save('design', 'checkpoints', 'requests');
  }
  await p.save('design');
}

/** Scene by scene: what everyone wears and what state it is in. Only scenes that have none, or have changed, are asked about. */
export async function mapLooks(ctx: Ctx, guard: () => void = () => ctx.progress.check()): Promise<void> {
  const { project: p, progress } = ctx;
  const d = p.design;
  const plan = p.plan;
  if (!d || !plan) throw new UserError('Plan the film and design the characters first.');
  // Records of scenes and people that are gone go with them.
  d.looks = d.looks.filter((l) => plan.scenes.some((s) => s.id === l.scene && inScene(p, s).some((c) => c.id === l.character)));
  const need = new Set([...staleLooks(p).map((l) => l.scene), ...missingLooks(p).map((x) => x.s.id)]);
  if (!need.size) { await p.save('design'); return; }
  // Sequences keep a request to a size one agent can follow. The last state of everyone goes along.
  const groups = uniq(plan.scenes.map((s) => s.sequence)).map((q) => ({ q, scenes: plan.scenes.filter((s) => s.sequence === q && inScene(p, s).length) })).filter((g) => g.scenes.some((s) => need.has(s.id)));
  for (const [i, g] of groups.entries()) {
    const asked = g.scenes.filter((s) => need.has(s.id));
    guard();
    const ids = new Set(asked.map((s) => s.id));
    progress.step('Following wardrobe through the scenes', `${asked[0].id}${asked.length > 1 ? ` to ${asked.at(-1)!.id}` : ''}`, i, groups.length);
    const cast = uniq(asked.flatMap((s) => inScene(p, s)));
    const have = d.looks.filter((l) => cast.some((c) => c.id === l.character));
    const locked = (s: string, c: string) => d.looks.some((l) => l.scene === s && l.character === c && l.locked);
    const wants = asked.flatMap((s) => inScene(p, s).filter((c) => !locked(s.id, c.id)).map((c) => ({ s, c })));
    const text = (s: PlanItem) => { const w = written(p) ? p.drafts.find((x) => x.sceneId === s.id) : undefined; return w ? `${s.id}, as written:\n${sceneText(currentVersion(w).elements)}` : itemText(s); };
    const merged = (v: LooksAnswer) => {
      const known = new Map(v.outfits.map((o) => [o.label, outfitNamed(p, o)?.id ?? o.label]));
      const outfits = [...d.outfits, ...v.outfits.map((o) => ({ id: known.get(o.label)!, character: designOf(p, o.character)?.id ?? '', name: o.name }))];
      const fresh = v.looks.map((l) => ({ ...l, outfit: known.get(l.outfit) ?? l.outfit, id: l.scene, character: designOf(p, l.character)?.id ?? '' }));
      return followLooks(p, [...d.looks.filter((l) => !fresh.some((f) => f.scene === l.scene && f.character === l.character)), ...fresh], outfits).filter((f) => ids.has(f.scene));
    };
    const a = wants.length ? await ask<LooksAnswer>(ctx, {
      stage: 'design', step: `looks:${g.q}`, agent: 'design', label: `Wardrobe: ${asked.map((s) => s.id).join(', ').slice(0, 80)}`, system: LOOKS(), schema: looksSchema, maxTokens: 32_000,
      parts: [
        ...material(ctx),
        { text: `${roleText('design')}${methods(p, 'design')}\n\n${block('characters', cast.map(characterText).join('\n'))}\n${block('outfits', d.outfits.filter((o) => cast.some((c) => c.id === o.character)).map((o) => outfitText(o, nameOf(d, o.character))).join('\n'))}\n${block('all_scenes_in_order', plan.scenes.map((s) => `${s.id} ${s.heading}`).join('\n'))}\n${block('wardrobe_so_far', have.map((l) => `${lookText(l, nameOf(d, l.character))}${l.locked ? ' [locked by the user]' : ''}`).join('\n'))}\n\n${block('scenes', asked.map(text).join('\n\n'))}\n\nGive one entry for each of these: ${wants.map((x) => `${x.s.id} ${x.c.name}`).join('; ')}.${have.some((l) => ids.has(l.scene)) ? ' Some are recorded already, from the plan or from an earlier version. Keep what still holds, word for word, and correct what the scene now shows differently.' : ''}` },
      ],
      check: (v) => [
        ...wants.filter((w) => !v.looks.some((l) => l.scene === w.s.id && designOf(p, l.character) === w.c)).map((w) => `There is no entry for ${w.c.name} in ${w.s.id}.`),
        ...v.looks.filter((l) => !wants.some((w) => l.scene === w.s.id && designOf(p, l.character) === w.c)).map((l) => `${l.character} in ${l.scene} was not asked for.`),
        ...v.outfits.flatMap((o) => [...(designOf(p, o.character) ? [] : [`There is no character ${o.character}.`]), ...outfitFaults(p, o), ...((x) => (x && !sameClothes(x, o) ? [`${o.character} already has "${x.name}" (${x.id}) with other clothes. Use ${x.id}, or give the new outfit its own name.`] : []))(outfitNamed(p, o))]),
        ...merged(v).map((f) => f.text),
      ],
    }) : { outfits: [], looks: [] };
    const made = new Map(a.outfits.map((o) => [o.label, outfitNamed(p, o)?.id ?? storeOutfit(p, o, '', 'Added for a change of clothes.')]));
    for (const l of a.looks) storeLook(p, { ...l, outfit: made.get(l.outfit) ?? l.outfit });
    // A locked record stays, and is known to have been seen beside the scene as it is.
    finish(ctx, `looks:${g.q}`);
    await p.save('design', 'checkpoints', 'requests');
  }
}
