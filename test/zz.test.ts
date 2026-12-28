import { appendFileSync } from 'node:fs';
import { test } from 'vitest';
import { mechanical } from './support/answers';
import { drafted } from './support/drafted';
import { run } from './support/harness';
const log = (...a: unknown[]) => appendFileSync('/tmp/zz.txt', a.map((x) => typeof x === 'string' ? x : JSON.stringify(x, null, 1)).join(' ') + '\n');
test('x', async () => {
  const { app, id } = await drafted(mechanical);
  const x = await run(app, id, 'agents');
  log(JSON.stringify(x.agents.issues.map((i) => [i.title, i.problem, i.scenes, i.status])), JSON.stringify(x.plan!.scenes.map((s) => [s.id, s.minutes])), x.agents.runs.at(-1));
  log(x.recovery.steps.filter((y) => y.state !== 'done').map((y) => [y.id, y.state, y.detail]));
  log(x.recovery.steps.map((y) => y.id).join(' '));
});
