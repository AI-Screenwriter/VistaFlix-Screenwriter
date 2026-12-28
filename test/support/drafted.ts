import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { AGENTS } from '../../src/shared/agents';
import type { AgentKey } from '../../src/shared/types';
import { approval, kindOf, mechanical, roleOf } from './answers';
import { txt } from './books';
import { fakeService, type Responder, type Seen } from './fakeService';
import { makeApp, run, tmp } from './harness';

export const close: (() => Promise<void>)[] = [];
export async function closeAll() { for (const c of close.splice(0)) await c(); }

export const KEYS = AGENTS.map((a) => a.key);
export const asked = (seen: Seen[], kind: string) => seen.filter((x) => kindOf(x) === kind);
export const revisionIn = (s: Seen) => s.text.match(/Review revision (V\d+) now/)![1];

/** A project with every scene written, ready for the agents. */
export async function drafted(r: Responder, opts: { only?: string; remote?: boolean; upTo?: 'read' | 'study'; text?: string } = {}) {
  const s = await fakeService(r);
  close.push(s.close);
  const { app, dir } = await makeApp(opts.remote ? s.remote : s.url);
  const id = await app.createProject('Harbor');
  const f = path.join(tmp(), 'Harbor.txt');
  writeFileSync(f, opts.text ?? txt());
  await run(app, id, 'ingest', { file: f });
  if (opts.only) for (const c of app.snapshot(id).book!.chapters) if (c.title !== opts.only) await app.setIncluded(id, c.id, false);
  await app.consent(id);
  await run(app, id, 'read');
  if (opts.upTo === 'read') return { app, id, s, dir, scene: '', other: '' };
  await run(app, id, 'study');
  if (opts.upTo === 'study') return { app, id, s, dir, scene: '', other: '' };
  for (const q of app.snapshot(id).agents.questions.filter((x) => !x.answer)) await app.answerQuestion(id, q.id, q.options[0].label);
  await run(app, id, 'bible');
  await app.confirmBible(id);
  await run(app, id, 'brief');
  await app.saveBrief(id, { ...app.snapshot(id).brief!, runtime: 12 });
  await run(app, id, 'plan');
  const pl = app.snapshot(id).plan!;
  await app.decide(id, [...pl.scenes, ...pl.omissions].map((x) => x.id), 'approved');
  await app.approvePlan(id);
  await run(app, id, 'draft');
  return { app, id, s, dir, scene: pl.scenes[0].id, other: pl.scenes[1]?.id };
}
export const issue = (scene: string, over: Record<string, unknown> = {}) => ({
  area: 'dialogue', severity: 'major', title: 'The line explains itself', scenes: [scene], quotes: [{ scene, quote: 'THE NARRATOR, 40, sits by a window' }], source: [], problem: 'UNIQUE-OBJECTION', effect: 'The audience stops listening.', correction: 'Cut it.', affected: [], needs_later_source: false, same_as: '', ground: 'none', what_changed: '', ...over,
});
/** The named agent objects the first time it reads the script and is satisfied once its issue is dealt with. */
export const objects = (who: AgentKey, make: (s: Seen) => object, first: { done: boolean } = { done: false }): Responder => (r) => {
  if (kindOf(r) === 'agentReview' && roleOf(r) === who && !first.done) {
    first.done = true;
    return { ...approval(r), decision: 'revision', issues: [make(r)] };
  }
  return mechanical(r);
};
export const firstScene = (s: Seen) => s.text.match(/\[(SC\d+)\]\n/)![1];
