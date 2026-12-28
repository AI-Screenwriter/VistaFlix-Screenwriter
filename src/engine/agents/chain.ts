import type { AdaptationDecision, HandoffKey, HandoffPoint, SourceRef } from '../../shared/types';
import { MANDATE_POINTS, OUTLINE_POINTS } from '../../shared/labels';
import { block } from '../ai/prompts';
import { list, num, obj, str } from '../ai/schema';
import { bibleText } from '../pipeline/bible';
import { castText } from '../pipeline/design';
import { beatSceneFields, briefText, itemText, omissionFields, serialScenes, settledItem, shapeText, type OmissionAnswer, type SceneAnswer } from '../pipeline/plan';
import { decisionFields, pointFields, visualFields, type DecisionAnswer, type PointAnswer, type VisualAnswer } from '../pipeline/fields';
import {
  beatFaults, beatText, buildTreatment, chainBasis, coverageFaults, decisionFaults, decisionText, freshen, lensFaults, mandateFaults, mandatePoint, mandateText, MANDATE_RULES, outlineFaults, outlineText, OUTLINE_RULES, passed, pointFaults, pointText,
  settledPoint, setVisual, staleIn, staleVisuals, timeScenes, toDecision, toPoint, treatmentText, TREATMENT_RULES, untimed, visualFaults,
} from '../pipeline/handoffs';
import { sourceFor } from '../pipeline/draft';
import { settledTechnique, staleTechniques, techniqueFields, techniqueProblems, techniquesText, techniqueText, TECHNIQUE_RULES, toTechnique, weighTechniques, type TechniqueAnswer } from '../pipeline/techniques';
import type { Project } from '../project';
import { scopeNote } from '../project';
import { now } from '../util';
import type { Ctx } from '../ai/ask';
import { ADAPTERS } from './artifacts';
import { councilOf, mend, presentOf, type Adapter, type Item, type MendTask } from './council';
import { studiesText } from './state';

/** The four documents that the first four experts hand on. Imported by artifacts.ts only, which holds the others. */
const pids = (r: SourceRef[]) => r.map((x) => x.pid);
const one = (x: Record<string, unknown[]>, name: string) => (Object.values(x).flat().length === 1 ? [] : [`${name}: fill in exactly one of ${Object.keys(x).join(', ')}, with one entry.`]);
const because = (issues: string[], instruction: string) => (issues.length ? `Corrected for ${issues.join(', ')}.` : instruction.split('\n')[0]);
const settled = (k: HandoffKey): Pick<Adapter, 'accepted' | 'approved'> => ({
  accepted: (p) => { const s = p.handoffs.settled[k]; return s?.by === 'user' ? { at: s.at, ...(s.purpose ? { purpose: s.purpose } : {}) } : undefined; },
  approved: (p, rev, votes) => { const s = p.handoffs.settled[k]; if (s?.by !== 'agents' || s.revision !== rev.id) p.handoffs.settled[k] = { at: now(), by: 'agents', revision: rev.id, team: 6, votes }; },
});
const bookAndBrief = (p: Project) => `${p.brief ? block('brief', briefText(p.brief)) : ''}\n${block('bible', p.bible ? bibleText(p.bible) : '')}${studiesText(p, true)}\n${castText(p)}\n${block('scenes_of_the_book', serialScenes(p))}`;
const brief = (p: Project) => (p.brief ? briefText(p.brief) : '');
/** Asks the author about nothing but what rests on something that changed. */
async function review(ctx: Ctx, k: 'mandate' | 'outline', guard: () => void) {
  const p = ctx.project;
  const old = staleIn(p, k);
  if (!old.length) return;
  const task: MendTask = { lead: k === 'mandate' ? 'tone' : 'story', issues: [], items: old, instruction: `Bible entries under ${old.join(', ')} have changed since. Read them as they are now.\nChange a point only as far as this requires. If it still holds, leave it out of your answer.` };
  await mend(ctx, ADAPTERS[k], [task], presentOf(p, ADAPTERS[k])?.id ?? '', guard);
  freshen(p, k, old);
  await p.save('handoffs');
}

// ---------- Creative mandate ----------

