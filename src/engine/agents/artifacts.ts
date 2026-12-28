import type { ArtifactKey, BibleEntry, BibleSection, Interpretation, InterpretationType, OverridePurpose, SourceRef } from '../../shared/types';
import { BIBLE_SECTIONS, TECHNIQUES } from '../../shared/labels';
import { block, KIND_RULES, learn } from '../ai/prompts';
import { list, num, obj, oneOf, str } from '../ai/schema';
import { entryFields, entryProblems, ENTRY_RULES, bookRecords, entryText, leadOf, bibleText, recordsText, refreshBible, settledEntry, sortEntries, staleBible, toEntry, type EntryAnswer } from '../pipeline/bible';
import { castText, characterText, designCast, designOf, DESIGN_RULES, followLooks, lookFaults, lookFields, lookText, active, mapLooks, missingCast, missingLooks, nameOf, outfitFaults, outfitFields, outfitText, profileFaults, profileFields, staleLooks, staleProfiles, storeLook, storeOutfit, storeProfile, written, type LookAnswer, type OutfitAnswer, type ProfileAnswer } from '../pipeline/design';
import { sourceFor } from '../pipeline/draft';
import { buildGuide, guideBeside, guideBlocked, guideFaults, guideFields, guideProblems, GUIDE_RULES, sectionText, staleGuide, storeSection, type GuideFields } from '../pipeline/guide';
import { chainBasis, mandateText, outlineText, visualFaults } from '../pipeline/handoffs';
import { KINDS, ownerOf, readingFaults, readingFields, readingText, resolveReadings, storeReadingChange, unresolved, type ReadingChange } from '../pipeline/interpret';
import { approvedByTeam, briefText, itemProblems, itemText, omissionFields, omissionItem, planFaults, planIsApproved, planLead, PLAN_RULES, refreshPlan, sceneFields, sceneItem, serialScenes, settledItem, shapeText, stalePlan, type OmissionAnswer, type SceneAnswer } from '../pipeline/plan';
import { TYPES } from '../pipeline/read';
import { settledTechnique, techniqueFields, techniqueProblems, techniquesText, techniqueText, TECHNIQUE_RULES, toTechnique, type TechniqueAnswer } from '../pipeline/techniques';
import { scopeNote } from '../project';
import { fold, now, uniq } from '../util';
import { CHAIN_ADAPTERS } from './chain';
import { lessonOf, type Adapter, type Item } from './council';
import { buildPackage, lookbookFaults, lookbookFields, lookbookText, movementFaults, movementFields, movementText, packageGaps, PACKAGE_RULES, storeLookbook, storeMovement, type LookbookAnswer, type MovementAnswer } from '../pipeline/package';
import { currentScript, sceneText } from '../screenplay/script';
import { consensus, presentRevision, studiesText } from './state';

/** What is particular to each thing the six approve. How they agree on it is the same for all, and lives in council.ts. */
const one = (x: Record<string, unknown[]>, name: string) => (Object.values(x).filter((v) => v.length).length === 1 && Object.values(x).every((v) => v.length < 2) ? [] : [`${name}: fill in exactly one of ${Object.keys(x).join(', ')}, with one entry.`]);
const pidsOf = (refs: SourceRef[]) => refs.map((r) => r.pid);
const TEAM = 6;
const own = (x: { at: string; purpose?: OverridePurpose }) => ({ at: x.at, ...(x.purpose ? { purpose: x.purpose } : {}) });

// ---------- Interpretation ----------

