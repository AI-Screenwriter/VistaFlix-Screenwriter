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
import { approval, kindOf, mechanical, roleOf } from './support/answers';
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
let objected = false;
let contested = false;
let studied = 0;
const service = await fakeService(async (r) => {
  const kind = kindOf(r);
  if (['draft', 'agentReview'].includes(kind) && slow) await new Promise((ok) => setTimeout(ok, slow));
  // One agent objects to the first scene, and the agent asked to correct it says the choice is the user's.
  if (kind === 'agentReview' && roleOf(r) === 'dialogue' && !objected) {
    objected = true;
    const scene = r.text.match(/\[(SC\d+)\]\n/)![1];
    return { ...approval(r), decision: 'revision', summary: 'One line does the work of the scene for it.', issues: [{ area: 'dialogue', severity: 'major', title: 'The narrator explains the scene', scenes: [scene], quotes: [{ scene, quote: `INT. ROOM ${scene} - DAY` }], source: [], problem: 'He says aloud what we can already see.', effect: 'The audience stops looking.', correction: 'Cut the line.', affected: [], needs_later_source: false, same_as: '', ground: 'none', what_changed: '' }] };
  }
  if (kind === 'fix' && !contested) {
    contested = true;
    return { scenes: [], addressed: [], contested: [{ issues: ['A001'], kind: 'creative', decision: 'Keep the narrator\'s line, or let the picture carry it?', why: 'The line is close to the book. The silence is stronger on screen.', source: [], options: [{ label: 'Keep the line', consequence: 'Closer to the book, and plainer.' }, { label: 'Let the picture carry it', consequence: 'Stronger, and a little less clear.' }], recommended: 1 }], changes_approved: [], undoes: [], affected: [] };
  }
  const a = mechanical(r) as any;
  // Asked a second time, this agent notices something else.
  if (kind === 'study' && roleOf(r) === 'cinema' && ++studied === 2) a.findings[0].point = 'The harbor wall is the place to begin.';
  return a;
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
    // What the window was showing, so that a failure on another machine can be understood from its log.
    const seen = await w?.evaluate(() => ({
      dialog: document.querySelector('dialog, [role=dialog]')?.textContent ?? null,
      notices: [...document.querySelectorAll('[role=status], [role=alert], .notice')].map((x) => x.textContent),
      buttons: [...document.querySelectorAll('.btn.primary')].map((x) => ({ id: (x as HTMLElement).dataset.testid, title: x.getAttribute('title'), off: x.getAttribute('aria-disabled') })),
      picks: [...document.querySelectorAll('select')].map((x) => x.value),
      visible: document.visibilityState,
    })).catch((x) => String(x));
    console.log(`      the window showed: ${JSON.stringify(seen)}`);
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
    for (const v of ['overview', 'recovery', 'import', 'reader', 'readings', 'bible', 'plan', 'script', 'review', 'agents', 'export', 'settings']) {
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

  await step('has five agents study the book separately', async () => {
    await nav('overview');
    await sent('study', 'next');
    const a = (await snap()).agents;
    assert.equal(new Set(a.studies.map((x: any) => x.agent)).size, 5);
    await nav('agents');
    await w.getByRole('tab', { name: /First findings/ }).click();
    await shot('06-agents-findings');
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

  await step('keeps finished scenes when the program is killed, and asks before paying twice', async () => {
    const harbor = () => w.locator('.card').filter({ has: w.getByText('Harbor', { exact: true }) }).first().click();
    const paid = (await call<{ hasKey: boolean }>('getSettings')).hasKey;
    if (paid) {
      // The same stand-in at an address that the app does not take for this computer, so its billing rules apply.
      await app.close();
      const f = path.join(work, 'data', 'settings.json');
      writeFileSync(f, readFileSync(f, 'utf8').replace(`${service.url}/v1`, `${service.remote}/v1`));
      await open();
      await harbor();
    } else console.log('      no key can be stored on this system, so the warning about a second charge is not tested');
    await nav('script');
    slow = 700;
    await click('write');
    if (paid) await at('consent').check();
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
    await harbor();
    await at('resume').waitFor();
    await nav('recovery');
    await shot('10-interrupted');
    assert.ok((await snap()).drafts.length >= before);
    const since = (await snap()).job.startedAt;
    const cut = (await snap()).recovery.uncertain;
    if (paid && cut.length) {
      await at('uncertain').waitFor();
      assert.equal(cut.length, 1);
      const n = service.seen.length;
      await assert.rejects(call('resumeJob', project), /may already have been billed/);
      await click('resume');
      await at('question-ok').waitFor();
      await shot('10-ask-again');
      assert.equal(service.seen.length, n, 'asked again before the person agreed');
      await click('question-ok');
    } else await click('resume');
    // The interrupted run stays on record until the app has taken the click up.
    for (let i = 0; i < 100 && (await snap()).job.status === 'interrupted'; i++) await w.waitForTimeout(100);
    await finished('draft', since);
    const s = await snap();
    assert.equal(s.drafts.length, s.approvedPlan.scenes.length);
    assert.ok(service.seen.filter((r) => kindOf(r) === 'draft').length <= asked + s.approvedPlan.scenes.length - before + 1, 'finished scenes were asked for again');
  });

  await step('shows every checkpoint, and does one chosen step again', async () => {
    await nav('recovery');
    await w.getByRole('button', { name: 'Show every step' }).click();
    const states = Object.fromEntries((await snap()).recovery.steps.map((x: any) => [x.id, x.state]));
    assert.equal(states['study:cinema'], 'done');
    assert.equal(states['draft:SC001'], 'done');
    const before = service.seen.length;
    await sent('study', 'again-study:cinema');
    const kinds = service.seen.slice(before).map((r) => `${kindOf(r)} ${roleOf(r)}`);
    assert.deepEqual(kinds, ['study cinema', 'challenge story', 'challenge structure', 'challenge dialogue', 'challenge tone']);
    // What was made from the earlier findings is marked, not thrown away.
    await w.locator('[data-testid="step-bible"][data-state=outdated]').waitFor();
    await shot('10-recovery');
    await click('keep-bible');
    await click('question-ok');
    await w.locator('[data-testid="step-bible"][data-state=done]').waitFor();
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

  await step('runs the ten reviews, which is not yet the end', async () => {
    await nav('review');
    await w.getByRole('tab', { name: /The ten reviews/ }).click();
    await sent('review', 'run-reviews');
    const s = await snap();
    assert.equal(s.review.runs.length, 10);
    await shot('12-review');
    assert.equal(s.status.complete, false, 'complete before the agents agreed');
  });

  await step('runs the five agents, stops for a decision, and carries it out', async () => {
    await nav('agents');
    slow = 500;
    const since = new Date().toISOString();
    await click('run-agents');
    await click('launch');
    await w.locator('[data-testid=agent-structure][data-status=Reviewing]').waitFor();
    assert.equal(await at('agent-tone').getAttribute('data-status'), 'Waiting its turn');
    await shot('12-agents-working');
    await finished('agents', since);
    slow = 0;
    let s = await snap();
    assert.equal(s.agents.runs.at(-1).status, 'waiting');
    assert.equal(await at('consensus').getAttribute('data-approved'), 'false');
    await shot('12-agents-waiting');
    await press('run-agents');
    assert.equal(await at('launch').isVisible(), false);
    await w.getByRole('tab', { name: /Review ledger/ }).click();
    await shot('12-agents-issue');
    await w.getByRole('tab', { name: /Decisions/ }).click();
    await click('option-1');
    await shot('12-agents-decision');
    await click('decide');
    await w.getByText('Nothing is waiting for you').waitFor();
    await sent('agents', 'run-agents');
    s = await snap();
    assert.equal(s.consensus.approved, true, s.consensus.why.join(' '));
    assert.equal(s.agents.issues[0].status, 'resolved');
    await w.getByRole('tab', { name: /Scene changes/ }).click();
    await w.getByText('The correction for A001 is on the page.').waitFor();
    await shot('12-agents-change');
    await w.getByRole('tab', { name: /Agreement/ }).click();
    await w.locator('[data-testid=agent-dialogue] .agent').click();
    await w.locator('[data-testid=consensus][data-approved=true]').waitFor();
    await shot('12-agents-agreed');
    await w.getByRole('tab', { name: /Review ledger/ }).click();
    await w.getByLabel('Status').selectOption('all');
    await at('resolution').waitFor();
    await shot('12-agents-ledger');
  });

  await step('withdraws all five approvals after an edit, and earns the word complete again', async () => {
    const s1 = await snap();
    const id = s1.approvedPlan.scenes[1].id;
    const d = s1.drafts.find((x: any) => x.sceneId === id);
    await call('saveScene', project, id, [...d.versions.at(-1).elements, { type: 'action', text: 'The lamp goes out.' }], 'A late change');
    await nav('overview');
    let s = await snap();
    assert.equal(s.consensus.approvals.length, 0);
    assert.equal(s.status.complete, false);
    assert.deepEqual(s.consensus.affected, [id]);
    await nav('recovery');
    await w.locator('[data-testid="step-review:tone"][data-state=outdated]').waitFor();
    await shot('12-outdated-approvals');
    await nav('agents');
    await sent('agents', 'run-agents');
    s = await snap();
    assert.equal(s.consensus.approved, true);
    assert.deepEqual(s.agents.reviews.at(-1).scope.scenes, [id]);
    assert.equal(s.status.complete, true, s.status.outstanding.join(' '));
    await nav('overview');
    await w.getByText(/^Complete/).first().waitFor();
  });

  await step('exports and checks every file', async () => {
    await nav('export');
    for (const l of ['Production breakdown', 'Shot and video notes']) await w.getByLabel(l).check();
    await job('export', () => click('export'));
    const x = await call<{ folder: string; files: { name: string; checks: string }[]; revision: { id: string; approved: boolean; scriptHash: string } }>('lastExport', project);
    for (const f of x.files) assert.ok(statSync(path.join(x.folder, f.name)).size > 200, `${f.name} is empty`);
    for (const e of ['.pdf', '.docx', '.fountain', '.fdx', '.csv']) assert.ok(x.files.some((f) => f.name.endsWith(e)), `no ${e}`);
    console.log(`      ${x.files.map((f) => f.name).join(', ')}`);
    const s = await snap();
    assert.deepEqual([x.revision.id, x.revision.approved], [s.consensus.revision, true]);
    assert.equal(x.revision.scriptHash, s.agents.revisions.at(-1).scriptHash);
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
    // The step about a second charge put an address in the settings file that the app rightly refuses to save.
    await at('base-url').fill(`${service.url}/v1`);
    await w.getByLabel('Appearance').selectOption('dark');
    await click('save-settings');
    await w.waitForFunction(() => document.querySelector('[data-testid="save-settings"]')?.getAttribute('title') === 'Nothing has changed.');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1080, 680));
    for (const v of ['recovery', 'script', 'plan', 'review', 'agents', 'bible', 'settings']) {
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
