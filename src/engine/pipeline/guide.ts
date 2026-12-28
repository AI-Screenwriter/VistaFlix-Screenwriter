import type { AgentKey, AgentIssue, Guide, GuideLine, GuideSection, PlanItem, ScriptElement } from '../../shared/types';
import { GUIDE_TERMS, HEARD_LABEL } from '../../shared/labels';
import { openQuestions, presentRevision, consensus } from '../agents/state';
import { roleText } from '../agents/roles';
import { note } from '../agents/ledger';
import { ask, type Ctx } from '../ai/ask';
import { block, EDITOR, learn } from '../ai/prompts';
import { list, num, obj, oneOf, str } from '../ai/schema';
import { finish } from '../checkpoints';
import type { Project } from '../project';
import { currentScript, currentVersion, scriptStats } from '../screenplay/script';
import { cueName } from '../screenplay/validate';
import { methods } from '../skills/library';
import { fold, now, sha, stable, tokens, uniq, UserError, words } from '../util';
import { designOf, nameOf } from './design';

/**
 * The same screenplay in plain words, for the people who edit the film. The app copies everything that has to be
 * exact: scene ids, spoken words, outfits and marks. An agent only explains, and can never change what it explains.
 */
const NUM = list(num(), 'Numbers of the parts of the scene it restates');
export const guideFields = {
  goal: str('The dramatic purpose, in one or two short sentences'),
  show: list(obj({ text: str('What the viewer must see: the place, the people and the important things'), from: NUM }), 'One thing in each'),
  actions: list(obj({ text: str('One clear physical step'), from: NUM }), 'In the order they happen'),
  delivery: list(obj({ line: num('Number of the spoken line'), text: str('Emotion, pause, stress or timing') }), 'Only for lines that need it'),
  sound: list(obj({ what: str('What we hear'), kind: oneOf(['effect', 'background', 'music']), starts: str('When it starts'), stops: str('When it stops, or that it goes on into the next scene'), from: NUM })),
  editing: list(str('Transition, visual focus, or something important about timing')),
  continuity: list(obj({ who: str('A person, object or place'), note: str('What must stay the same, or what has changed') }), 'Only what the wardrobe records do not say'),
};
export const guideEntry = obj({ scene: str(), ...guideFields, unclear: list(obj({ part: num(), question: str() }), 'Parts you cannot explain without making something up. Usually empty') });
const schema = obj({ scenes: list(guideEntry) });
type From = { text: string; from: number[] };
export interface GuideFields { goal: string; show: From[]; actions: From[]; delivery: { line: number; text: string }[]; sound: GuideSection['sound']; editing: string[]; continuity: { who: string; note: string }[] }
export interface GuideAnswer extends GuideFields { scene: string; unclear: { part: number; question: string }[] }

export const GUIDE_RULES = `You explain approved screenplay scenes to video editors who have never seen a screenplay, and who may read English as a second language. After one careful reading they have to know what to show, who acts, who speaks, what to hear, how lines are spoken, what happens next, and what must stay the same.

How to write:
- Use everyday words that a ten year old would know, and short sentences. One step in each sentence. Stay professional. Never sound childish.
- Name people and things. Do not write "he" or "it" where a reader could wonder who or what.
- Say what can be seen or heard. Write "The car engine stops.", not "The engine dies." Write "Her smile slowly fades.", not "Her confidence collapses."
- Do not leave a figure of speech or a screenwriting term unexplained. Do not use abbreviations such as INT., EXT., O.S., V.O., SFX or POV. The app explains those itself.
- Do not repeat yourself and do not add empty reminders. If a part needs nothing, leave it empty. The app then writes "None required".

What to keep:
- Explain the approved scene and add nothing to it. Do not invent actions, feelings, sounds, shots or reasons to make it simpler.
- Every part of the scene that shows or tells something has to be covered. Put the numbers of the parts under from.
- Do not write out or reword what people say. The app copies the exact words. If a line is hard to understand, explain it under delivery, and keep any hidden or double meaning: say that it is there.
- What the scene leaves open stays open. Say that it is not explained, and that this is on purpose.
- Say when a voice is heard and the person is not seen. Say when time jumps, or when something is a memory or imagined, unless the film means to mislead the viewer. If it does, say what the viewer should believe at this point.
- If you cannot explain a part without making something up, list it under unclear.`;
const WRITE = () => `${EDITOR}\n\n${GUIDE_RULES}\n\nThe screenplay is approved and cannot change here. Each scene is given as numbered parts, with its spoken lines numbered as well.`;
learn('guide', () => [WRITE(), schema]);