type MandateC = PointAnswer & { id: string; primary_lens: string };
const mandate: Adapter<MandateC> = {
  key: 'mandate', prefix: 'MR', about: 'the creative mandate and lens brief: whose experience the film follows, what an audience may know, see and hear, how it should feel, and the rules that everyone after this has to keep. Nothing is planned or written yet.', parts: ['handoffs'],
  exists: (p) => !!p.handoffs.mandate,
  items: (p) => (p.handoffs.mandate?.points ?? []).map((x): Item => { const fixed = settledPoint(x); return { id: x.id, text: mandatePoint(p.handoffs.mandate!, x), weighty: true, lead: 'tone', pids: pids(x.refs), ...(fixed ? { fixed } : {}) }; }),
  scope: (p) => [brief(p), scopeNote(p) ?? ''],
  beside: bookAndBrief,
  faults: mandateFaults,
  stale: (p) => staleIn(p, 'mandate'),
  refresh: (ctx, guard) => review(ctx, 'mandate', guard),
  ...settled('mandate'),
  change: () => obj({ id: str('Such as CM-lens'), primary_lens: str('Only for CM-lens: the name of the one person. Otherwise empty'), ...pointFields(MANDATE_POINTS.map((x) => x.key)) }),
  get rules() { return `${MANDATE_RULES}\n\nEvery point of the mandate stays, and there is one of each.`; },
  idOf: (c) => c.id,
  problems: (p, all, removed) => [...removed.map((x) => `${x} cannot be removed. Correct it.`), ...all.flatMap((c) => [...(c.id === `CM-${c.key}` ? [] : [`${c.id || 'A new point'} is not ${c.key}.`]), ...pointFaults(p, c), ...(c.key === 'lens' ? lensFaults(p, c.primary_lens) : [])])],
  apply(p, all, _removed, by, issues, instruction) {
    const m = p.handoffs.mandate!;
    for (const c of all) {
      const at = m.points.findIndex((x) => x.id === c.id);
      if (at < 0) continue;
      m.points[at] = toPoint(p, 'CM', c, by, because(issues, instruction), m.points[at], issues);
      if (c.key === 'lens') m.lens = c.primary_lens.trim();
    }
  },
};

// ---------- Story outline and register of decisions ----------