type ReadingC = ReadingChange & { type: InterpretationType; why_it_matters: string };
const reading: Adapter<ReadingC> = {
  key: 'reading', prefix: 'IR', about: 'the interpretation of the book: what its passages mean, how sure that is, and what the film should do with each reading.', parts: ['records'],
  exists: (p) => !!p.records.crossCheckedAt,
  items: (p) => p.records.interpretations.map((i): Item => ({ id: i.id, text: readingText(i), weighty: !!(i.consequential || i.toSettle || i.basis === 'conflicting'), lead: ownerOf(i), pids: pidsOf(i.refs), ...(i.userDecision ? { fixed: 'decided by the user' } : {}) })),
  scope: (p) => scopeNote(p) ?? '',
  beside: (p) => bookRecords(p.records),
  stale: (p) => unresolved(p).map((i) => i.id),
  refresh: (...a) => resolveReadings(...a),
  accepted: (p) => (p.records.settled?.by === 'user' ? own(p.records.settled) : undefined),
  change: () => obj({ ...readingFields, type: oneOf(TYPES), why_it_matters: str('Consequence for the adaptation') }),
  get rules() { return `${KIND_RULES}\n\nA reading can be corrected or added. It cannot be removed: if the passages do not support it, correct it to what they do support. Kinds: ${KINDS.join(', ')}.`; },
  idOf: (c) => c.id,
  problems: (p, all, removed) => [...removed.map((x) => `${x} cannot be removed. Correct it to what the passages support.`), ...all.flatMap((c) => readingFaults(p, { ...c, id: c.id || `"${c.reading.slice(0, 40)}"` }))],
  apply(p, all, _removed, by, issues, instruction) {
    const why = `${issues.length ? `Corrected for ${issues.join(', ')}.` : instruction.split('\n')[0]}`;
    for (const c of all) {
      let i = p.records.interpretations.find((x) => x.id === c.id);
      if (!i) {
        const pid = c.refs[0].pid;
        i = { id: p.nextId('I'), unit: p.records.units.find((u) => u.pids.includes(pid))?.id ?? '', type: c.type, reading: '', basis: 'uncertain', refs: [], alternatives: '', whyItMatters: c.why_it_matters, checked: now(), owner: ownerOf({ type: c.type }), history: [] } satisfies Interpretation;
        p.records.interpretations.push(i);
      }
      // Only a new decision of the user gets this far on a reading they had settled. It stays theirs.
      const theirs = i.userDecision;
      delete i.userDecision;
      storeReadingChange(p, { ...c, id: i.id }, by, why);
      i.whyItMatters = c.why_it_matters || i.whyItMatters;
      if (theirs) i.userDecision = { at: now(), note: 'Changed on your instruction' };
    }
  },
  approved: (p, rev, votes) => { if (p.records.settled?.by !== 'agents' || p.records.settled.revision !== rev.id) p.records.settled = { at: now(), by: 'agents', revision: rev.id, team: TEAM, votes }; },
};

// ---------- Story bible ----------

