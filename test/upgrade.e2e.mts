/**
 * Checks that updating the installed program keeps everything the user had.
 *
 *   tsx test/upgrade.e2e.mts seed <folder>     the older program's own window test has just run, with TMP set to <folder>. Its
 *                                              settings, key and projects are moved to where a real user has them.
 *   tsx test/upgrade.e2e.mts before <folder>   with the older program installed: notes what it holds, and leaves one job unfinished
 *   tsx test/upgrade.e2e.mts after <folder>    with this version installed over it: compares, resumes and continues the work
 *
 * VFS_APP is the installed program and VFS_FROM the older version. Only made-up books are used, and the AI service is a stand-in.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright';
import { kindOf, mechanical, roleOf, scenesIn } from './support/answers';
import { fakeService } from './support/fakeService';
import { root } from './support/harness';

const [phase, folder] = process.argv.slice(2);
const from = process.env.VFS_FROM!;
/** From 1.3.0 on, six agents approve and the brief has locks. */
const six = !/^1\.[12]\./.test(from);
const now = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version as string;
const installed = process.env.VFS_APP;
const win = process.platform === 'win32';
const SECRET = 'sk-test-THIS-MUST-NOT-LEAK';
/** On Windows these are the program's own default folders, so the installer meets them as it would on a real computer. */
const documents = win ? spawnSync('powershell', ['-NoProfile', '-Command', '[Environment]::GetFolderPath("MyDocuments")'], { encoding: 'utf8' }).stdout.trim() : path.join(folder, 'home');
const data = win ? path.join(process.env.APPDATA!, 'VistaFlix Screenwriter') : path.join(documents, 'data');
const projects = path.join(documents, 'VistaFlix Screenwriter');
const notes = path.join(folder, 'before.json');
const shots = path.join(root, 'test-results/upgrade');
mkdirSync(shots, { recursive: true });

let app!: ElectronApplication;
let w!: Page;
const faults: string[] = [];
let slow = 0;
const service = await fakeService(async (r) => {
  if (slow && kindOf(r) === 'agentReview') await new Promise((ok) => setTimeout(ok, slow));
  const a = mechanical(r) as any;
  // The older version asks for fewer things, and takes answers about those only.
  if (r.schema.properties && !r.schema.properties.own_field) delete a.own_field;
  const known: string[] | undefined = r.schema.properties?.areas?.items?.properties?.area?.enum;
  if (known) a.areas = a.areas.filter((x: { area: string }) => known.includes(x.area));
  return a;
}, 45871);
const base = `${service.url}/v1`;

async function open() {
  app = await _electron.launch({
    executablePath: installed ?? (createRequire(import.meta.url)('electron') as string),
    args: [...(win ? [] : ['--no-sandbox', '--password-store=basic']), ...(installed ? [] : [process.env.VFS_ROOT ?? root])],
    env: { ...process.env, ...(win ? {} : { VFS_DATA_DIR: data, VFS_DOCUMENTS_DIR: documents }) } as Record<string, string>, timeout: 90_000,
  });
  w = await app.firstWindow();
  w.setDefaultTimeout(20_000);
  w.on('pageerror', (e) => faults.push(e.message));
  w.on('console', (m) => { if (m.type() === 'error') faults.push(m.text()); });
  await w.waitForSelector('h1');
  assert.equal(path.resolve(await app.evaluate(({ app: a }) => a.getPath('userData'))), path.resolve(data));
  await call('library');
}
const call = <T = any,>(m: string, ...a: unknown[]) => w.evaluate(async ([x, y]) => { const r = await (window as any).desktop.call(x, y); if (!r.ok) throw new Error(r.message); return r.value; }, [m, a] as const) as Promise<T>;
const version = () => app.evaluate(({ app: a }) => a.getVersion());
const nav = (v: string) => w.locator(`[data-testid="nav-${v}"]`).first().click();
async function until(what: string, f: () => Promise<boolean>, seconds = 300) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await f()) return;
  throw new Error(`waited ${seconds}s for: ${what}`);
}
async function run(id: string, start: () => Promise<unknown>) {
  await start();
  await until('the job to end', async () => !['running', 'pausing'].includes((await call('snapshot', id)).job.status));
  const j = (await call('snapshot', id)).job;
  assert.equal(j.status, 'done', `${j.kind} ${j.status}: ${j.error?.message}`);
}
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const print = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
const pick = (o: any, keys: string[]) => Object.fromEntries(keys.map((k) => [k, o?.[k]]));

