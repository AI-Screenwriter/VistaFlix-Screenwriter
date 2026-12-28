import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { AGENTS } from '../../src/shared/agents';
import { inField, RESPONSIBLE } from '../../src/shared/approval';
import type { AgentKey, AreaKey, ArtifactKey } from '../../src/shared/types';
import { approval, councilApproval, councilOn, kindOf, mechanical, roleOf } from './answers';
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
  await app.accept(id, 'reading');
  await run(app, id, 'study');
  if (opts.upTo === 'study') return { app, id, s, dir, scene: '', other: '' };
  await run(app, id, 'bible');
  await app.accept(id, 'bible');
  await run(app, id, 'brief');
  await app.saveBrief(id, { ...app.snapshot(id).brief!, runtime: 12, locked: ['runtime'] });
  await run(app, id, 'plan');
  const pl = app.snapshot(id).plan!;
  await app.accept(id, 'plan');
  await run(app, id, 'draft');
  return { app, id, s, dir, scene: pl.scenes[0].id, other: pl.scenes[1]?.id };
}
export const issue = (scene: string, over: Record<string, unknown> = {}) => ({
  area: 'dialogue', severity: 'major', requirement: 'character-knowledge', title: 'The line explains itself', scenes: [scene], quotes: [{ scene, quote: 'THE NARRATOR, 40, sits by a window' }], source: [], problem: 'UNIQUE-OBJECTION', effect: 'The audience stops listening.', correction: 'Cut it.', affected: [], needs_later_source: false, same_as: '', ground: 'none', what_changed: '', ...over,
});
/** An agent opposes only in its own field. A defect it proves elsewhere is raised beside its support for the specialist. */
export const ballot = (who: AgentKey, on: ArtifactKey | 'screenplay', x: object) => (inField(who, RESPONSIBLE[on], (x as { area: AreaKey }).area) ? 'revision' : 'supports');
/** The named agent objects the first time it reads the script and is satisfied once its issue is dealt with. */
export const objects = (who: AgentKey, make: (s: Seen) => object, first: { done: boolean } = { done: false }): Responder => (r) => {
  if (kindOf(r) === 'agentReview' && roleOf(r) === who && !first.done) {
    first.done = true;
    const x = make(r);
    return { ...approval(r), decision: ballot(who, 'screenplay', x), issues: [x] };
  }
  return mechanical(r);
};
export const firstScene = (s: Seen) => s.text.match(/\[(SC\d+)\]\n/)![1];
/** A project with its book and its brief, and nothing else. */
export async function fresh(r: Responder, only = 'Chapter 1', runtime = 6) {
  const s = await fakeService(r);
  close.push(s.close);
  const { app, dir } = await makeApp(s.url);
  const id = await app.createProject('Harbor');
  const f = path.join(tmp(), 'Harbor.txt');
  writeFileSync(f, txt());
  await run(app, id, 'ingest', { file: f });
  for (const c of app.snapshot(id).book!.chapters) if (only && c.title !== only) await app.setIncluded(id, c.id, false);
  await app.saveBrief(id, { runtime, audience: '', genre: '', tone: '', fidelity: 'balanced', boundaries: '', scope: '', essentials: '', locked: ['runtime'] });
  return { app, id, s, dir };
}
/** An objection an agent raises while the six review something other than the screenplay. */
export const complaint = (items: string[], over: Record<string, unknown> = {}) => ({ area: 'fidelity', severity: 'major', title: 'This is not right yet', items, requirement: 'source-fidelity', quotes: [], source: [], problem: 'COUNCIL-OBJECTION', effect: 'The film would go wrong.', correction: 'Put it right.', same_as: '', ground: 'none', what_changed: '', ...over });
/** Words of the item as the agent sees them, so that an objection can show what it means. */
export const itemWords = (s: Seen, id: string) => ({ item: id, quote: (s.text.match(new RegExp(`^${id}[ :].*$`, 'm'))?.[0] ?? '').split(/\s+/).slice(0, 8).join(' ') });
/** The same objection with the evidence that the app asks for. */
export const shown = (s: Seen, x: { items: string[]; quotes: unknown[]; source: unknown[] }) => ({ ...x, quotes: x.quotes.length || x.source.length ? x.quotes : x.items.slice(0, 1).map((i) => itemWords(s, i)) });
/** One agent objects to one artifact the first time it reads it. */
export const objectsTo = (key: ArtifactKey, who: AgentKey, make: (s: Seen) => object, then: Responder = mechanical): Responder => {
  let done = false;
  return (r, n) => {
    if (kindOf(r) === 'council' && councilOn(r).key === key && roleOf(r) === who && !done) { done = true; const x = make(r); return { ...councilApproval(r), decision: ballot(who, key, x), issues: [shown(r, x as never)] }; }
    return then(r, n);
  };
};
