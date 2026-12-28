import type { AgentKey, Basis, EvidenceKind, Interpretation, InterpretationType, SourceRef } from '../../shared/types';
import { AGENTS, agentName } from '../../shared/agents';
import { bookPart } from '../agents/council';
import { PANEL, roleText } from '../agents/roles';
import { ask, type Ctx } from '../ai/ask';
import { block, EDITOR, KIND_RULES, learn } from '../ai/prompts';
import { BASES, bool, gapSchema, list, obj, oneOf, refs, str, type Gap } from '../ai/schema';
import { finish } from '../checkpoints';
import type { Project } from '../project';
import { fillGaps, noResearch, researchText } from '../skills/research';
import { methods, usedSkills } from '../skills/library';
import { now, sha, stable } from '../util';
import { bookRecords } from './bible';
import { honest } from './read';

/** Whose field a kind of reading falls in. The same rule always gives the same owner. */
const OWNER: Record<InterpretationType, AgentKey> = {
  idiom: 'dialogue', sarcasm: 'dialogue', irony: 'dialogue', humor: 'dialogue', subtext: 'dialogue',
  figurative: 'cinema', symbol: 'cinema', foreshadowing: 'structure', context: 'structure',
  anecdote: 'story', contradiction: 'story', 'concealed-intention': 'story', 'say-know-do': 'story', 'unreliable-narration': 'tone', theme: 'tone',
};
export const ownerOf = (i: Pick<Interpretation, 'type' | 'owner'>): AgentKey => i.owner ?? OWNER[i.type];

export const KINDS = ['fact', 'statement', 'secondhand', 'interpretation', 'ambiguity'] as const;
type R = { pid: string; quote: string }[];
export interface ReadingChange { id: string; reading: string; kind: EvidenceKind; basis: Basis; holder: string; justification: string; uncertainty: string; alternatives: string; treatment: string; consequential: boolean; refs: R }
export const readingFields = {
  id: str(), reading: str('The reading as it should stand'), kind: oneOf(KINDS), basis: oneOf(BASES), holder: str('Who says, believes or was told it, for a statement or something secondhand. Otherwise empty'),
  justification: str('How the passages support it, in a sentence or two'), uncertainty: str('What stays unsure. Empty only if nothing does'), alternatives: str('Other defensible readings, or empty'),
  treatment: str('What the film should do with it, which can be to keep it open in performance, image or dialogue'), consequential: bool('True if a scene, a character or the audience\'s understanding would change with it'), refs,
};
const schema = obj({ readings: list(obj(readingFields)), gaps: gapSchema });
interface Answer { readings: ReadingChange[]; gaps: Gap[] }

const TASK = () => `${EDITOR}\n\n${PANEL}\n\nThe book has been read and each first reading below has been compared with the whole of it. Settle the ones given to you, because they fall in your field. Go back to the passages. Do not take the earlier wording on trust, and do not make a reading firmer than its evidence.\n\n${KIND_RULES}\n\nSettling a reading means deciding what the evidence supports and what the film should do with it. It does not mean inventing certainty. Where evidence is missing, record that, and choose a treatment that is faithful to what the text does.`;
learn('resolve', () => [TASK(), schema]);

/** Rules every reading has to meet, whoever wrote it. */
export function readingFaults(p: Project, v: ReadingChange): string[] {
  const refs = v.refs.map((r) => p.checkRef(r));
  const bad = refs.filter((r) => !r.verified).map((r) => `${v.id}: the words "${r.quote.slice(0, 80)}" are not in ${r.pid}.`);
  if (!v.refs.length) bad.push(`${v.id} needs at least one passage.`);
  if (v.kind === 'fact' && v.basis !== 'explicit') bad.push(`${v.id} is called a fact, so its basis has to be explicit. If the text does not state it, it is not a fact.`);
  if (v.kind === 'ambiguity' && !['uncertain', 'conflicting'].includes(v.basis)) bad.push(`${v.id} is left open, so its basis is uncertain or conflicting.`);
  if (['statement', 'secondhand'].includes(v.kind) && !v.holder.trim()) bad.push(`${v.id}: say who holds or reported it.`);
  if (['uncertain', 'conflicting'].includes(v.basis) && !v.uncertainty.trim()) bad.push(`${v.id}: say what stays unsure.`);
  if (v.consequential && !v.treatment.trim()) bad.push(`${v.id} matters to the film, so say what the film should do with it.`);
  return bad;
}

