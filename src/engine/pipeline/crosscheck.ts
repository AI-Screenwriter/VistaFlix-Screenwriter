import type { Basis, Interpretation, InterpretationType } from '../../shared/types';
import { ask, type Ctx } from '../ai/ask';
import { block, bookText, EDITOR, learn } from '../ai/prompts';
import { BASES, list, obj, oneOf, refs, str } from '../ai/schema';
import { finish } from '../checkpoints';
import type { Project } from '../project';
import { now, uniq, UserError } from '../util';
import { honest, reviseInterpretation, unreadParagraphs } from './read';

type R = { pid: string; quote: string }[];
interface Answer {
  lookups: string[];
  verdicts: { id: string; verdict: 'stands' | 'revised' | 'open'; reading: string; basis: Basis; reason: string; question: string; refs: R }[];
  links: { from: string; to: string; note: string }[];
  added: { type: InterpretationType; reading: string; basis: Basis; refs: R; alternatives: string; why_it_matters: string }[];
}

const schema = obj({
  lookups: list(str(), 'Up to 6 word searches or paragraph ids to fetch from the book before deciding, or empty'),
  verdicts: list(obj({
    id: str(), verdict: oneOf(['stands', 'revised', 'open']), reading: str('The reading as it should now stand'), basis: oneOf(BASES),
    reason: str('What elsewhere in the book supports this'), question: str('For open: the choice to be made. Otherwise empty'), refs,
  })),
  links: list(obj({ from: str('Setup, secret or question thread id'), to: str('Payoff or reveal thread id'), note: str() })),
  added: list(obj({ type: oneOf(['irony', 'unreliable-narration', 'foreshadowing', 'symbol', 'contradiction', 'concealed-intention', 'subtext', 'theme', 'say-know-do']), reading: str(), basis: oneOf(BASES), refs, alternatives: str(), why_it_matters: str() })),
});

const TASK = `The whole book has now been read once, in order. You are testing the first readings against the complete book.

For each interpretation listed under to_check, look at its original passages again with the end of the book in mind:
- stands: later material supports it or leaves it alone.
- revised: later or earlier material changes it. Give the corrected reading and cite the passages that change it.
- open: the book supports more than one reading and the choice would alter the film. State the choice as a short question. The specialist editors settle it next. Do not choose here.

Also link setups to their payoffs, and add any reading that only becomes visible across distant passages, such as a detail that means something different once the ending is known.

If you need to see other passages before deciding, list word searches or paragraph ids under lookups. You will be asked again with those passages included.`;

learn('crosscheck', () => [TASK, schema]);

