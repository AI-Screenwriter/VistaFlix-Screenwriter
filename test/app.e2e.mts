/**
 * Drives the real window of the app, as a person would, from an empty library to exported files.
 * The AI service is a local stand-in that speaks the same protocol over HTTP.
 *
 *   npm run build && npm run test:app          tests the built source
 *   set VFS_APP to an installed .exe           tests the installed program
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright';
import { kindOf, mechanical } from './support/answers';
import { docx, epub, scanned, txt } from './support/books';
import { fakeService } from './support/fakeService';
import { root } from './support/harness';

const work = mkdtempSync(path.join(tmpdir(), 'vfs-app-'));
const shots = path.resolve(process.env.VFS_SHOTS ?? path.join(root, 'test-results/screens'));
mkdirSync(shots, { recursive: true });
const installed = process.env.VFS_APP;
const env = { ...process.env, VFS_DATA_DIR: path.join(work, 'data'), VFS_DOCUMENTS_DIR: work } as Record<string, string>;
const SECRET = 'sk-test-THIS-MUST-NOT-LEAK';

let app!: ElectronApplication;
let w!: Page;
const faults: string[] = [];
let slow = 0;
const service = await fakeService(async (r) => {
  if (kindOf(r) === 'draft' && slow) await new Promise((ok) => setTimeout(ok, slow));
  return mechanical(r);
});

const results: { name: string; ok: boolean; ms: number }[] = [];
async function step(name: string, f: () => Promise<void>) {
  const t = Date.now();
  try {
    await f();
    results.push({ name, ok: true, ms: Date.now() - t });
    console.log(`ok    ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
  } catch (e) {
    results.push({ name, ok: false, ms: Date.now() - t });
    await w?.screenshot({ path: path.join(shots, 'failure.png') }).catch(() => {});
    console.log(`FAIL  ${name}`);
    throw e;
  }
}
async function open() {
  app = await _electron.launch({ executablePath: installed ?? (createRequire(import.meta.url)('electron') as string), args: [...(process.platform === 'linux' ? ['--no-sandbox', '--password-store=basic'] : []), ...(installed ? [] : [root])], env, timeout: 90_000 });
  w = await app.firstWindow();
  w.setDefaultTimeout(installed ? 20_000 : 8_000);
  w.on('pageerror', (e) => faults.push(e.message));
  w.on('console', (m) => { if (m.type() === 'error') faults.push(m.text()); });
  await w.waitForSelector('h1');
}
const at = (id: string) => w.locator(`[data-testid="${id}"]`).first();
const click = (id: string) => at(id).click();
/** Clicks a button that is shown as unavailable, the way a person might. */
const press = (id: string) => at(id).click({ force: true });
const nav = (v: string) => click(`nav-${v}`);
const shot = (n: string) => w.screenshot({ path: path.join(shots, `${n}.png`) });
const call = <T,>(m: string, ...a: unknown[]) => w.evaluate(async ([x, y]) => { const r = await (window as any).desktop.call(x, y); if (!r.ok) throw new Error(r.message); return r.value; }, [m, a] as const) as Promise<T>;
let project = '';
const snap = () => call<any>('snapshot', project);
/** Waits for a job of this kind that began after `since`. */
async function finished(kind: string, since: string, seconds = 180) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await w.waitForTimeout(150)) {
    const j = (await snap()).job;
    if (j?.kind !== kind || j.startedAt < since) continue;
    if (j.status === 'done') return;
    if (['failed', 'stopped', 'interrupted'].includes(j.status)) throw new Error(`${kind} ${j.status}: ${j.error?.message} ${j.error?.help}`);
  }
  throw new Error(`${kind} did not finish in ${seconds}s`);
}
async function job(kind: string, start: () => Promise<unknown>) {
  const since = new Date().toISOString();
  await start();
  if (await at('launch').isVisible().catch(() => false)) await click('launch');
  await finished(kind, since);
}
/** Clicks something that opens the "what will be sent" window, then starts it. */
const sent = (kind: string, id: string) => job(kind, async () => { await click(id); await at('launch').waitFor(); });
/** Stands in for the person choosing a file in the Windows dialog. */
const choose = (f: string) => app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as never; }, f);
const file = (name: string, data: string | Uint8Array) => { const f = path.join(work, name); writeFileSync(f, data); return f; };
async function newProject(name: string, book: string) {
  await nav('library');
  await click('new-project');
  await at('question-input').fill(name);
  await click('question-ok');
  await at('choose-book').waitFor();
  project = (await call<{ id: string; name: string }[]>('library')).find((p) => p.name === name)!.id;
  await choose(book);
  await job('ingest', () => click('choose-book'));
}
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.isFile() ? [path.join(d, e.name)] : []));