export function storeReadingChange(p: Project, v: ReadingChange, by: AgentKey, reason: string) {
  const i = p.records.interpretations.find((x) => x.id === v.id);
  if (!i || i.userDecision) return;
  const refs: SourceRef[] = v.refs.map((r) => p.checkRef(r));
  const basis = honest(v.basis, refs);
  const changed = i.reading !== v.reading || i.basis !== basis || (i.kind !== undefined && i.kind !== v.kind);
  Object.assign(i, {
    reading: v.reading, basis, kind: v.kind === 'fact' && basis !== 'explicit' ? 'interpretation' : v.kind, holder: v.holder, justification: v.justification, uncertainty: v.uncertainty, alternatives: v.alternatives, treatment: v.treatment,
    consequential: v.consequential || !!i.toSettle, refs: refs.length ? refs : i.refs, owner: ownerOf(i), resolvedAt: now(), skills: usedSkills(p, by),
  });
  if (changed) i.history.push({ at: now(), by: 'model', agent: by, reading: v.reading, basis, reason });
}

export const readingText = (i: Interpretation) => `${i.id} [${i.type}; ${i.kind ?? 'not classed'}; ${i.basis}${i.holder ? `; held by ${i.holder}` : ''}] ${i.reading}${i.uncertainty ? ` Unsure: ${i.uncertainty}` : ''}${i.alternatives ? ` Alternatives: ${i.alternatives}` : ''}${i.treatment ? ` In the film: ${i.treatment}` : ''}${i.justification ? ` Because: ${i.justification}` : ''}${i.toSettle ? ` The question was: ${i.toSettle}` : ''} (${i.refs.map((r) => `${r.pid} "${r.quote}"`).join('; ')})`;
export const readingHash = (i: Interpretation) => sha(stable([i.reading, i.basis, i.kind ?? '', i.treatment ?? '', i.uncertainty ?? '']), 12);

export const unresolved = (p: Project) => p.records.interpretations.filter((i) => !i.userDecision && !i.resolvedAt);

/** Each reading goes to the agent whose field it falls in. A gap in outside knowledge is looked up, and only what needed it is weighed again. */
export async function resolveReadings(ctx: Ctx, guard: () => void = () => ctx.progress.check()): Promise<void> {
  const { project: p, progress } = ctx;
  let again = new Set<string>();
  for (let pass = 0; pass < 2; pass++) {
    const items = pass ? p.records.interpretations.filter((i) => again.has(i.id) && !i.userDecision) : unresolved(p);
    const batches = AGENTS.flatMap((a) => {
      const mine = items.filter((i) => ownerOf(i) === a.key);
      return Array.from({ length: Math.ceil(mine.length / 24) }, (_, k) => ({ agent: a.key, list: mine.slice(k * 24, k * 24 + 24) }));
    });
    if (!batches.length) return;
    const gaps: { gap: Gap; by: AgentKey }[] = [];
    for (const [k, b] of batches.entries()) {
      guard();
      const step = `resolve:${b.agent}`;
      progress.step('Settling what the passages mean', `${agentName(b.agent)}: ${b.list[0].id}${b.list.length > 1 ? ` to ${b.list.at(-1)!.id}` : ''}`, k, batches.length);
      const no = pass ? 'It has been looked up already.' : noResearch(ctx);
      const v = await ask<Answer>(ctx, {
        stage: 'interpret', step, agent: b.agent, label: `Readings settled: ${agentName(b.agent)}, ${b.list[0].id}`, system: TASK(), schema, maxTokens: 32_000,
        parts: [
          { text: bookPart(ctx, b.list.flatMap((i) => i.refs.map((r) => r.pid))), cache: true },
          { text: [bookRecords(p.records), researchText(p)].filter(Boolean).join('\n'), cache: true },
          { text: `${roleText(b.agent)}${methods(p, b.agent)}\n\n${block('to_settle', b.list.map((i) => `${readingText(i)} Why it matters: ${i.whyItMatters}`).join('\n'))}\n\n${no ? 'Nothing can be looked up, so gaps is empty.' : 'If you lack general knowledge of language, culture or history that an outside source has, name it under gaps with the ids that need it. It is looked up without any mention of the book.'}\n\nGive one entry for each reading.` },
        ],
        check: (x) => [
          ...b.list.filter((i) => !x.readings.some((r) => r.id === i.id)).map((i) => `${i.id} is missing.`),
          ...x.readings.filter((r) => !b.list.some((i) => i.id === r.id)).map((r) => `${r.id} was not given to you.`),
          ...x.readings.flatMap((r) => readingFaults(p, r)),
        ],
      });
      for (const r of v.readings) storeReadingChange(p, r, b.agent, r.justification || 'Settled by the agent whose field it is');
      if (!pass) gaps.push(...v.gaps.map((gap) => ({ gap, by: b.agent })));
      finish(ctx, step);
      await p.save('records', 'checkpoints', 'requests');
    }
    if (pass || !gaps.length) return;
    const found = await fillGaps(ctx, gaps);
    again = new Set(found.flatMap((f) => f.r.for));
    for (const f of found) for (const i of p.records.interpretations) if (f.r.for.includes(i.id)) i.research = [...new Set([...(i.research ?? []), f.r.id])];
    await p.save('records');
  }
}