export async function crossCheck(ctx: Ctx, again = false): Promise<void> {
  const { project, progress } = ctx;
  const missing = unreadParagraphs(project);
  if (missing.length) throw new UserError(`${missing.length} paragraphs have not been read yet.`, 'Finish reading the book first.');
  const rec = project.records;
  const items = rec.interpretations.filter((i) => !i.userDecision && !i.checked);
  if (!items.length && rec.crossCheckedAt && !again) return;
  const size = 24;
  const batches: Interpretation[][] = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  if (!batches.length) batches.push([]);

  const scenes = rec.scenes.map((s) => `${s.id} ${s.from}-${s.to} [${s.mode}; ${s.storyTime}] ${s.title}: ${s.whatHappens}`).join('\n');
  const threads = rec.threads.map((t) => `${t.id} [${t.kind}]${t.linkedTo.length ? ` linked to ${t.linkedTo.join(', ')}` : ''} ${t.label}: ${t.note} (${t.refs.map((r) => r.pid).join(', ')})`).join('\n');
  const shared = `${block('scenes_of_the_book', scenes)}\n${block('threads', threads)}\n${block('whole_story', rec.summaries.at(-1)?.text ?? '')}`;

  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];
    progress.step('Testing interpretations against the whole book', batch.length ? `${batch[0].id} to ${batch.at(-1)!.id}` : 'Setups and payoffs', b, batches.length);
    const check = (a: Answer) => {
      const bad: string[] = [];
      const seen = new Set(a.verdicts.map((v) => v.id));
      for (const i of batch) if (!seen.has(i.id) && !a.lookups.length) bad.push(`There is no verdict for ${i.id}.`);
      for (const v of a.verdicts) {
        if (!batch.some((i) => i.id === v.id)) bad.push(`${v.id} was not in the list to check.`);
        if (v.verdict === 'open' && !v.question.trim()) bad.push(`${v.id} needs the question it leaves open.`);
      }
      for (const r of [...a.verdicts, ...a.added].flatMap((x) => x.refs)) if (!project.checkRef(r).verified) bad.push(`The words "${r.quote.slice(0, 80)}" are not in ${r.pid}.`);
      return bad;
    };
    const list = batch.map((i) => `${i.id} [${i.type}, ${i.basis}] ${i.reading}${i.alternatives ? ` | Alternatives: ${i.alternatives}` : ''} | Seen in ${i.refs.map((r) => r.pid).join(', ')}`).join('\n');
    const pids = uniq(batch.flatMap((i) => i.refs.map((r) => r.pid)));
    const passages = around(project, pids);
    const base = [
      { text: shared, cache: true },
      { text: `${block('to_check', list)}\n\nOriginal passages:\n${bookText(passages)}` },
    ];
    const q = { stage: 'crosscheck', label: `Cross-check ${b + 1} of ${batches.length}`, system: `${EDITOR}\n\n${TASK}`, schema, check };
    let a = await ask<Answer>(ctx, { ...q, parts: base });
    if (a.lookups.length) {
      const extra = lookup(project, a.lookups, new Set(passages.map((p) => p.id)));
      a = await ask<Answer>(ctx, {
        ...q, label: `${q.label}, with more passages`,
        parts: [...base, { text: `Passages you asked for (${a.lookups.join('; ')}):\n${bookText(extra)}\n\nNow give your verdicts. Leave lookups empty.` }],
        check: (x) => check({ ...x, lookups: [] }),
      });
    }
    apply(project, a, batch[0]?.unit ?? '');
    for (const i of batch) i.checked = now();
    await project.save('records', 'flags');
  }
  rec.crossCheckedAt = now();
  finish(ctx, 'crosscheck');
  await project.save('records', 'checkpoints', 'requests');
  progress.step('Testing interpretations against the whole book', 'Finished', batches.length, batches.length);
}

/** The cited paragraphs with one neighbour on each side. */
export function around(project: Project, pids: string[], reach = 1) {
  const want = new Set<number>();
  for (const id of pids) {
    const at = project.position(id);
    if (at >= 0) for (let d = -reach; d <= reach; d++) want.add(at + d);
  }
  return project.storyParagraphs().map((x) => x.p).filter((p) => want.has(project.position(p.id)));
}

export function lookup(project: Project, wants: string[], have: Set<string>) {
  const found = wants.slice(0, 6).flatMap((w) => {
    const ids = w.match(/c\d+\.p\d+/g);
    return ids ? around(project, ids) : project.search(w, 4);
  });
  return uniq(found).filter((p) => !have.has(p.id)).sort((a, b) => project.position(a.id) - project.position(b.id));
}

function apply(project: Project, a: Answer, unit: string) {
  const rec = project.records;
  for (const v of a.verdicts) {
    const refs = v.refs.map((r) => project.checkRef(r));
    if (v.verdict === 'revised') reviseInterpretation(project, v.id, { reading: v.reading, basis: v.basis, reason: v.reason, refs }, 'model');
    if (v.verdict === 'open') {
      const i = rec.interpretations.find((x) => x.id === v.id);
      if (i && !i.userDecision) {
        i.toSettle = v.question;
        delete i.resolvedAt;
        if (i.basis === 'explicit' || i.basis === 'interpretation') i.basis = 'conflicting';
      }
    }
  }
  for (const l of a.links) {
    const x = rec.threads.find((t) => t.id === l.from);
    const y = rec.threads.find((t) => t.id === l.to);
    if (!x || !y || x === y) continue;
    x.linkedTo = uniq([...x.linkedTo, y.id]);
    y.linkedTo = uniq([...y.linkedTo, x.id]);
  }
  for (const n of a.added) {
    const refs = n.refs.map((r) => project.checkRef(r));
    if (rec.interpretations.some((i) => i.reading === n.reading)) continue;
    const basis = honest(n.basis, refs);
    rec.interpretations.push({
      id: project.nextId('I'), unit, type: n.type, reading: n.reading, basis, refs, alternatives: n.alternatives, whyItMatters: n.why_it_matters, checked: now(),
      history: [{ at: now(), by: 'model', reading: n.reading, basis, reason: 'Found when checking the whole book' }],
    });
  }
}
