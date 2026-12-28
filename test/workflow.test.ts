import { cpSync } from 'node:fs';
import { afterEach, expect, test } from 'vitest';
import { mechanical } from './support/answers';
import { REPORT_TITLE } from '../src/engine/exports/reports';
import { asked, closeAll, fresh } from './support/drafted';
import { run } from './support/harness';

afterEach(closeAll);

test('one start takes the book to an approved screenplay and guide without another click', async () => {
  const { app, id, s } = await fresh(mechanical);
  const x = await run(app, id, 'prepare');
  expect(x.job!.outcome).toMatchObject({ state: 'finished', text: 'The screenplay, its designs and its Editor Guide are approved.' });
  for (const k of ['reading', 'bible', 'mandate', 'outline', 'beats', 'treatment', 'plan', 'design', 'guide'] as const) expect([k, x.councils[k].state]).toEqual([k, 'approved']);
  expect(x.consensus.approved).toBe(true);
  expect(x.status.outstanding).toEqual([]);
  expect(x.status.complete).toBe(true);
  // A second start finds everything in place and asks nothing.
  const n = s.seen.length;
  await run(app, id, 'prepare');
  expect(s.seen.length).toBe(n);
  expect(asked(s.seen, 'council').length).toBeGreaterThanOrEqual(30);
  await run(app, id, 'export', { script: ['pdf', 'docx', 'fountain', 'fdx'], reports: Object.keys(REPORT_TITLE), guide: ['pdf', 'docx'], sourceMap: true, sceneNumbers: true, writer: '', contact: '' });
  const out = (await app.lastExport(id))!;
  expect(out.guide).toEqual({ id: 'GR001', screenplay: 'V001', approved: true, scenes: null });
  expect(out.files.map((f) => f.name)).toContain('Harbor V001 - Editor Guide GR001.pdf');
  if (process.env.KEEP) cpSync(out.folder, process.env.KEEP, { recursive: true });
});