type EntryC = EntryAnswer & { id: string };
const bible: Adapter<EntryC> = {
  key: 'bible', prefix: 'BR', about: 'the story bible: what the book establishes about its people, events, world and meaning, and what an adaptation must not lose.', parts: ['bible', 'flags', 'plan'],
  exists: (p) => !!p.bible,
  items: (p) => (p.bible?.entries ?? []).map((e): Item => {
    const fixed = settledEntry(e);
    return { id: e.id, text: `${entryText(e)} (${e.refs.map((r) => `${r.pid} "${r.quote}"`).join('; ')})`, weighty: e.importance === 'essential' || e.mustPreserve || ['uncertain', 'conflicting'].includes(e.basis), lead: e.lead ?? leadOf(e.section), pids: pidsOf(e.refs), ...(fixed ? { fixed } : {}) };
  }),
  scope: (p) => [scopeNote(p) ?? '', p.bible?.scope ?? ''],
  beside: (p) => `${recordsText(p.records)}${studiesText(p, false)}`,
  stale: (p) => staleBible(p),
  refresh: (...a) => refreshBible(...a),
  accepted: (p) => (p.bible?.confirmedBy === 'user' && p.bible.confirmedAt ? own({ at: p.bible.confirmedAt, purpose: p.bible.purpose }) : undefined),
  change: () => obj({ id: str(), ...entryFields(BIBLE_SECTIONS.map((s) => s.key as BibleSection)) }),
  get rules() { return ENTRY_RULES; },
  idOf: (c) => c.id,
  problems: (p, all, removed) => [...all.flatMap((e) => entryProblems(p, e)), ...removed.filter((x) => p.bible!.entries.some((e) => e.id === x && e.mustPreserve)).map((x) => `${x} is marked by the user as something to preserve, so it cannot be removed.`)],
  apply(p, all, removed, by, issues, instruction) {
    const b = p.bible!;
    const why = issues.length ? `Corrected for ${issues.join(', ')}.` : instruction.split('\n')[0];
    for (const c of all) {
      const at = b.entries.findIndex((e) => e.id === c.id);
      const old: BibleEntry | undefined = b.entries[at];
      const next = toEntry(p, c, old?.id ?? p.nextId('E'), by);
      next.history = [...(old?.history ?? []), { at: now(), by, note: old ? why : `Added. ${why}`, ...(issues.length ? { issues } : {}), ...(old ? { before: { title: old.title, summary: old.summary, details: old.details, ...(old.kind ? { kind: old.kind } : {}) } } : {}) }];
      if (!old) { b.entries.push(next); continue; }
      Object.assign(next, { mustPreserve: old.mustPreserve, origin: old.origin, editedByUser: old.editedByUser }, old.filmChange ? { filmChange: old.filmChange } : {}, old.locked ? { locked: true } : {}, old.preserve?.by === 'user' ? { preserve: old.preserve } : {});
      b.entries[at] = next;
      p.flagImpact({ entryIds: [old.id] }, `"${next.title}" (${old.id}) changed in the story bible.`);
    }
    for (const x of removed) {
      const e = b.entries.find((y) => y.id === x.id);
      if (!e) continue;
      p.flagImpact({ entryIds: [x.id] }, `"${e.title}" (${x.id}) was removed from the story bible. ${x.why}`);
      b.entries = b.entries.filter((y) => y !== e);
      for (const s of [...(p.plan?.scenes ?? []), ...(p.plan?.omissions ?? [])]) s.serves = s.serves.filter((y) => y !== x.id);
      for (const y of b.entries) if (y.related) y.related = y.related.filter((z) => z !== x.id);
    }
    sortEntries(b.entries);
  },
  approved: (p, _rev, votes) => { const b = p.bible!; if (b.confirmedBy !== 'agents' || !b.confirmedAt) { delete b.purpose; Object.assign(b, { confirmedAt: now(), confirmedBy: 'agents', team: TEAM, votes }); } },
};

// ---------- Adaptation plan ----------