interface OutlineC { id: string; point: PointAnswer[]; decision: DecisionAnswer[]; technique: TechniqueAnswer[] }
/** A decision that changes reaches the scenes it is about, and only those. */
const reach = (p: Project, d: Pick<AdaptationDecision, 'id' | 'title' | 'bookScenes'>, what: string) => {
  const reason = `${d.id} ("${d.title}") ${what} in the approved register of decisions.`;
  for (const s of [...(p.plan?.scenes ?? []), ...(p.plan?.omissions ?? [])]) if (s.bookScenes.some((b) => d.bookScenes.includes(b)) && !p.flags.some((f) => f.target === s.id && f.reason === reason && !f.cleared)) p.flags.push({ id: p.nextId('X'), target: s.id, reason, at: now() });
};
const outline: Adapter<OutlineC> = {
  key: 'outline', prefix: 'OR', about: 'the stripped story outline and the register of adaptation decisions: the spine of the film, and what becomes of every part of the book, with what that gives and costs. The scenes of the film are planned from it afterwards.', parts: ['handoffs', 'flags'],
  exists: (p) => !!p.handoffs.outline,
  items: (p) => {
    const o = p.handoffs.outline;
    if (!o) return [];
    const by = (x: HandoffPoint | AdaptationDecision) => { const fixed = settledPoint(x); return fixed ? { fixed } : {}; };
    return [
      ...o.points.map((x): Item => ({ id: x.id, text: pointText(x), weighty: true, lead: 'story', pids: pids(x.refs), ...by(x) })),
      ...o.techniques.map((t): Item => { const fixed = settledTechnique(t); return { id: t.id, text: techniqueText(t), weighty: true, lead: t.lead, pids: pids(t.refs), ...(fixed ? { fixed } : {}) }; }),
      ...o.decisions.map((d): Item => ({ id: d.id, text: decisionText(d), weighty: d.major || d.kind !== 'retain', lead: 'story', pids: [...pids(d.refs), ...d.bookScenes.flatMap((b) => { const s = p.records.scenes.find((x) => x.id === b); return s ? p.range(s.from, s.to).map((x) => x.id) : []; })], ...by(d) })),
    ];
  },
  scope: (p) => [brief(p), scopeNote(p) ?? '', chainBasis(p)?.mandate ?? []],
  beside: (p) => `${bookAndBrief(p)}\n${mandateText(p)}`,
  faults: outlineFaults,
  // Once there is a plan, it is the plan that keeps the techniques up to date.
  stale: (p) => [...staleIn(p, 'outline'), ...(p.handoffs.outline && !passed(p, 'beats') ? staleTechniques(p, p.handoffs.outline.techniques) : [])],
  async refresh(ctx, guard) {
    const p = ctx.project;
    const o = p.handoffs.outline!;
    if (!passed(p, 'beats') && staleTechniques(p, o.techniques).length) { o.techniques = await weighTechniques(ctx, o.techniques, guard); await p.save('handoffs', 'checkpoints', 'requests'); }
    await review(ctx, 'outline', guard);
  },
  ...settled('outline'),
  change: () => obj({ id: str('Id of the point, the technique or the decision. Empty only for a new decision'), point: list(obj(pointFields(OUTLINE_POINTS.map((x) => x.key)))), decision: list(obj(decisionFields)), technique: list(obj(techniqueFields)) }),
  get rules() { return `${OUTLINE_RULES}\n\n${TECHNIQUE_RULES}\n\nEach change fills in exactly one of point, decision or technique. A decision can be added or removed, as long as every scene of the book stays covered. Points and techniques are corrected, never removed.`; },
  idOf: (c) => c.id,
  problems(p, all, removed) {
    const o = p.handoffs.outline!;
    const is = (id: string) => (id.startsWith('SO-') ? 'point' : id.startsWith('CT') ? 'technique' : 'decision');
    const next = [...o.decisions.filter((d) => !removed.includes(d.id) && !all.some((c) => c.id === d.id)), ...all.flatMap((c) => c.decision.map((d) => ({ ...d, bookScenes: d.book_scenes })))];
    const had = new Set(coverageFaults(p, o.decisions));
    return [
      ...removed.filter((x) => !o.decisions.some((d) => d.id === x)).map((x) => `${x} cannot be removed.`),
      ...all.flatMap((c) => {
        const name = c.id || `"${c.decision[0]?.title ?? 'a new item'}"`;
        return [
          ...one({ point: c.point, decision: c.decision, technique: c.technique }, name), ...(c[is(c.id)].length ? [] : [`${name}: that is not the kind of item it is.`]),
          ...c.point.flatMap((x) => [...pointFaults(p, x), ...(c.id === `SO-${x.key}` ? [] : [`${name} is not ${x.key}.`])]), ...c.decision.flatMap((x) => decisionFaults(p, x, name)),
          ...c.technique.flatMap((x) => [...techniqueProblems(p, x), ...(o.techniques.find((t) => t.id === c.id)?.key === x.technique ? [] : [`${name} is not ${x.technique}.`])]),
        ];
      }),
      ...coverageFaults(p, next).filter((t) => !had.has(t)),
    ];
  },
  apply(p, all, removed, by, issues, instruction) {
    const o = p.handoffs.outline!;
    const why = because(issues, instruction);
    for (const c of all) {
      for (const x of c.point) { const at = o.points.findIndex((y) => y.id === c.id); if (at >= 0) o.points[at] = toPoint(p, 'SO', x, by, why, o.points[at], issues); }
      for (const x of c.technique) { const at = o.techniques.findIndex((t) => t.id === c.id); o.techniques[at] = toTechnique(p, x, by, why, o.techniques[at], issues); }
      for (const x of c.decision) {
        const at = o.decisions.findIndex((d) => d.id === c.id);
        const next = toDecision(p, x, at < 0 ? p.nextId('AD') : c.id, by, at < 0 ? `Added. ${why}` : why, o.decisions[at], issues);
        if (at < 0) o.decisions.push(next); else { reach(p, o.decisions[at], 'changed'); o.decisions[at] = next; }
        reach(p, next, at < 0 ? 'was added' : 'changed');
      }
    }
    for (const r of removed) { const d = o.decisions.find((x) => x.id === r.id); if (d) { reach(p, d, 'was removed'); o.decisions = o.decisions.filter((x) => x !== d); } }
  },
};

// ---------- Beat sheet and timeline ----------