/** Files that contain the key in readable form. A file the browser engine holds locked is skipped until the app has closed. */
const leaks = () => walk(work).filter((f) => { try { return readFileSync(f).includes(SECRET); } catch { return false; } });

let ok = false;
try {
  await step('starts in its own window with an empty library', async () => {
    await open();
    assert.equal(await w.title(), 'VistaFlix Screenwriter');
    assert.equal(await w.evaluate(() => typeof (window as any).require + typeof (window as any).process), 'undefinedundefined');
    if (installed) assert.equal(await app.evaluate(({ app: a }) => a.isPackaged), true);
    await shot('01-library');
  });

  await step('opens the built-in example and shows every screen', async () => {
    await click('example');
    await w.waitForSelector('.stage-list');
    for (const v of ['overview', 'import', 'reader', 'readings', 'bible', 'plan', 'script', 'review', 'export', 'settings']) {
      await nav(v);
      await w.waitForTimeout(160);
      await shot(`02-example-${v}`);
    }
  });

  await step('explains an unavailable button instead of ignoring the click', async () => {
    await nav('plan');
    await press('approve-plan');
    await w.getByText('This plan is already approved.').first().waitFor();
  });

  await step('saves the service settings and keeps the key encrypted', async () => {
    await nav('settings');
    await w.getByLabel('Service', { exact: true }).selectOption('openai-compatible');
    await at('base-url').fill(`${service.url}/v1`);
    await w.getByLabel('Model name').fill('stand-in');
    await click('save-settings');
    const vault = (await call<{ canStoreKey: boolean }>('getSettings')).canStoreKey;
    assert.ok(vault || process.platform !== 'win32', 'Windows did not offer encryption');
    if (vault) {
      await at('key').fill(SECRET);
      await click('save-key');
      await w.getByText('A key is saved, encrypted by Windows').waitFor();
      assert.ok(walk(work).some((f) => f.endsWith('service-key.bin')));
    } else console.log('      no encryption on this system, key storage not tested');
    await click('test');
    await w.locator('p[role=status]').filter({ hasNotText: 'Testing' }).waitFor();
    assert.deepEqual(leaks(), [], 'the key was written in readable form');
    await shot('03-settings');
  });

  await step('imports EPUB and Word books', async () => {
    await newProject('Epub book', file('book.epub', await epub()));
    assert.equal((await snap()).book.format, 'epub');
    await newProject('Word book', file('book.docx', await docx()));
    assert.equal((await snap()).book.format, 'docx');
  });

  await step('finds a scanned page, refuses to read past it, and recognizes its text', async () => {
    await newProject('Scanned book', file('scan.pdf', await scanned(['The keeper of the lighthouse had seen the storm', 'coming since noon and had said so to everyone.'])));
    assert.deepEqual((await snap()).book.imagePages, [2]);
    await w.getByRole('button', { name: 'Read the book' }).click({ force: true });
    assert.equal(await at('launch').isVisible(), false);
    await shot('04-scanned');
    await job('ocr', () => w.getByRole('button', { name: 'Recognize scanned pages' }).click());
    const c = (await snap()).book.chapters.map((x: { id: string }) => x.id);
    const text = (await Promise.all(c.map((id: string) => call<{ text: string }[]>('chapter', project, id)))).flat().map((p) => p.text).join(' ');
    assert.match(text, /lighthouse had seen the storm/i);
    await shot('05-recognized');
  });

  await step('imports a text book and reads all of it', async () => {
    await newProject('Harbor', file('harbor.txt', txt()));
    await shot('06-import');
    await nav('overview');
    await sent('read', 'next');
    const s = await snap();
    assert.ok(Object.values(s.derived.readChapters).every((x) => x === 1));
  });

  await step('builds the story bible, takes a correction, and waits for confirmation', async () => {
    await nav('overview');
    await sent('bible', 'next');
    await nav('bible');
    await click('edit-entry');
    await at('entry-summary').fill('Corrected by the user.');
    await click('save-entry');
    await w.getByText('Corrected by the user.').first().waitFor();
    await at('must-preserve').click();
    await w.locator('[data-testid=must-preserve]:checked').waitFor();
    await shot('07-bible');
    await click('confirm-bible');
    await at('confirm-bible').and(w.locator('[aria-disabled=true]')).waitFor();
    const b = (await snap()).bible;
    assert.ok(b.confirmedAt);
    assert.ok(b.entries.some((e: any) => e.summary === 'Corrected by the user.' && e.mustPreserve), 'a second quick change undid the first');
  });

  await step('makes a plan and writes nothing before it is approved', async () => {
    await nav('plan');
    await at('runtime').fill('6');
    await at('audience').fill('Adults');
    await at('genre').fill('Drama');
    await at('tone').fill('Plain');
    await click('save-brief');
    await w.locator('[data-testid=make-plan][aria-disabled=false]').waitFor();
    await sent('plan', 'make-plan');
    await nav('script');
    await press('write');
    assert.equal(await at('launch').isVisible(), false);
    assert.equal((await snap()).drafts.length, 0);
    await nav('plan');
    await w.getByRole('tab', { name: /Scenes/ }).click();
    await press('approve-plan');
    assert.equal((await snap()).approvedPlan ?? null, null, 'approved with decisions still open');
    await shot('08-plan-waiting');
    await w.getByRole('button', { name: 'Agree to all minor items' }).click({ force: true });
    for (const x of (await snap()).plan.scenes.filter((y: any) => y.major)) { await click(`item-${x.id}`); await click('agree'); await w.waitForTimeout(150); }
    if ((await snap()).plan.omissions.length) {
      await w.getByRole('tab', { name: /Left out/ }).click();
      await w.getByRole('button', { name: 'Agree to all minor items' }).click({ force: true });
    }
    await w.locator('[data-testid=approve-plan][aria-disabled=false]').waitFor();
    await click('approve-plan');
    await w.getByRole('button', { name: 'Approved' }).waitFor();
    assert.ok((await snap()).approvedPlan);
  });

  await step('keeps finished scenes when the program is killed, and resumes', async () => {
    await nav('script');
    slow = 700;
    await click('write');
    await click('launch');
    for (let i = 0; i < 300 && !(await snap()).drafts.length; i++) await w.waitForTimeout(100);
    await shot('09-writing');
    const before = (await snap()).drafts.length;
    assert.ok(before > 0 && before < (await snap()).approvedPlan.scenes.length, 'the test has to stop halfway');
    const asked = service.seen.filter((r) => kindOf(r) === 'draft').length;
    const gone = new Promise((r) => app.process().once('exit', r));
    // As Task Manager ends it on Windows: the program and its helper processes together.
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(app.process().pid), '/T', '/F']);
    else app.process().kill('SIGKILL');
    await gone;
    await new Promise((r) => setTimeout(r, process.platform === 'win32' ? 4000 : 1000));
    slow = 0;
    await open();
    await w.locator('.card').filter({ has: w.getByText('Harbor', { exact: true }) }).first().click();
    await at('resume').waitFor();
    await shot('10-interrupted');
    assert.ok((await snap()).drafts.length >= before);
    const since = (await snap()).job.startedAt;
    await click('resume');
    await finished('draft', since);
    const s = await snap();
    assert.equal(s.drafts.length, s.approvedPlan.scenes.length);
    assert.ok(service.seen.filter((r) => kindOf(r) === 'draft').length <= asked + s.approvedPlan.scenes.length - before + 1, 'finished scenes were asked for again');
  });

  await step('saves an edit as a new version and asks before losing one', async () => {
    await nav('script');
    await click('edit-scene');
    const line = w.locator('.editing textarea').nth(1);
    await line.fill('THE NARRATOR, 40, stands at the window with the lamp out.');
    await nav('export');
    await w.getByRole('button', { name: 'Keep editing' }).click();
    await click('save-scene');
    await click('question-ok');
    await w.getByText('with the lamp out').first().waitFor();
    assert.equal((await snap()).drafts[0].current, 2);
    await shot('11-script');
  });

  await step('runs the ten reviews and earns the word complete', async () => {
    await nav('review');
    await w.getByRole('tab', { name: /The ten reviews/ }).click();
    await sent('review', 'run-reviews');
    const s = await snap();
    assert.equal(s.review.runs.length, 10);
    await shot('12-review');
    assert.equal(s.status.complete, true, s.status.outstanding.join(' '));
    await nav('overview');
    await w.getByText(/^Complete/).first().waitFor();
  });

  await step('exports and checks every file', async () => {
    await nav('export');
    for (const l of ['Production breakdown', 'Shot and video notes']) await w.getByLabel(l).check();
    await job('export', () => click('export'));
    const x = await call<{ folder: string; files: { name: string; checks: string }[] }>('lastExport', project);
    for (const f of x.files) assert.ok(statSync(path.join(x.folder, f.name)).size > 200, `${f.name} is empty`);
    for (const e of ['.pdf', '.docx', '.fountain', '.fdx', '.csv']) assert.ok(x.files.some((f) => f.name.endsWith(e)), `no ${e}`);
    console.log(`      ${x.files.map((f) => f.name).join(', ')}`);
    await w.waitForTimeout(300);
    await shot('13-export');
  });

  await step('opens a project file as a separate project', async () => {
    await call('backup', project);
    const b = walk(work).filter((f) => f.endsWith('.zip') && f.includes('backups')).at(-1)!;
    const n = (await call<unknown[]>('library')).length;
    await nav('library');
    await choose(b);
    await click('open-file');
    await w.waitForSelector('.stage-list');
    assert.equal((await call<unknown[]>('library')).length, n + 1);
  });

  await step('works in the dark theme and in a small window', async () => {
    await nav('settings');
    await w.emulateMedia({ colorScheme: null });
    await w.getByLabel('Appearance').selectOption('dark');
    await click('save-settings');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1080, 680));
    for (const v of ['script', 'plan', 'review', 'bible', 'settings']) {
      await nav(v);
      await w.waitForTimeout(160);
      await shot(`14-dark-${v}`);
      assert.ok(await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${v} runs off the side`);
    }
  });

  await step('closes cleanly, with no errors in the window', async () => {
    await app.close();
    assert.deepEqual(leaks(), []);
    assert.deepEqual(faults, []);
  });
  ok = true;
} catch (e) {
  console.error(e);
  console.error('window errors:', faults);
  app?.process().kill('SIGKILL');
} finally {
  await service.close();
  writeFileSync(path.join(shots, '..', 'app-test.json'), JSON.stringify({ installed: installed ?? null, platform: process.platform, ok, results }, null, 2));
  console.log(`${results.filter((r) => r.ok).length} of ${results.length} steps passed`);
  process.exit(ok ? 0 : 1);
}