interface PlanC {
  id: string; after: string; sequence: string; scene: SceneAnswer[]; omission: OmissionAnswer[]; technique: TechniqueAnswer[];
  shape: { structure_note: string; sequences: { id: string; title: string; purpose: string; turning_point: string; minutes: number }[]; order: string[] }[];
}
const plan: Adapter<PlanC> = {
  key: 'plan', prefix: 'PR', about: 'the adaptation plan: the shape of the film, the craft techniques that were weighed, every scene, and everything that is left out with the reason.', parts: ['plan', 'approvedPlan', 'flags'],
  exists: (p) => !!p.plan?.scenes.length,
  items: (p) => {
    const x = p.plan;
    if (!x) return [];
    return [
      { id: 'SHAPE', text: shapeText(x), weighty: true, lead: 'structure', pids: [] },
      ...(x.techniques ?? []).map((t): Item => { const fixed = settledTechnique(t); return { id: t.id, text: techniqueText(t), weighty: true, lead: t.lead, pids: pidsOf(t.refs), ...(fixed ? { fixed } : {}) }; }),
      ...[...x.scenes, ...x.omissions].map((s): Item => { const fixed = settledItem(s); return { id: s.id, text: itemText(s), weighty: s.major || !['retained', 'condensed'].includes(s.treatment), lead: planLead(s), pids: sourceFor(p, s).map((y) => y.id), ...(fixed ? { fixed } : {}) }; }),
    ];
  },
  byField: true,
  // A plan from before there were handoffs rests on the brief alone, so what was approved then still is.
  scope: (p) => { const c = chainBasis(p); const b = p.brief ? briefText(p.brief) : ''; return c ? [b, c] : b; },
  beside: (p) => `${p.brief ? block('brief', briefText(p.brief)) : ''}\n${mandateText(p)}\n${outlineText(p)}\n${block('bible', p.bible ? bibleText(p.bible) : '')}${studiesText(p, true)}\n${castText(p)}\n${block('scenes_of_the_book', serialScenes(p))}`,
  faults: (p) => planFaults(p),
  stale: (p) => stalePlan(p),
  refresh: (...a) => refreshPlan(...a),
  accepted: (p) => (p.plan?.approved && p.plan.approved.by !== 'agents' && planIsApproved(p) ? own(p.plan.approved) : undefined),
  change: () => obj({
    id: str('SHAPE, or the id of a scene, an omission or a technique. Empty for a new scene or omission'), after: str('For a scene: the id of the scene it follows, or START. Empty leaves it where it is'), sequence: str('Such as Q1. Empty leaves it'),
    scene: list(obj(sceneFields)), omission: list(obj(omissionFields)),
    shape: list(obj({ structure_note: str(), sequences: list(obj({ id: str('Such as Q1'), title: str(), purpose: str(), turning_point: str(), minutes: num() })), order: list(str(), 'Every present scene id once, in film order') })),
    technique: list(obj(techniqueFields)),
  }),
  get rules() { return `${PLAN_RULES}\n\n${TECHNIQUE_RULES}\n\nEach change fills in exactly one of scene, omission, shape or technique. To turn a scene into an omission, remove it and add the omission. Every book scene has to stay used or accounted for.`; },
  idOf: (c) => c.id,
  problems(p, all, removed) {
    const x = p.plan!;
    const bad: string[] = [];
    const scenes = new Set(x.scenes.map((s) => s.id));
    const omissions = new Set(x.omissions.map((s) => s.id));
    const shape = all.find((c) => c.shape.length)?.shape[0];
    const seqs = new Set((shape?.sequences ?? x.sequences).map((s) => s.id));
    for (const r of removed) if (!scenes.has(r) && !omissions.has(r)) bad.push(`${r} cannot be removed.`);
    for (const c of all) {
      const name = c.id || `"${c.scene[0]?.heading ?? c.omission[0]?.title ?? 'a new item'}"`;
      bad.push(...one({ scene: c.scene, omission: c.omission, shape: c.shape, technique: c.technique }, name));
      const want = c.id === 'SHAPE' ? c.shape : c.id.startsWith('CT') ? c.technique : scenes.has(c.id) ? c.scene : omissions.has(c.id) ? c.omission : [...c.scene, ...c.omission];
      if (!want.length) bad.push(`${name}: that is not the kind of item it is.`);
      if (removed.includes(c.id) && c.id) bad.push(`${name} is both changed and removed.`);
      if (c.after && c.after !== 'START' && (!scenes.has(c.after) || removed.includes(c.after))) bad.push(`${name}: there is no scene ${c.after} to put it after.`);
      if (c.after && c.id && x.orderByUser) bad.push(`${name}: the user has set the order of the scenes, so it stays where it is.`);
      if (c.sequence && !seqs.has(c.sequence)) bad.push(`${name}: there is no sequence ${c.sequence}.`);
      for (const s of c.scene) { bad.push(...itemProblems(p, s, name), ...(s.visual ? visualFaults(p, s.visual, name) : [])); if (s.treatment !== 'new' && !s.book_scenes.length) bad.push(`${name} comes from the book but names no book scene.`); }
      for (const s of c.omission) bad.push(...itemProblems(p, s, name));
      for (const t of c.technique) bad.push(...techniqueProblems(p, t), ...(TECHNIQUES.find((y) => y.key === t.technique)!.id === c.id ? [] : [`${c.id} is not ${t.technique}.`]));
    }
    if (shape) {
      const stay = x.scenes.map((s) => s.id).filter((s) => !removed.includes(s));
      if (new Set(shape.order).size !== shape.order.length || [...shape.order].sort().join() !== [...stay].sort().join()) bad.push(`SHAPE: the order has to hold each of these once: ${stay.join(', ')}.`);
      else if (x.orderByUser && shape.order.join() !== stay.join()) bad.push('SHAPE: the user has set the order of the scenes. Leave it.');
      for (const s of x.scenes) if (!removed.includes(s.id) && !seqs.has(all.find((c) => c.id === s.id)?.sequence || s.sequence)) bad.push(`SHAPE: ${s.id} is left in sequence ${s.sequence}, which no longer exists.`);
      if (!shape.sequences.length || !shape.structure_note.trim()) bad.push('SHAPE needs a note and at least one sequence.');
    }
    const after = new Set([...[...x.scenes, ...x.omissions].filter((s) => !removed.includes(s.id) && !all.some((c) => c.id === s.id)).flatMap((s) => s.bookScenes), ...all.flatMap((c) => [...c.scene, ...c.omission].flatMap((s) => s.book_scenes))]);
    for (const b of uniq([...x.scenes, ...x.omissions].flatMap((s) => s.bookScenes))) if (!after.has(b)) bad.push(`Book scene ${b} would no longer be used or accounted for.`);
    return bad;
  },
  apply(p, all, removed, by, issues, instruction) {
    const x = p.plan!;
    const gone = new Set(removed.map((r) => r.id));
    const why = issues.length ? `Corrected for ${issues.join(', ')}.` : instruction.split('\n')[0];
    const entry = { at: now(), by, note: why, ...(issues.length ? { issues } : {}) };
    const lost = [...x.scenes, ...x.omissions].filter((s) => gone.has(s.id));
    x.scenes = x.scenes.filter((s) => !gone.has(s.id));
    x.omissions = x.omissions.filter((s) => !gone.has(s.id));
    const shape = all.find((c) => c.shape.length)?.shape[0];
    if (shape) {
      x.structureNote = shape.structure_note;
      x.sequences = shape.sequences.map((s) => ({ id: s.id, title: s.title, purpose: s.purpose, turningPoint: s.turning_point, minutes: s.minutes }));
      x.scenes.sort((a, b) => shape.order.indexOf(a.id) - shape.order.indexOf(b.id));
    }
    for (const c of all) {
      for (const t of c.technique) {
        const old = x.techniques?.find((y) => y.id === c.id);
        x.techniques = [...(x.techniques ?? []).filter((y) => y !== old), toTechnique(p, t, by, why, old, issues)].sort((a, b) => a.id.localeCompare(b.id));
      }
      const answer = c.scene[0] ?? c.omission[0];
      if (!answer) continue;
      const list = c.scene.length ? x.scenes : x.omissions;
      const old = list.find((s) => s.id === c.id);
      const seq = c.sequence || old?.sequence || x.scenes.find((s) => s.id === c.after)?.sequence || x.sequences.at(-1)?.id || '';
      const id = old?.id ?? p.nextId(c.scene.length ? 'SC' : 'OM');
      const next = c.scene.length ? sceneItem(p, c.scene[0], seq, id) : omissionItem(p, c.omission[0], seq, id);
      // An answer that says nothing about the time or the treatment leaves them as they were. If they no longer fit, the app sees it.
      if (old && c.scene.length) {
        if (c.scene[0].inner_to_outer === undefined) { next.innerToOuter = old.innerToOuter; next.design = old.design; }
        if (!next.visual && old.visual) next.visual = old.visual;
        if (!next.beat && old.beat) next.beat = old.beat;
      }
      const from = lost.filter((s) => s.bookScenes.some((b) => next.bookScenes.includes(b))).map((s) => s.id);
      next.note = old?.note ?? '';
      next.history = [...(old?.history ?? []), { ...entry, note: old ? why : `Added${from.length ? ` in place of ${from.join(', ')}` : ''}. ${why}` }];
      if (old?.locked) next.locked = true;
      if (old) list[list.indexOf(old)] = next;
      if (c.omission.length) { if (!old) list.push(next); continue; }
      if (!old || c.after) {
        if (old) list.splice(list.indexOf(next), 1);
        const at = c.after === 'START' ? 0 : c.after ? list.findIndex((s) => s.id === c.after) + 1 : list.length;
        list.splice(at, 0, next);
      }
    }
    x.sequences = x.sequences.filter((s) => shape || x.scenes.some((y) => y.sequence === s.id) || s.minutes > 0);
  },
  approved: (p, rev, votes) => approvedByTeam(p, rev.id, votes),
};