/** Everything in a project that belongs to the user or was paid for, as the program reports it. */
async function holdings(id: string) {
  const s = await call('snapshot', id);
  const text = s.book ? await Promise.all(s.book.chapters.map((c: any) => call('chapter', id, c.id))) : [];
  return JSON.parse(JSON.stringify({
    name: s.meta.name, dir: s.dir, spendLimit: s.meta.spendLimit, consent: s.meta.consent?.host,
    book: createHash('sha256').update(JSON.stringify(text.flat().map((p: any) => [p.id, p.text]))).digest('hex'), format: s.book?.format,
    bible: s.bible?.entries.map((e: any) => pick(e, ['id', 'summary', 'mustPreserve', 'editedByUser'])), brief: s.brief, scenes: s.approvedPlan?.scenes.map((x: any) => pick(x, ['id', 'heading', 'purpose'])),
    drafts: s.drafts.map((d: any) => ({ scene: d.sceneId, current: d.current, versions: d.versions.map((v: any) => ({ v: v.v, elements: v.elements.map((e: any) => [e.type, e.text]) })) })),
    agents: s.agents && {
      studies: s.agents.studies.map((x: any) => x.agent), reviews: s.agents.reviews.map((r: any) => pick(r, ['agent', 'revision', 'decision', 'scriptHash'])),
      issues: s.agents.issues.map((i: any) => pick(i, ['id', 'title', 'status', 'severity', 'problem'])), questions: s.agents.questions.map((q: any) => pick(q, ['id', 'ask', 'answer'])),
      revisions: s.agents.revisions.map((r: any) => pick(r, ['id', 'scriptHash'])), proposals: s.agents.proposals.length, runs: s.agents.runs.length, limits: pick(s.agents.limits, ['maxRounds', 'spend', 'requests']),
    },
    checks: s.review.findings?.length, backups: (await call('backups', id)).length, exported: (await call('lastExport', id))?.files.map((f: any) => f.name) ?? null, job: s.job && pick(s.job, ['kind', 'status']),
  }));
}
/** Files that no update may touch: imported books, exports, backups and the saved answers that were paid for. */
const fixed = () => Object.fromEntries(walk(projects).filter((f) => /[\\/](exports|backups|calls)[\\/]/.test(f) || /[\\/]source[\\/]original/.test(f)).map((f) => [path.relative(projects, f), print(f)]));
const kill = async () => {
  const gone = new Promise((r) => app.process().once('exit', r));
  if (win) spawnSync('taskkill', ['/PID', String(app.process().pid), '/T', '/F']);
  else app.process().kill('SIGKILL');
  await gone;
  await new Promise((r) => setTimeout(r, win ? 4000 : 1000));
};
const VIEWS = ['library', 'overview', 'recovery', 'import', 'reader', 'readings', 'bible', 'design', 'plan', 'script', 'guide', 'review', 'export', 'agents', 'research', 'settings'];
const says = (t: string) => console.log(`ok    ${t}`);