// ---------- What the app copies ----------

export const guideId = (scene: string) => `EG-${scene}`;
const heardOf = (cue: string): GuideLine['heard'] => (/\(\s*V\.?\s*O/i.test(cue) ? 'voice-over' : /\(\s*O\.?\s*[SC]\b/i.test(cue) ? 'off-screen' : /\((?:[^)]*\b(?:FILTERED|PHONE|RADIO|TV|TELEVISION|INTERCOM|RECORDING|SPEAKER)\b)/i.test(cue) ? 'device' : 'on-screen');
/** Every spoken line, word for word, with the part of the scene it is. */
export function linesOf(els: ScriptElement[]): (GuideLine & { part: number; hint: string })[] {
  const out: ReturnType<typeof linesOf> = [];
  let cue = '';
  let hint = '';
  els.forEach((e, i) => {
    if (e.type === 'character') { cue = e.text; hint = ''; }
    else if (e.type === 'parenthetical') hint = e.text.replace(/^\(|\)$/g, '');
    else if (e.type === 'dialogue') { out.push({ n: out.length + 1, speaker: cueName(cue), heard: heardOf(cue), text: e.text, delivery: '', part: i + 1, hint }); hint = ''; }
  });
  return out;
}
export function placeOf(heading: string): { place: string; time: string } {
  const m = /^\s*(INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|I\/E|INT|EXT)[.\s]+(.*)$/i.exec(heading) ?? ['', '', heading];
  const kind = m[1].toUpperCase();
  const [place, ...rest] = m[2].split(/\s+[-–—]+\s+/);
  const time = rest.length ? rest.pop()! : '';
  const where = [place, ...rest].join(', ').toLowerCase().replace(/(^|[\s,'(])\p{L}/gu, (c) => c.toUpperCase());
  const inside = /\/|I\/E/.test(kind) ? 'Inside and outside' : kind.startsWith('EXT') ? 'Outside' : kind ? 'Inside' : '';
  return { place: [inside, where].filter(Boolean).join(': '), time: time ? time[0].toUpperCase() + time.slice(1).toLowerCase() : 'Not stated' };
}
function dayOf(p: Project, scene: string): string {
  const days = uniq((p.design?.looks ?? []).filter((l) => l.scene === scene).map((l) => `${l.strand === 'main' ? 'Story day' : `${l.strand}, day`} ${l.day}`));
  const gone = p.drafts.find((d) => d.sceneId === scene)?.continuity.timeElapsed.trim();
  const first = p.approvedPlan?.scenes[0]?.id === scene;
  return [days.join(' and ') || 'Story day not stated', first ? 'First scene' : gone ? `Time since the scene before: ${gone}` : ''].filter(Boolean).join('. ');
}
/** What each person wears and what is on them, from the approved wardrobe records. */
function wardrobeNotes(p: Project, scene: string): GuideSection['continuity'] {
  return (p.design?.looks ?? []).filter((l) => l.scene === scene).map((l) => {
    const o = p.design!.outfits.find((x) => x.id === l.outfit);
    return {
      who: nameOf(p.design, l.character), outfit: l.outfit,
      note: [`Wears "${o?.name ?? l.outfit}"${o ? `: ${o.garments.map((g) => g.piece).join(', ')}` : ''}.`, l.hair ? `Hair and make-up: ${l.hair.replace(/\.$/, '')}.` : '', l.carries ? `Carries: ${l.carries.replace(/\.$/, '')}.` : '',
        `At the start: ${l.entering.join(', ') || 'no marks or damage'}.`, l.leaving.join('|') === l.entering.join('|') ? 'Nothing changes by the end.' : `At the end: ${l.leaving.join(', ') || 'no marks or damage'}.`, ...l.cleared.map((x) => `No longer there: ${x.mark} (${x.how}).`)].filter(Boolean).join(' '),
    };
  });
}
/** A fingerprint of what a section explains. When it differs, the section is out of date. */
export function guideMark(p: Project, scene: string): string {
  const d = p.drafts.find((x) => x.sceneId === scene);
  return d ? sha(stable([currentVersion(d).elements, wardrobeNotes(p, scene), dayOf(p, scene)]), 16) : '';
}
const filmScenes = (p: Project): PlanItem[] => (p.approvedPlan?.scenes ?? []).filter((s) => p.drafts.some((d) => d.sceneId === s.id));
const sectionOf = (p: Project, scene: string) => p.guide?.sections.find((s) => s.scene === scene);
/** Scenes with no section, or one that explains something older. */
export const staleGuide = (p: Project): string[] => (p.guide ? filmScenes(p).filter((s) => sectionOf(p, s.id)?.madeFrom !== guideMark(p, s.id)).map((s) => guideId(s.id)) : []);

/** Puts the copied parts into a section. The words people say always come from here. */
function copied(p: Project, scene: string, delivery: { line: number; text: string }[], notes: GuideSection['continuity']): Pick<GuideSection, 'place' | 'time' | 'day' | 'characters' | 'seconds' | 'lines' | 'continuity' | 'version'> {
  const d = p.drafts.find((x) => x.sceneId === scene)!;
  const els = currentVersion(d).elements;
  const plan = p.approvedPlan?.scenes.find((s) => s.id === scene);
  const lines = linesOf(els);
  const heads = els.filter((e) => e.type === 'scene_heading').map((e) => placeOf(e.text));
  const seen = uniq([...(p.design?.looks ?? []).filter((l) => l.scene === scene).map((l) => nameOf(p.design, l.character)), ...(plan?.characters ?? []).map((n) => designOf(p, n)?.name ?? n)]);
  const heard = uniq(lines.map((l) => l.speaker)).filter((n) => !seen.some((x) => fold(x) === fold(designOf(p, n)?.name ?? n)));
  const st = scriptStats(currentScript(p)).scenePages.find((x) => x.sceneId === scene);
  return {
    place: uniq(heads.map((h) => h.place)).join('. Then '), time: uniq(heads.map((h) => h.time)).join(', then '), day: dayOf(p, scene), characters: [...seen, ...heard], seconds: Math.round((st?.eighths ?? 1) * 7.5), version: d.current,
    lines: lines.map(({ part: _p, hint: _h, ...l }) => ({ ...l, delivery: delivery.find((x) => x.line === l.n)?.text.trim() ?? '' })),
    continuity: [...wardrobeNotes(p, scene), ...notes],
  };
}
export function storeSection(p: Project, scene: string, x: GuideFields, by: AgentKey | 'user', noteText: string, issues?: string[]): GuideSection {
  const g = (p.guide ??= { sections: [], builtAt: now() } satisfies Guide);
  const old = sectionOf(p, scene);
  const lines = linesOf(currentVersion(p.drafts.find((d) => d.sceneId === scene)!).elements);
  const next: GuideSection = {
    id: guideId(scene), scene, goal: x.goal.trim(), show: x.show, sound: x.sound, editing: x.editing.filter((y) => y.trim()),
    // Where an action falls between the spoken lines follows from the parts it restates.
    actions: x.actions.map((a) => ({ text: a.text, from: a.from, after: a.from.length ? lines.filter((l) => l.part < Math.min(...a.from)).length : 0 })),
    ...copied(p, scene, x.delivery, x.continuity.map(({ who, note }) => ({ who, note }))),
    madeFrom: guideMark(p, scene), ...(old?.locked ? { locked: true } : {}), ...(old?.byUser || by === 'user' ? { byUser: true } : {}), history: [...(old?.history ?? []), { at: now(), by, note: noteText, ...(issues?.length ? { issues } : {}) }],
  };
  const order = filmScenes(p).map((s) => s.id);
  g.sections = [...g.sections.filter((s) => s.scene !== scene), next].filter((s) => order.includes(s.scene)).sort((a, b) => order.indexOf(a.scene) - order.indexOf(b.scene));
  return next;
}
/** The parts of a section that someone wrote, apart from what the app copied. */
export const fieldsOf = (s: GuideSection): GuideFields => ({
  goal: s.goal, show: s.show, actions: s.actions.map(({ text, from }) => ({ text, from })), delivery: s.lines.filter((l) => l.delivery).map((l) => ({ line: l.n, text: l.delivery })), sound: s.sound, editing: s.editing, continuity: s.continuity.filter((c) => !c.outfit).map(({ who, note }) => ({ who, note })),
});

// ---------- Checks ----------

const JARGON = /\b(?:INT|EXT)\.|\bO\.\s?[SC]\.|\bV\.\s?O\.|\b(?:SFX|VFX|POV|MOS|ECU|CU|OTS|CGI|ADR|B-?ROLL)\b|\b(?:L|J)-cut\b|\b(?:diegetic|foley|smash cut|match cut|rack focus|dolly|intercut|CONT'?D)\b/i;
const textsOf = (x: GuideFields) => [x.goal, ...x.show.map((y) => y.text), ...x.actions.map((y) => y.text), ...x.delivery.map((y) => y.text), ...x.sound.flatMap((y) => [y.what, y.starts, y.stops]), ...x.editing, ...x.continuity.flatMap((y) => [y.who, y.note])];
/** What the app can check for itself: nothing lost, nothing added that it can recognize, no terms, no reworded speech. */
export function guideProblems(p: Project, scene: string, x: GuideFields): string[] {
  const d = p.drafts.find((y) => y.sceneId === scene);
  if (!d) return [`There is no written scene ${scene}.`];
  const els = currentVersion(d).elements;
  const lines = linesOf(els);
  const say = (t: string) => `${scene}: ${t}`;
  const page = fold(els.map((e) => e.text).join(' '));
  const all = textsOf(x);
  const told = new Set([...x.show, ...x.actions, ...x.sound].flatMap((y) => y.from));
  const out: string[] = [];
  if (!x.goal.trim()) out.push('the scene goal is empty.');
  els.forEach((e, i) => { if (e.type === 'action' && !told.has(i + 1)) out.push(`part ${i + 1} ("${e.text.slice(0, 60)}") is not covered by anything under show, actions or sound.`); });
  for (const y of [...x.show, ...x.actions, ...x.sound]) for (const n of y.from) if (!els[n - 1]) out.push(`there is no part ${n}.`);
  for (const y of x.actions) if (!y.from.length) out.push(`"${y.text.slice(0, 60)}" names no part of the scene. An action that the scene does not have may not be added.`);
  const at = x.actions.filter((y) => y.from.length).map((y) => Math.min(...y.from));
  if (at.some((n, i) => i > 0 && n < at[i - 1])) out.push('the actions are not in the order of the scene.');
  for (const y of x.delivery) if (!lines.some((l) => l.n === y.line)) out.push(`there is no spoken line ${y.line}.`);
  for (const l of lines) if (l.hint && !x.delivery.some((y) => y.line === l.n && y.text.trim())) out.push(`line ${l.n} has the direction "${l.hint}". Explain it under delivery.`);
  for (const t of all) {
    const j = JARGON.exec(t);
    if (j) out.push(`"${t.slice(0, 60)}" uses "${j[0]}". Say it in plain words.`);
    for (const q of t.matchAll(/["“]([^"”]{12,})["”]/g)) if (!page.includes(fold(q[1]).replace(/[.,!?]+$/, ''))) out.push(`"${q[1].slice(0, 60)}" is in quotation marks but is not in the scene. Never reword what is said.`);
    for (const o of t.matchAll(/\bOF\d{3}\b/g)) if (!p.design?.looks.some((l) => l.scene === scene && l.outfit === o[0])) out.push(`${o[0]} is not worn in this scene.`);
  }
  for (const y of x.sound) if (!y.starts.trim() || !y.stops.trim()) out.push(`the sound "${y.what.slice(0, 40)}" needs a start and a stop.`);
  // A person of the book who is nowhere in the scene has no business in its instructions.
  const here = fold([page, ...(p.approvedPlan?.scenes.find((s) => s.id === scene)?.characters ?? [])].join(' '));
  for (const c of p.records.characters) {
    if (![c.name, ...c.aliases].some((n) => here.includes(fold(n))) && [...x.show, ...x.actions].some((y) => new RegExp(`(^|[^\\p{L}])${fold(c.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'u').test(fold(y.text)))) out.push(`${c.name} is not in this scene.`);
  }
  return uniq(out).map(say);
}
/** The present guide against the present screenplay. Speech that is not word for word the same can only come from outside. */
export function guideFaults(p: Project): { item: string; text: string }[] {
  if (!p.guide) return [];
  const old = new Set(staleGuide(p));
  return p.guide.sections.filter((s) => !old.has(s.id)).flatMap((s) => {
    const d = p.drafts.find((x) => x.sceneId === s.scene);
    const real = d ? linesOf(currentVersion(d).elements) : [];
    const same = real.length === s.lines.length && real.every((l, i) => l.text === s.lines[i].text && l.speaker === s.lines[i].speaker && l.heard === s.lines[i].heard);
    return [...(same ? [] : [{ item: s.id, text: `${s.scene}: the spoken lines are not the ones in the screenplay.` }]), ...(s.locked ? [] : guideProblems(p, s.scene, fieldsOf(s)).map((text) => ({ item: s.id, text })))];
  });
}

// ---------- How easy it is to read. An aid, and never proof. ----------

const syllables = (w: string) => Math.max(1, (w.toLowerCase().replace(/[^a-z]/g, '').replace(/(?:[^laeiouy]es|[^td]ed|[^laeiouy]e)$/, (x) => x[0]).match(/[aeiouy]{1,2}/g) ?? []).length);
const sentences = (t: string) => t.split(/(?<=[.!?])\s+/).filter((s) => words(s) > 0);
const proseOf = (s: GuideSection) => { const x = fieldsOf(s); return [x.goal, ...x.show.map((y) => y.text), ...x.actions.map((y) => y.text), ...x.delivery.map((y) => y.text), ...x.editing, ...x.continuity.map((y) => y.note)]; };
/** Sentences an editor may stumble over. */
export const hardSentences = (s: GuideSection): string[] => proseOf(s).flatMap(sentences).filter((t) => words(t) > 22);
/** School grade by the Flesch-Kincaid formula, for the instructions only. What people say is not counted. */
export function guideGrade(p: Project): number | null {
  const all = (p.guide?.sections ?? []).flatMap((s) => proseOf(s).flatMap(sentences));
  const w = all.flatMap((t) => t.match(/\S*\p{L}\S*/gu) ?? []);
  return all.length && w.length ? Math.max(0, Math.round((0.39 * (w.length / all.length) + 11.8 * (w.reduce((n, x) => n + syllables(x), 0) / w.length) - 15.59) * 10) / 10) : null;
}

// ---------- Text for the agents ----------

/** A scene as its writer and its reviewers see it: numbered parts and numbered lines. */
export function numbered(p: Project, scene: string): string {
  const els = currentVersion(p.drafts.find((d) => d.sceneId === scene)!).elements;
  const lines = linesOf(els);
  return els.map((e, i) => { const l = lines.find((x) => x.part === i + 1); return `${i + 1} [${e.type.replace('_', ' ')}${l ? `, line ${l.n}` : ''}] ${e.text}`; }).join('\n');
}
export const sceneClock = (s: number) => (s < 60 ? `about ${Math.max(5, Math.round(s / 5) * 5)} seconds` : `about ${Math.floor(s / 60)} min${s % 60 >= 15 ? ` ${Math.round((s % 60) / 15) * 15} sec` : ''}`.replace(' 60 sec', ' 45 sec'));
export function sectionText(s: GuideSection): string {
  const none = 'None required';
  return [
    `${s.id} explains ${s.scene}, version ${s.version}. Place: ${s.place}. Time: ${s.time}. ${s.day}. With: ${s.characters.join(', ')}. Length: ${sceneClock(s.seconds)}.`,
    `Goal: ${s.goal}`, `Show: ${s.show.map((x) => x.text).join(' | ') || none}`,
    `In order: ${flow(s).map((x) => (x.kind === 'action' ? `(action) ${x.text}` : `(line ${x.line.n}) ${x.line.speaker}${HEARD_LABEL[x.line.heard] ? `, ${HEARD_LABEL[x.line.heard].toLowerCase()}` : ''}: "${x.line.text}"${x.line.delivery ? ` Delivery: ${x.line.delivery}` : ''}`)).join(' | ')}`,
    `Sound: ${s.sound.map((x) => `${x.what} (${x.kind}; starts: ${x.starts}; stops: ${x.stops})`).join(' | ') || none}`, `Editing: ${s.editing.join(' | ') || none}`,
    `Continuity: ${s.continuity.map((c) => `${c.who}${c.outfit ? ` [${c.outfit}]` : ''}: ${c.note}`).join(' | ') || none}`,
  ].join('\n');
}
/** Actions and spoken lines as they follow each other on screen. */
export function flow(s: GuideSection): ({ kind: 'action'; text: string; n: number } | { kind: 'line'; line: GuideLine })[] {
  const out: ReturnType<typeof flow> = [];
  let k = 0;
  for (let n = 0; n <= s.lines.length; n++) {
    if (n) out.push({ kind: 'line', line: s.lines[n - 1] });
    for (const a of s.actions.filter((x) => x.after === n)) out.push({ kind: 'action', text: a.text, n: ++k });
  }
  return out;
}
export const guideBeside = (p: Project) => [
  block('approved_screenplay', filmScenes(p).map((s) => `[${s.id}]\n${numbered(p, s.id)}`).join('\n\n')),
  block('words_the_app_explains', GUIDE_TERMS.map(([a, b]) => `${a} = ${b}`).join('\n')),
  p.guide?.sections.some((s) => hardSentences(s).length) ? block('long_sentences_counted_by_the_app', p.guide.sections.flatMap((s) => hardSentences(s).map((t) => `${s.id}: ${t}`)).join('\n')) : '',
].filter(Boolean).join('\n');

// ---------- Making it ----------

/** The guide explains an approved screenplay and nothing else. */
export function guideBlocked(p: Project): string[] {
  if (!p.drafts.length || !p.approvedPlan) return ['There is no screenplay yet.'];
  return consensus(p).approved ? [] : ['The screenplay is not approved by all six agents. The Editor Guide explains an approved screenplay only.'];
}

/** Writes the sections that are missing or out of date, and no others. */
export async function buildGuide(ctx: Ctx, again: string[] = [], guard: () => void = () => ctx.progress.check()): Promise<void> {
  const { project: p, progress } = ctx;
  const stop = guideBlocked(p);
  if (stop.length) throw new UserError(stop[0]);
  p.guide ??= { sections: [], builtAt: now() };
  const film = filmScenes(p);
  p.guide.sections = p.guide.sections.filter((s) => film.some((x) => x.id === s.scene));
  const old = new Set([...staleGuide(p), ...again.map(guideId)]);
  const need = film.filter((s) => old.has(guideId(s.id)));
  // What the user locked is not rewritten behind their back. They decide, once for each change.
  for (const s of need.map((x) => sectionOf(p, x.id)).filter((x) => x?.locked)) {
    if (!openQuestions(p, 'guide').some((q) => q.section === s!.id)) p.agents.questions.push({
      id: p.nextId('D'), stage: 'guide', kind: 'change', section: s!.id, entries: [s!.id], question: `You locked the guide for ${s!.scene}, and the approved scene has changed. What should happen to your text?`, why: `It was written for version ${s!.version} of the scene. Spoken lines and wardrobe are always taken from the present scene.`, raisedBy: ['cinema'], scenes: [s!.scene], refs: [],
      options: [{ label: 'Bring it up to date', consequence: 'The agents rewrite this section from the present scene. Your text stays in its history.' }, { label: 'Keep my text', consequence: 'Your instructions stay as they are. You answer for their matching the scene.' }], recommended: 0, issues: [], at: now(), earlier: [],
    });
  }
  const todo = need.filter((s) => !sectionOf(p, s.id)?.locked);
  const groups: PlanItem[][] = [];
  for (const s of todo) {
    const g = groups.at(-1);
    if (g && g.length < 6 && g.reduce((n, x) => n + tokens(numbered(p, x.id)), 0) + tokens(numbered(p, s.id)) < 9000) g.push(s); else groups.push([s]);
  }
  const outline = film.map((s) => `${s.id} ${s.heading}: ${s.whatHappens}`).join('\n');
  for (const [i, g] of groups.entries()) {
    guard();
    progress.step('Writing the Editor Guide', g.length > 1 ? `${g[0].id} to ${g.at(-1)!.id}` : g[0].id, i, groups.length);
    const step = `guide:${g[0].id}`;
    const a = await ask<{ scenes: GuideAnswer[] }>(ctx, {
      stage: 'guide', step, agent: 'cinema', label: `Editor Guide: ${g.map((s) => s.id).join(', ')}`, system: WRITE(), schema, maxTokens: 32_000,
      parts: [
        { text: `${block('the_film_in_order', outline)}\n${block('people', (p.design?.characters ?? []).filter((c) => !c.absent).map((c) => `${c.name}: ${c.role}. Known by: ${c.signature}`).join('\n'))}`, cache: true },
        { text: `${roleText('cinema')}${methods(p, 'cinema')}\n\n${g.map((s) => {
          const c = p.drafts.find((d) => d.sceneId === s.id)!;
          const had = sectionOf(p, s.id);
          return `[${s.id}]\n${block('scene', numbered(p, s.id))}\n${block('purpose', `${s.dramaticPurpose} ${s.emotionalPurpose}`)}\n${block('continuity_records', [...wardrobeNotes(p, s.id).map((x) => `${x.who}: ${x.note}`), ...c.continuity.changes.map((x) => `${x.subject}: ${x.change}`), dayOf(p, s.id)].join('\n'))}\n${block('sound_and_props_noted_for_production', [...c.companion.sound, ...c.companion.props].join('\n'))}${had ? `\n${block('present_guide', sectionText(had))}\nThe scene has changed since. Keep what still holds, word for word, and change only what does not.` : ''}`;
        }).join('\n\n')}\n\nThe production notes are suggestions that came with a draft. Use one only if the scene itself supports it. Explain ${g.map((s) => s.id).join(', ')} now, with one entry for each.` },
      ],
      check: (v) => [
        ...g.filter((s) => v.scenes.filter((x) => x.scene === s.id).length !== 1).map((s) => `Give exactly one entry for ${s.id}.`),
        ...v.scenes.filter((x) => !g.some((s) => s.id === x.scene)).map((x) => `${x.scene} was not asked for.`),
        ...v.scenes.filter((x) => g.some((s) => s.id === x.scene)).flatMap((x) => guideProblems(p, x.scene, x)),
      ],
    });
    const rev = presentRevision(p)?.id ?? '';
    for (const x of a.scenes) {
      const had = !!sectionOf(p, x.scene);
      storeSection(p, x.scene, x, 'cinema', had ? 'Brought up to date with the scene.' : 'Written from the approved scene.');
      // What cannot be explained honestly is a fault of the scene. The agents settle it there, not here.
      const els = currentVersion(p.drafts.find((d) => d.sceneId === x.scene)!).elements;
      for (const u of x.unclear.filter((y) => els[y.part - 1])) {
        const quote = els[u.part - 1].text;
        if (p.agents.issues.some((y) => !y.artifact && y.scenes.includes(x.scene) && y.evidence.some((e) => e.quote === quote))) continue;
        const issue: AgentIssue = {
          id: p.nextId('A'), agent: 'cinema', revision: rev, area: 'filmability', severity: 'major', title: 'An editor cannot tell what to show', problem: u.question, effect: 'The Editor Guide would have to make something up to explain it.', correction: 'Make the action or the line clear on the page, without changing what happens.',
          scenes: [x.scene], affected: [], evidence: [{ sceneId: x.scene, quote, verified: true }], refs: [], status: 'open', history: [],
        };
        note(issue, 'cinema', rev, 'raised', 'Raised while the Editor Guide was written.');
        p.agents.issues.push(issue);
      }
    }
    p.guide.builtAt = now();
    finish(ctx, step);
    await p.save('guide', 'agents', 'checkpoints', 'requests');
  }
  await p.save('guide', 'agents');
}