// ---------- Character design and wardrobe ----------

interface DesignC { id: string; character: ProfileAnswer[]; outfit: OutfitAnswer[]; look: LookAnswer[]; lookbook: LookbookAnswer[]; movement: MovementAnswer[] }
const design: Adapter<DesignC> = {
  key: 'design', prefix: 'DR', about: 'the design of the film: how each person looks, what they own and wear, the state of clothes, skin and hair from scene to scene, and, once the screenplay is approved, the lookbook and the movement notes. The screenplay is not under review here. If it would have to change, say so in an issue.', parts: ['design'],
  exists: (p) => !!active(p.design).length,
  items: (p) => {
    const d = p.design;
    if (!d) return [];
    const people = active(d);
    const bibleRefs = (ids: string[]) => (p.bible?.entries ?? []).filter((e) => ids.includes(e.id)).flatMap((e) => pidsOf(e.refs));
    return [
      ...people.map((c): Item => ({ id: c.id, text: characterText(c), weighty: true, lead: 'design', pids: uniq([...pidsOf([...c.source, ...c.film].flatMap((f) => f.refs)), ...bibleRefs(c.entries)]) })),
      ...d.outfits.filter((o) => people.some((c) => c.id === o.character)).map((o): Item => ({ id: o.id, text: outfitText(o, nameOf(d, o.character)), weighty: true, lead: 'design', pids: pidsOf(o.refs), ...(o.locked ? { fixed: 'locked by the user' } : {}) })),
      ...d.looks.filter((l) => people.some((c) => c.id === l.character)).map((l): Item => ({ id: l.id, text: lookText(l, nameOf(d, l.character)), weighty: false, lead: 'design', pids: [], ...(l.locked ? { fixed: 'locked by the user' } : {}) })),
      ...(d.lookbook ?? []).map((x): Item => ({ id: x.id, text: lookbookText(x), weighty: true, lead: 'design', pids: pidsOf(x.refs), ...(x.locked ? { fixed: 'locked by the user' } : {}) })),
      ...(d.movement ?? []).filter((x) => p.plan?.scenes.some((s) => s.id === x.scene)).map((x): Item => ({ id: x.id, text: movementText(x), weighty: true, lead: 'design', pids: [], ...(x.locked ? { fixed: 'locked by the user' } : {}) })),
    ];
  },
  scope: (p) => [p.brief?.look ?? '', p.brief?.genre ?? '', p.brief?.tone ?? '', p.brief?.boundaries ?? '', p.brief?.scope ?? ''],
  beside: (p) => {
    const people = (p.bible?.entries ?? []).filter((e) => ['characters', 'world', 'places', 'chronology', 'secrets', 'engine'].includes(e.section));
    return `${p.brief ? block('brief', briefText(p.brief)) : ''}\n${mandateText(p)}\n${block('bible', people.map(entryText).join('\n'))}\n${written(p) ? `${block('screenplay', currentScript(p).map((s) => `[${s.sceneId}]\n${sceneText(s.elements)}`).join('\n\n'))}\n` : ''}${p.plan ? `${block('plan', p.plan.scenes.map(itemText).join('\n'))}\n${techniquesText(p.plan.techniques)}` : ''}`;
  },
  faults: (p) => lookFaults(p),
  stale: (p) => [...staleProfiles(p).map((c) => c.id), ...missingCast(p).map((c) => c.name), ...(p.plan ? uniq([...staleLooks(p).map((l) => l.id), ...missingLooks(p).map((x) => `${x.s.id} ${x.c.name}`)]) : []), ...packageGaps(p)],
  refresh: async (ctx, guard) => { await designCast(ctx, [], guard); if (ctx.project.plan) await mapLooks(ctx, guard); if (packageGaps(ctx.project).length) await buildPackage(ctx, guard); },
  // The sixth position follows the approved screenplay. Projects that were designed before there was an order are not held to it.
  blocked: (p) => (p.handoffs.mandate && !consensus(p).approved ? ['The screenplay is not approved yet. The designs until then are preliminary, and the council reviews them once the scenes are final.'] : []),
  accepted: (p) => (p.design?.settled?.by === 'user' ? own(p.design.settled) : undefined),
  change: () => obj({ id: str('Id of the character, the outfit, the wardrobe record, the lookbook entry or the movement note. Empty only for a new outfit or lookbook entry'), character: list(obj(profileFields)), outfit: list(obj(outfitFields)), look: list(obj(lookFields)), lookbook: list(obj(lookbookFields)), movement: list(obj(movementFields)) }),
  get rules() { return `${DESIGN_RULES}\n\n${PACKAGE_RULES}\n\nEach change fills in exactly one of character, outfit, look, lookbook or movement. An outfit can be added, and a wardrobe record of the same answer can name it by its name. An outfit can be removed only when nobody wears it. A lookbook entry can be added or removed. Characters and wardrobe records are corrected, never removed.`; },
  idOf: (c) => c.id,
  problems(p, all, removed) {
    const d = p.design!;
    const bad: string[] = [];
    const fresh = all.filter((c) => !c.id && c.outfit.length).map((c) => ({ id: `new:${fold(c.outfit[0].name)}`, character: designOf(p, c.outfit[0].character)?.id ?? '', name: c.outfit[0].name }));
    const wear = (l: LookAnswer) => (d.outfits.some((o) => o.id === l.outfit) ? l.outfit : fresh.find((o) => fold(o.name) === fold(l.outfit) && o.character === designOf(p, l.character)?.id)?.id ?? l.outfit);
    for (const c of all) {
      const name = c.id || `"${c.outfit[0]?.name ?? 'a new item'}"`;
      bad.push(...one({ character: c.character, outfit: c.outfit, look: c.look, lookbook: c.lookbook, movement: c.movement }, name));
      const want = c.id.startsWith('CH') ? c.character : c.id.startsWith('LK') ? c.look : c.id.startsWith('LB') ? c.lookbook : c.id.startsWith('MN') ? c.movement : c.id ? c.outfit : [...c.outfit, ...c.lookbook];
      for (const x of c.lookbook) bad.push(...lookbookFaults(p, x));
      for (const x of c.movement) bad.push(...movementFaults(p, x), ...(d.movement?.find((m) => m.id === c.id)?.scene === x.scene ? [] : [`${name} is about another scene.`]));
      if (!want.length) bad.push(`${name}: that is not the kind of item it is.`);
      for (const x of c.character) bad.push(...profileFaults(p, x), ...(designOf(p, x.name)?.id === c.id ? [] : [`${name}: ${x.name} is someone else.`]));
      for (const x of c.outfit) { const who = designOf(p, x.character)?.id; bad.push(...outfitFaults(p, x), ...(who ? [] : [`${name}: there is no character ${x.character}.`]), ...(c.id && who !== d.outfits.find((o) => o.id === c.id)?.character ? [`${name} belongs to someone else.`] : [])); }
      for (const x of c.look) { const l = d.looks.find((y) => y.id === c.id); if (l && (l.scene !== x.scene || designOf(p, x.character)?.id !== l.character)) bad.push(`${c.id} is about ${nameOf(d, l.character)} in ${l.scene}.`); }
    }
    const looks = d.looks.map((l) => { const x = all.find((c) => c.id === l.id)?.look[0]; return x ? { ...x, id: l.id, character: l.character, outfit: wear(x) } : l; });
    for (const r of removed) if (d.lookbook?.some((x) => x.id === r)) continue; else if (!d.outfits.some((o) => o.id === r)) bad.push(`${r} cannot be removed.`); else if (looks.some((l) => l.outfit === r)) bad.push(`${r} is still worn, so it cannot be removed.`);
    const had = new Set(followLooks(p, d.looks, d.outfits).map((x) => x.text));
    return [...bad, ...followLooks(p, looks, [...d.outfits.filter((o) => !removed.includes(o.id)), ...fresh]).map((x) => x.text).filter((t) => !had.has(t))];
  },
  apply(p, all, removed, _by, issues, instruction) {
    const d = p.design!;
    const why = issues.length ? `Corrected for ${issues.join(', ')}.` : instruction.split('\n')[0];
    for (const c of all) for (const x of c.character) storeProfile(p, x, why, issues);
    const made = new Map<string, string>();
    for (const c of all) for (const x of c.outfit) { const id = storeOutfit(p, x, c.id, why, issues); if (!c.id) made.set(fold(x.name), id); }
    for (const c of all) for (const x of c.look) storeLook(p, { ...x, outfit: d.outfits.some((o) => o.id === x.outfit) ? x.outfit : made.get(fold(x.outfit)) ?? x.outfit });
    d.outfits = d.outfits.filter((o) => !removed.some((r) => r.id === o.id));
    if (d.lookbook) d.lookbook = d.lookbook.filter((x) => !removed.some((r) => r.id === x.id));
    for (const c of all) { for (const x of c.lookbook) storeLookbook(p, x, c.id, 'design', why, issues); for (const x of c.movement) storeMovement(p, x, 'design', why, issues); }
  },
  approved(p, rev, votes) {
    const d = p.design!;
    if (d.settled?.by === 'agents' && d.settled.revision === rev.id) return;
    d.settled = { at: now(), by: 'agents', revision: rev.id, team: TEAM, votes };
    for (const c of active(d)) c.approved = { ...d.settled, film: structuredClone(c.film) };
    for (const o of d.outfits) o.approved = { ...d.settled };
  },
};