let ok = false;
try {
  if (phase === 'seed') {
    const made = readdirSync(folder).find((f) => f.startsWith('vfs-app-') && existsSync(path.join(folder, f, 'data', 'settings.json')));
    assert.ok(made, 'the older program left no folder');
    for (const d of [data, projects]) assert.ok(!existsSync(d) || !readdirSync(d).length || process.env.CI, `${d} is in use`);
    cpSync(path.join(folder, made, 'data'), data, { recursive: true, force: true });
    cpSync(path.join(folder, made, 'VistaFlix Screenwriter'), projects, { recursive: true, force: true });
    const f = path.join(data, 'settings.json');
    const s = JSON.parse(readFileSync(f, 'utf8'));
    writeFileSync(f, JSON.stringify({ ...s, projectsRoot: projects, provider: { ...s.provider, baseUrl: base } }, null, 1));
    says(`settings and ${readdirSync(projects).length} projects are where a user has them`);
  }

  if (phase === 'before') {
    await open();
    assert.equal(await version(), from);
    // Changing the service's address removes the key, and one of the older tests ends that way. The user then enters it again.
    if (win && !(await call('getSettings')).hasKey) await call('setKey', SECRET);
    let all = await call<any[]>('library');
    // The restored copy of the finished project gets an edit and a review that never ends.
    const main = all.find((p) => p.name === 'Harbor' && path.basename(p.dir) === 'Harbor');
    let copy = all.find((p) => p.name === 'Harbor' && path.basename(p.dir) !== 'Harbor');
    if (main && !copy) { // from 1.3.0 on, the window test leaves a copy of another project
      const made = await call('restoreBackup', main.id, (await call('backups', main.id))[0].name);
      all = await call<any[]>('library');
      copy = all.find((p) => p.id === made);
    }
    assert.ok(main && copy);
    const s = await call('snapshot', copy.id);
    const d = s.drafts[2];
    const elements = structuredClone(d.versions.find((v: any) => v.v === d.current).elements);
    elements.find((e: any) => e.type === 'action').text = 'The lamp is out. Written by the user before the update.';
    await call('saveScene', copy.id, d.sceneId, elements, 'Mine');
    const reviews = (await call('snapshot', copy.id)).agents.reviews.length;
    slow = 1200;
    await call('consent', copy.id);
    await call('startJob', copy.id, 'agents', {});
    await until('two finished reviews', async () => {
      const { job, agents } = await call('snapshot', copy.id);
      assert.notEqual(job.status, 'failed', job.error?.message);
      return agents.reviews.length >= reviews + 2;
    }, 90);
    await kill();
    slow = 0;
    await open();
    const held: Record<string, unknown> = {};
    for (const p of all) held[p.id] = await holdings(p.id);
    assert.equal((held[copy.id] as any).job.status, 'interrupted');
    const settings = await call('getSettings');
    if (win) assert.equal(settings.hasKey, true, 'the older version does not see its key');
    const m = await call('snapshot', main.id);
    const standing = [m.consensus.approvals.length, m.consensus.approved, m.status.complete];
    await app.close();
    writeFileSync(notes, JSON.stringify({ standing, settings, held, main: main.id, copy: copy.id, edited: d.sceneId, fixed: fixed() }));
    says(`${from} holds ${all.length} projects, ${Object.keys(fixed()).length} files that must not change, and one unfinished review`);
  }

  if (phase === 'after') {
    const was = JSON.parse(readFileSync(notes, 'utf8'));
    await open();
    assert.equal(await version(), now);
    says(`the updated program says it is ${now}`);
    const settings = await call('getSettings');
    for (const k of Object.keys(was.settings)) assert.deepEqual(settings[k], was.settings[k], `the setting ${k} changed`);
    says(`settings are kept${settings.hasKey ? ', and so is the saved key' : ' (no key can be stored on this system)'}`);
    assert.deepEqual((await call<any[]>('library')).map((p) => p.id).sort(), Object.keys(was.held).sort());
    for (const [id, h] of Object.entries<any>(was.held)) {
      const has = await holdings(id);
      // What the user had written into the brief is now also locked, so that no agent changes it.
      if (h.brief && !six) { assert.ok(has.brief.locked.length > 0); delete has.brief.locked; }
      assert.deepEqual(has, h, `${h.name} is not as it was`);
    }
    assert.deepEqual(fixed(), was.fixed);
    says('books, bibles, plans, every scene version, reviews, ledger, answers, exports and backups are as they were');

    let s = await call('snapshot', was.main);
    // Something the user accepted before the app asked why is on record as theirs, and no longer stands in for a review.
    const accepted = Object.entries<any>(s.councils).filter(([, c]) => c.byUser).map(([k]) => k);
    for (const k of accepted) assert.equal(s.councils[k].approved, false, `${k} is called approved`);
    if (six) {
      assert.deepEqual([s.consensus.approvals.length, s.consensus.approved], was.standing.slice(0, 2));
      assert.equal(s.status.complete, was.standing[2] && !accepted.length, s.status.outstanding.join(' '));
      says(`the finished project still has its ${s.consensus.approvals.length} approvals${accepted.length ? `, and ${accepted.join(' and ')} wait for their review` : ''}`);
    } else {
      assert.equal(s.consensus.approvals.length, 5);
      assert.equal(s.consensus.approved, false);
      assert.equal(s.status.complete, false);
      assert.ok(Object.values<any>(s.councils).every((c) => c.state !== 'approved'));
      says('five old approvals stay on record as five, and nothing is called approved by six');
    }

    for (const [id, h] of Object.entries<any>(was.held).filter(([, x]) => x.drafts.length)) {
      await nav('library');
      await w.locator('.card').filter({ has: w.getByText(h.name, { exact: true }) }).nth(id === was.main && was.held[was.copy].name === 'Harbor' ? 1 : 0).click();
      for (const v of VIEWS) {
        await nav(v);
        await w.waitForTimeout(150);
        await w.screenshot({ path: path.join(shots, `${from}-${path.basename(h.dir)}-${v}.png`) });
      }
    }
    assert.deepEqual(faults, []);
    says('every screen opens on the old projects without an error');

    const open5 = was.held[was.copy].agents.reviews;
    const last = open5.at(-1).revision;
    const done = open5.filter((r: any) => r.revision === last).map((r: any) => r.agent);
    if ((await call('snapshot', was.copy)).recovery.uncertain.length) await call('acceptRetry', was.copy);
    await run(was.copy, () => call('resumeJob', was.copy));
    const asked = service.seen.filter((r) => kindOf(r) === 'agentReview').map((r) => roleOf(r));
    for (const a of done) assert.ok(!asked.includes(a), `${a} was asked again for a review it had finished`);
    s = await call('snapshot', was.copy);
    assert.match(JSON.stringify(s.drafts.find((d: any) => d.sceneId === was.edited)), /Written by the user before the update/);
    says(`the review left unfinished in ${from} is resumed, without asking again for the ${done.length} that were done`);

    const n = service.seen.length;
    await call('consent', was.main);
    await run(was.main, () => call('startJob', was.main, 'prepare', {}));
    s = await call('snapshot', was.main);
    const kinds = service.seen.slice(n).map((r) => kindOf(r));
    console.log(`      requests: ${JSON.stringify(kinds.reduce((a, k) => ({ ...a, [k]: (a[k] ?? 0) + 1 }), {} as Record<string, number>))}`);
    assert.ok(!kinds.some((k) => ['read', 'bible', 'structure', 'sequence', 'draft'].includes(k)), 'work finished in the older version was asked for again');
    // A plan the council had approved is not sent through steps that did not exist then. Any other gets them now.
    const steps = ['mandate', 'outline', 'beats', 'treatment'];
    const inOrder = steps.every((k) => s.councils[k].state !== 'none');
    for (const [k, c] of Object.entries<any>(s.councils)) {
      console.log(`      ${k}: ${c.state}, ${c.approvals.length} approvals`);
      if (!inOrder && steps.includes(k)) { assert.equal(c.state, 'none', k); continue; }
      assert.deepEqual([k, c.state, new Set(c.approvals.map((x: any) => x.agent ?? x)).size], [k, 'approved', 6], c.why.join(' '));
    }
    assert.deepEqual([s.consensus.approved, s.consensus.approvals.length], [true, 6]);
    assert.equal(s.status.complete, true, s.status.outstanding.join(' '));
    assert.deepEqual(JSON.parse(JSON.stringify(s.agents.reviews.slice(0, was.held[was.main].agents.reviews.length).map((r: any) => pick(r, ['agent', 'revision', 'decision', 'scriptHash'])))), was.held[was.main].agents.reviews);
    for (const e of was.held[was.main].bible.filter((x: any) => x.editedByUser)) assert.equal(s.bible.entries.find((x: any) => x.id === e.id).summary, e.summary);
    for (const k of ['runtime', 'audience', 'genre', 'tone', 'fidelity']) assert.equal(s.brief[k], was.held[was.main].brief[k], `the brief's ${k} was changed`);
    for (const d of was.held[was.main].drafts) assert.deepEqual(s.drafts.find((x: any) => x.sceneId === d.scene).versions.slice(0, d.versions.length).map((v: any) => v.elements.map((e: any) => [e.type, e.text])), d.versions.map((v: any) => v.elements));
    for (const g of s.guide.sections) {
      const d = s.drafts.find((x: any) => x.sceneId === g.scene);
      assert.deepEqual(g.lines.map((l: any) => l.text), d.versions.find((v: any) => v.v === d.current).elements.filter((e: any) => e.type === 'dialogue').map((e: any) => e.text));
    }
    if (settings.hasKey) assert.ok(service.seen.every((r) => r.key === SECRET), 'the key does not open after the update');
    assert.equal(await w.title(), 'VistaFlix Studio Screenwriter');
    says('the old project goes on to six approvals and an Editor Guide, and keeps the user\'s own words');

    await nav('library');
    await w.locator('.card').filter({ has: w.getByText('Harbor', { exact: true }) }).first().waitFor();
    await app.close();
    await open();
    const again = await call('snapshot', was.main);
    for (const k of ['drafts', 'bible', 'design', 'guide']) assert.deepEqual(again[k], s[k], `${k} was not kept after a restart`);
    assert.equal(again.status.complete, true);
    const before = service.seen.length;
    await run(was.main, () => call('startJob', was.main, 'prepare', {}));
    assert.deepEqual(service.seen.slice(before).map((r) => `${kindOf(r)} ${scenesIn(r).length}`), [], 'finished work was asked for again after a restart');
    says('a restart brings everything back, and nothing finished is asked for twice');
    assert.deepEqual(faults, []);
    await app.close();
    assert.deepEqual(walk(data).concat(walk(projects)).filter((f) => { try { return readFileSync(f).includes(SECRET); } catch { return false; } }), []);
    says('the key is nowhere in readable form');
  }
  ok = true;
} catch (e) {
  console.error(e);
  console.error('window errors:', faults);
  await w?.screenshot({ path: path.join(shots, 'failure.png') }).catch(() => {});
  app?.process().kill('SIGKILL');
} finally {
  await service.close();
  process.exit(ok ? 0 : 1);
}
