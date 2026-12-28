import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { kindOf, mechanical } from './support/answers';
import { txt } from './support/books';
import { asked, close, closeAll } from './support/drafted';
import { fakeService, type Responder } from './support/fakeService';
import { makeApp, run, tmp } from './support/harness';

afterEach(closeAll);

export async function fresh(r: Responder, only = 'Chapter 1') {
  const s = await fakeService(r);
  close.push(s.close);
  const { app, dir } = await makeApp(s.url);
  const id = await app.createProject('Harbor');
  const f = path.join(tmp(), 'Harbor.txt');
  writeFileSync(f, txt());
  await run(app, id, 'ingest', { file: f });
  for (const c of app.snapshot(id).book!.chapters) if (only && c.title !== only) await app.setIncluded(id, c.id, false);
  await app.saveBrief(id, { runtime: 6, audience: '', genre: '', tone: '', fidelity: 'balanced', boundaries: '', scope: '', essentials: '', locked: ['runtime'] });
  return { app, id, s, dir };
}

test('one start takes the book to an approved screenplay and guide without another click', async () => {
  const { app, id, s } = await fresh(mechanical);
  const x = await run(app, id, 'prepare');
  expect(x.job!.outcome).toMatchObject({ state: 'finished', text: 'The screenplay and its Editor Guide are approved.' });
  for (const k of ['reading', 'bible', 'plan', 'design', 'guide'] as const) expect([k, x.councils[k].state]).toEqual([k, 'approved']);
  expect(x.consensus.approved).toBe(true);
  expect(x.status.outstanding).toEqual([]);
  expect(x.status.complete).toBe(true);
  // A second start finds everything in place and asks nothing.
  const n = s.seen.length;
  await run(app, id, 'prepare');
  expect(s.seen.length).toBe(n);
  expect(asked(s.seen, 'council').length).toBeGreaterThanOrEqual(30);
  void kindOf;
});