// ---------- Editor Guide ----------

type GuideC = GuideFields & { id: string };
const guide: Adapter<GuideC> = {
  key: 'guide', prefix: 'GR', about: 'the Editor Guide: the approved screenplay explained scene by scene in plain English, for video editors who have never read a screenplay. The screenplay itself is approved and is not under review. The spoken lines, scene details and wardrobe notes are copied by the app.', parts: ['guide'],
  byField: true,
  focus: {
    story: 'Is the purpose of each scene clear, and are the reasons people act explained correctly?', cinema: 'Is every action concrete and filmable, in familiar words, with nothing that needs interpreting?',
    structure: 'Are the order, the timing, time jumps and continuity easy to follow, from step to step and from scene to scene?', dialogue: 'Are the delivery notes clear and right, and is subtext explained without giving away what is hidden on purpose?',
    tone: 'Do tone, viewpoint and feeling survive the plain words, without being simplified away?', design: 'Are appearance, outfits, grooming and visual continuity clear and correct?',
  },
  exists: (p) => !!p.guide?.sections.length,
  items: (p) => (p.guide?.sections ?? []).map((s): Item => ({ id: s.id, text: sectionText(s), weighty: true, lead: 'cinema', pids: [], ...(s.locked ? { fixed: 'written or locked by the user' } : {}) })),
  scope: (p) => scopeNote(p) ?? '',
  beside: (p) => guideBeside(p),
  faults: (p) => guideFaults(p),
  stale: (p) => staleGuide(p),
  refresh: (ctx, guard) => buildGuide(ctx, [], guard),
  blocked: (p) => guideBlocked(p),
  accepted: (p) => (p.guide?.settled?.by === 'user' && p.guide.settled.screenplay === presentRevision(p)?.id ? own(p.guide.settled) : undefined),
  change: () => obj({ id: str('Such as EG-SC001'), ...guideFields }),
  get rules() { return `${GUIDE_RULES}\n\nReturn a changed section complete. The app puts the scene details, the exact spoken lines and the wardrobe notes back in. If an issue can only be solved by changing the screenplay, contest it and say so.`; },
  idOf: (c) => c.id,
  problems: (p, all, removed) => [...removed.map((x) => `${x} cannot be removed. Every scene keeps its section.`), ...all.flatMap((c) => { const s = p.guide!.sections.find((x) => x.id === c.id); return s ? guideProblems(p, s.scene, c) : ['Give the id of a section.']; })],
  apply(p, all, _removed, by, issues, instruction) {
    for (const c of all) { const s = p.guide!.sections.find((x) => x.id === c.id)!; storeSection(p, s.scene, c, by, issues.length ? `Corrected for ${issues.join(', ')}.` : instruction.split('\n')[0], issues); }
  },
  approved(p, rev, votes) {
    const screenplay = presentRevision(p)?.id ?? '';
    const g = p.guide!;
    if (g.settled?.by === 'agents' && g.settled.revision === rev.id && g.settled.screenplay === screenplay) return;
    g.settled = { at: now(), by: 'agents', revision: rev.id, team: TEAM, votes, screenplay };
  },
};

export const ADAPTERS: Record<ArtifactKey, Adapter> = { reading, bible, ...CHAIN_ADAPTERS, plan, design, guide };
for (const k of Object.keys(ADAPTERS) as ArtifactKey[]) {
  learn(`council-${k}`, () => lessonOf(ADAPTERS[k], 'council'));
  learn(`mend-${k}`, () => lessonOf(ADAPTERS[k], 'mend'));
}