interface BeatC { id: string; after: string; sequence: string; scene: SceneAnswer[]; omission: OmissionAnswer[]; shape: unknown[] }
const shapeSchema = () => obj({ structure_note: str(), sequences: list(obj({ id: str('Such as Q1'), title: str(), purpose: str(), turning_point: str(), minutes: num() })), order: list(str(), 'Every present scene id once, in film order') });
const wide = (all: BeatC[]) => all.map((c) => ({ ...c, technique: [] }));
/** Once the whole plan is approved with the changes made since, those changes need no second approval of their own. */
const coveredBy = (k: 'beats' | 'treatment') => (p: Project) => { const c = passed(p, k) ? councilOf(p, ADAPTERS.plan) : undefined; return c?.approved ? c : undefined; };
const beats: Adapter<BeatC> = {
  key: 'beats', prefix: 'SB', about: 'the scene-by-scene beat sheet and timeline: every scene in order, what happens, on which day, because of what, who knows what afterwards, and how long it runs. How it looks and sounds in detail is worked out next, and the lines after that. Neither is missing here.', parts: ['plan', 'flags', 'handoffs'],
  exists: (p) => !!p.handoffs.outline && !!p.plan?.scenes.length,
  items: (p) => {
    const x = p.plan;
    if (!x) return [];
    const by = (s: (typeof x.scenes)[number]) => { const fixed = settledItem(s); return fixed ? { fixed } : {}; };
    return [
      { id: 'SHAPE', text: shapeText(x), weighty: true, lead: 'structure', pids: [] },
      ...x.scenes.map((s): Item => ({ id: s.id, text: beatText(s), weighty: true, lead: 'structure', pids: sourceFor(p, s).map((y) => y.id), ...by(s) })),
      ...x.omissions.map((s): Item => ({ id: s.id, text: itemText(s), weighty: false, lead: 'story', pids: sourceFor(p, s).map((y) => y.id), ...by(s) })),
    ];
  },
  scope: (p) => [brief(p), chainBasis(p) ?? ''],
  beside: (p) => `${bookAndBrief(p)}\n${mandateText(p)}\n${outlineText(p)}\n${techniquesText(p.plan?.techniques)}`,
  faults: beatFaults,
  stale: (p) => untimed(p).map((s) => s.id),
  refresh: (ctx, guard) => timeScenes(ctx, guard),
  coveredBy: coveredBy('beats'),
  ...settled('beats'),
  change: () => obj({ id: str('SHAPE, or the id of a scene or of something left out. Empty for a new one'), after: str('For a scene: the id of the scene it follows, or START. Empty leaves it where it is'), sequence: str('Such as Q1. Empty leaves it'), scene: list(obj(beatSceneFields)), omission: list(obj(omissionFields)), shape: list(shapeSchema()) }),
  get rules() { return `${ADAPTERS.plan.rules.split('\n\nThe techniques are')[0]}\n\nKeep to the approved outline: what it cuts stays out, and what it keeps is used. Each change fills in exactly one of scene, omission or shape. Every book scene has to stay used or accounted for.`; },
  idOf: (c) => c.id,
  problems: (p, all, removed) => ADAPTERS.plan.problems(p, wide(all), removed),
  apply: (p, all, removed, by, issues, instruction) => ADAPTERS.plan.apply(p, wide(all), removed, by, issues, instruction),
};

// ---------- Visual treatment ----------

type TreatmentC = VisualAnswer & { id: string; inner_to_outer: string; looks: string };
const treatment: Adapter<TreatmentC> = {
  key: 'treatment', prefix: 'TR', about: 'the visual scene treatment: what an audience sees and hears in each scene, so that the scene can be followed with the dialogue taken away. The lines are written afterwards and are not missing. What happens in each scene was approved with the beat sheet.', parts: ['plan', 'handoffs'],
  exists: (p) => !!p.handoffs.outline && !!p.plan?.scenes.some((s) => s.visual),
  items: (p) => (p.plan?.scenes ?? []).map((s): Item => ({ id: s.id, text: treatmentText(s), weighty: true, lead: 'cinema', pids: sourceFor(p, s).map((y) => y.id) })),
  scope: (p) => chainBasis(p)?.mandate ?? '',
  beside: (p) => `${p.brief ? block('brief', briefText(p.brief)) : ''}\n${mandateText(p)}\n${castText(p)}\n${techniquesText(p.plan?.techniques)}\n${block('beat_sheet', (p.plan?.scenes ?? []).map(beatText).join('\n'))}`,
  stale: (p) => staleVisuals(p).map((s) => s.id),
  refresh: (ctx, guard) => buildTreatment(ctx, [], guard),
  coveredBy: coveredBy('treatment'),
  ...settled('treatment'),
  change: () => obj({ id: str('Id of the scene'), inner_to_outer: str(), looks: str(), ...visualFields }),
  get rules() { return `${TREATMENT_RULES}\n\nReturn a changed scene complete. Scenes are never added or removed here. If an issue can only be solved by changing what happens, contest it and say so. It then goes to the review of the plan as a whole.`; },
  idOf: (c) => c.id,
  problems: (p, all, removed) => [...removed.map((x) => `${x} cannot be removed here.`), ...all.flatMap((c) => (p.plan!.scenes.some((s) => s.id === c.id) ? visualFaults(p, c, c.id) : ['Give the id of a scene.']))],
  apply(p, all, _removed, by, issues, instruction) {
    for (const { id, inner_to_outer, looks, ...v } of all) {
      const s = p.plan!.scenes.find((x) => x.id === id)!;
      setVisual(p, s, v, inner_to_outer, looks);
      s.history = [...(s.history ?? []), { at: now(), by, note: `Treatment. ${because(issues, instruction)}`, ...(issues.length ? { issues } : {}) }];
    }
  },
};

export const CHAIN_ADAPTERS: Record<HandoffKey, Adapter> = { mandate, outline, beats, treatment };
