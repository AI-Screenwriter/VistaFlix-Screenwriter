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
import { approval, kindOf, mechanical, roleOf, scenesIn } from './support/answers';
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
  // One agent objects to the first scene. Another has a question that only the user can answer.
  if (kind === 'agentReview' && roleOf(r) === 'dialogue' && !objected) {
    objected = true;
    const scene = r.text.match(/\[(SC\d+)\]\n/)![1];
    return { ...approval(r), decision: 'revision', summary: 'One line does the work of the scene for it.', issues: [{ area: 'dialogue', severity: 'major', requirement: 'character-knowledge', title: 'The narrator explains the scene', scenes: [scene], quotes: [{ scene, quote: `INT. ROOM ${scene} - DAY` }], source: [], problem: 'He says aloud what we can already see.', effect: 'The audience stops looking.', correction: 'Cut the line.', affected: [], needs_later_source: false, same_as: '', ground: 'none', what_changed: '' }] };
  }
  if (kind === 'agentReview' && roleOf(r) === 'tone' && !contested) {
    contested = true;
    const scene = r.text.match(/\[(SC\d+)\]\n/)![1];
    return { ...approval(r), decision: 'needs-input', summary: 'The ending could go two ways.', question: { ask: 'Should the narrator be seen at the end?', why: 'The brief does not say how closely the film should stay with him.', scenes: [scene], source: [], options: [{ label: 'Keep him in view', consequence: 'Closer to the book, and plainer.' }, { label: 'Let the empty room carry it', consequence: 'Stronger, and a little less clear.' }], recommended: 1 } };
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
const VIEWS = ['library', 'overview', 'recovery', 'import', 'reader', 'readings', 'bible', 'design', 'plan', 'script', 'guide', 'review', 'export', 'agents', 'research', 'settings'];
async function freshExample() {
  await nav('library');
  await click('example');
  await w.waitForSelector('.stage-list');
}
/**
 * Presses every button on every page and tab of the example, one at a time, and lists those that did nothing.
 * "Something" is a change in the window, a Windows dialog, or a page or folder opened outside the app.
 */
async function sweep(): Promise<[number, string[]]> {
  await app.evaluate(({ dialog, shell }) => {
    const g = globalThis as any; g.outside = 0;
    dialog.showOpenDialog = (async () => { g.outside++; return { canceled: true, filePaths: [] }; }) as never;
    dialog.showSaveDialog = (async () => { g.outside++; return { canceled: true, filePath: '' }; }) as never;
    shell.openPath = (async () => { g.outside++; return ''; }) as never;
    shell.openExternal = (async () => { g.outside++; }) as never;
    shell.showItemInFolder = (() => { g.outside++; }) as never;
  });
  const outside = () => app.evaluate(() => (globalThis as any).outside as number);
  const dead: string[] = [];
  let pressed = 0;
  const buttons = 'main button, main summary';
  const settle = async () => {
    for (let i = 0; i < 4 && (await w.locator('dialog[open], [role=dialog]').count()); i++) { await w.keyboard.press('Escape'); await w.waitForTimeout(40); }
    // A message from the press before may lie over the next button in a small window. A person closes it first.
    await w.evaluate(() => { for (const b of document.querySelectorAll('.notice button[aria-label]')) (b as HTMLElement).click(); });
  };
  // On a busy computer a window that the last press asked for can open after the check above. Then it is closed and the click repeated.
  const reachable = async (to: string) => {
    for (let n = 1; ; n++) try { return await at(`nav-${to}`).click({ timeout: 2000 }); } catch (e) { if (n === 5) throw e; await settle(); }
  };
  const clear = async (to: string) => {
    await settle();
    await reachable(to);
    await w.waitForTimeout(30);
    // An open form asks before it is left. The sweep always leaves it.
    const leave = w.getByRole('button', { name: 'Discard changes' });
    if (await leave.isVisible().catch(() => false)) await leave.click();
  };
  for (const v of VIEWS) {
    await clear('library');
    await freshExample();
    await nav(v);
    const tabs = await w.locator('main .tabs').first().getByRole('tab').allInnerTexts().catch(() => [] as string[]);
    for (const t of tabs.length ? tabs.map((x) => x.replace(/\s*\d+$/, '')) : ['']) {
      const reach = async () => {
        await clear(v === 'settings' ? 'library' : 'settings');
        if (!(await at(`nav-${v}`).count())) await freshExample();
        await reachable(v);
        if (t) await w.getByRole('tab', { name: t }).first().click();
      };
      await reach();
      const names = await w.locator(buttons).evaluateAll((all) => all.map((b) => ((b as HTMLElement).checkVisibility() && !b.closest('[role=tablist]') ? `${b.getAttribute('data-testid') ?? ''}|${(b.textContent ?? '').replace(/[\dA-Z]*\d+/g, '#').trim().slice(0, 30)}|${b.className}` : '')));
      // Rows of one list work alike. The first two of each kind are pressed.
      const kinds = new Map<string, number>();
      for (const [i, name] of names.entries()) {
        const k = name.includes('|item') ? 'list row' : name.replace(/#/g, '');
        if (!name || (kinds.get(k) ?? 0) > 1) continue;
        kinds.set(k, (kinds.get(k) ?? 0) + 1);
        await reach();
        const b = w.locator(buttons).nth(i);
        if (!(await b.isVisible().catch(() => false))) continue;
        const selected = await b.evaluate((x) => x.getAttribute('aria-current') === 'true' || (x.getAttribute('aria-pressed') === 'true' && !!x.closest('.seg')));
        if (selected) continue;
        const was = await outside();
        await w.evaluate(() => { const g = window as any; g.moved = 0; g.eye?.disconnect(); g.eye = new MutationObserver((l) => { g.moved += l.length; }); g.eye.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); });
        await b.click({ force: true, timeout: 3000 }).catch((e) => { dead.push(`${v} ${t}: ${name} could not be pressed, ${String(e).slice(0, 80)}`); });
        pressed++;
        for (let n = 0; n < 40 && !(await w.evaluate(() => (window as any).moved)) && (await outside()) === was; n++) await w.waitForTimeout(25);
        if (!(await w.evaluate(() => (window as any).moved)) && (await outside()) === was) dead.push(`${v} ${t}: ${name}`);
      }
    }
  }
  await settle();
  return [pressed, dead];
}
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.isFile() ? [path.join(d, e.name)] : []));

/** Files that contain the key in readable form. A file the browser engine holds locked is skipped until the app has closed. */
const leaks = () => walk(work).filter((f) => { try { return readFileSync(f).includes(SECRET); } catch { return false; } });

let ok = false;
try {
  await step('starts in its own window with an empty library', async () => {
    await open();
    assert.equal(await w.title(), 'VistaFlix Studio Screenwriter');
    assert.equal(await w.evaluate(() => typeof (window as any).require + typeof (window as any).process), 'undefinedundefined');
    if (installed) assert.equal(await app.evaluate(({ app: a }) => a.isPackaged), true);
    await shot('01-library');
  });

  await step('opens the built-in example and shows every screen', async () => {
    await click('example');
    await w.waitForSelector('.stage-list');
    for (const v of VIEWS) {
      await nav(v);
      await w.waitForTimeout(160);
      await shot(`02-example-${v}`);
    }
    const s = await call<any>('snapshot', (await call<{ id: string }[]>('library'))[0].id);
    assert.equal(s.status.complete, true, s.status.outstanding.join(' '));
    // One agent of the example kept a preference about the outline. It passed with five, and says so.
    assert.deepEqual(Object.fromEntries(Object.entries<any>(s.councils).map(([k, c]) => [k, c.approvals.length])), { reading: 6, bible: 6, mandate: 6, outline: 5, beats: 6, treatment: 6, plan: 6, design: 6, guide: 6 });
    await nav('plan');
    await w.getByRole('tab', { name: '2. Outline' }).click();
    await at('council-outline').getByText('Approved by majority \u2014 5/6').first().waitFor();
    await shot('02-outline');
    for (const [t, n] of [['1. Mandate', 'mandate'], ['3. Beat sheet', 'beats'], ['4. Treatment', 'treatment'], ['Handoffs', 'handoffs']]) { await w.getByRole('tab', { name: t }).click(); await w.waitForTimeout(100); await shot(`02-${n}`); }
    await nav('design');
    for (const t of ['Lookbook', 'Movement notes', 'Continuity sheets']) { await w.getByRole('tab', { name: t }).click(); await w.waitForTimeout(100); await shot(`02-${t.toLowerCase().replace(' ', '-')}`); }
    // Each expert worked from what the one before had approved, in this order.
    assert.deepEqual(s.handoffs.records.filter((r: any) => r.position).map((r: any) => r.position), [1, 2, 3, 4, 5, 6]);
  });

  await step('has no button that does nothing', async () => {
    const [n, dead] = await sweep();
    console.log(`      ${n} buttons pressed`);
    assert.deepEqual(dead, []);
    assert.ok(n > 300, `only ${n} buttons were found`);
  });

  await step('shows the screenplay and the Editor Guide as two views of one scene', async () => {
    await freshExample();
    await nav('script');
    await click('scene-SC003');
    await click('view-guide');
    await w.locator('.plain-guide h2', { hasText: 'SC003' }).waitFor();
    for (const l of ['Scene details', 'Scene goal', 'What to show', 'What happens, in order', 'Sound', 'Editing notes', 'Continuity']) assert.ok(await w.locator('.plain-guide h3', { hasText: l }).count(), `no ${l}`);
    assert.match(await w.locator('.plain-guide').innerText(), /Action 1[\s\S]*Dialogue[\s\S]*Delivery/i);
    await shot('02-guide-scene');
    await click('show-whole');
    assert.equal(await w.locator('.plain-guide[data-scene]').count(), 11);
    await click('view-script');
    await w.locator('.paper.plain-guide').first().waitFor({ state: 'detached' });
  });

  await step('stays on the page a person opens while an export starts', async () => {
    await freshExample();
    project = (await call<{ id: string }[]>('library'))[0].id;
    await nav('agents');
    // On a slow computer the answer that the job has started comes late. Here it always does.
    await app.evaluate(({ ipcMain }) => {
      const all = (ipcMain as any)._invokeHandlers as Map<string, (...x: any[]) => Promise<unknown>>;
      const was = all.get('engine')!;
      all.set('engine', async (...x) => { const r = await was(...x); if (x[1] === 'startJob') { all.set('engine', was); await new Promise((ok) => setTimeout(ok, 700)); } return r; });
    });
    await job('export', async () => {
      await click('export-agents');
      await click('nav-reader');
    });
    await w.waitForTimeout(1000);
    assert.equal(await at('nav-reader').getAttribute('aria-current'), 'page', 'the app moved to another page by itself');
  });

  await step('explains an unavailable button instead of ignoring the click', async () => {
    await nav('plan');
    await press('accept-plan');
    await w.getByText('The council already approved it.').first().waitFor();
    await click('build-again');
    await press('again-go');
    await w.getByText('First choose what to make again.').first().waitFor();
    assert.equal(await at('launch').isVisible(), false);
    await w.keyboard.press('Escape');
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
    await job('read', async () => { await w.getByRole('button', { name: 'Only read the book' }).click(); await at('launch').waitFor(); });
    const s = await snap();
    assert.ok(Object.values(s.derived.readChapters).every((x) => x === 1));
  });

  await step('six agents settle the interpretation and the story bible, then stop where asked', async () => {
    await nav('overview');
    await at('stop-after').selectOption('bible');
    await sent('prepare', 'next');
    const s = await snap();
    assert.equal(new Set(s.agents.studies.map((x: any) => x.agent)).size, 6);
    for (const k of ['reading', 'bible']) {
      assert.equal(s.councils[k].state, 'approved', s.councils[k].why.join(' '));
      const by = s.agents.artifactReviews.filter((r: any) => r.artifact === k && r.revision === s.councils[k].revision && r.decision === 'approved').map((r: any) => r.agent);
      assert.equal(new Set(by).size, 6, `${k} is called approved without six reviews`);
    }
    assert.equal(s.plan, null);
    await at('outcome').waitFor();
    await nav('agents');
    await w.getByRole('tab', { name: /First findings/ }).click();
    await shot('06-agents-findings');
    await w.getByRole('tab', { name: /Meetings/ }).click();
    await at('meeting-part').selectOption('bible');
    await at('meeting').waitFor();
    await shot('06-meeting');
  });

  await step('takes a correction to the story bible, and withdraws the approval of the old text', async () => {
    await nav('bible');
    await click('edit-entry');
    await at('entry-summary').fill('Corrected by the user.');
    await click('save-entry');
    await w.getByText('Corrected by the user.').first().waitFor();
    await at('must-preserve').click();
    await w.locator('[data-testid=must-preserve]:checked').waitFor();
    await w.locator('[data-testid=council-bible]:not([data-state=approved])').waitFor();
    await shot('07-bible');
    // Looking ahead is not a decision. The later stages open, and the bible still waits for its review.
    await click('accept-bible');
    await press('accept-go');
    await w.getByText('First say what you mean by it.').first().waitFor();
    await click('purpose-inspect');
    await click('accept-go');
    await w.getByText('You opened the later stages to look at them.', { exact: false }).first().waitFor();
    const look = (await snap()).councils.bible;
    assert.deepEqual([look.approved, look.purpose], [false, 'inspect']);
    await shot('07-looking-ahead');
    const b = (await snap()).bible;
    assert.ok(b.entries.some((e: any) => e.summary === 'Corrected by the user.' && e.mustPreserve), 'a second quick change undid the first');
  });

  await step('hands the work from expert to expert without a click, and writes nothing before the plan is approved', async () => {
    await nav('plan');
    await w.getByRole('tab', { name: /Brief/ }).click();
    await at('runtime').fill('6');
    await at('audience').fill('Adults');
    await at('genre').fill('Drama');
    await at('tone').fill('Plain');
    await click('save-brief');
    await w.locator('[data-testid=save-brief][aria-disabled=true]').waitFor();
    await nav('script');
    await press('write');
    assert.equal(await at('launch').isVisible(), false, 'offered to write without a plan');
    await nav('overview');
    await at('stop-after').selectOption('plan');
    await sent('prepare', 'next');
    const s = await snap();
    for (const k of ['reading', 'bible', 'mandate', 'outline', 'beats', 'treatment', 'plan']) assert.equal(s.councils[k].state, 'approved', `${k}: ${s.councils[k].why.join(' ')}`);
    assert.deepEqual(s.handoffs.records.filter((r: any) => r.position && r.outcome === 'approved').map((r: any) => r.artifact), ['mandate', 'outline', 'beats', 'treatment']);
    // First designs come before the plan. The wardrobe and the lookbook wait for the approved screenplay.
    assert.ok(s.design.characters.length > 0);
    assert.equal(s.design.looks.length, 0);
    assert.equal(s.approvedPlan.brief?.runtime ?? s.brief.runtime, 6);
    assert.equal(s.bible.entries.filter((e: any) => e.summary === 'Corrected by the user.').length, 1);
    assert.equal(s.drafts.length, 0);
    await nav('plan');
    await w.getByRole('tab', { name: /Craft techniques/ }).click();
    assert.equal(await w.locator('[data-testid^=technique-CT]').count(), 4);
    await shot('08-plan');
  });

  await step('lets the user change and lock a person, an outfit and what is worn in a scene', async () => {
    await nav('design');
    const hair = w.locator('[data-testid="feature-Hair"]');
    await hair.locator('[data-testid=edit-feature]').click();
    await at('feature-value').fill('White and cropped short');
    await click('save-feature');
    await hair.getByText('Locked', { exact: true }).waitFor();
    await w.locator('details.outfit summary').first().click();
    await click('edit-outfit');
    await at('outfit-name').fill('The long grey coat');
    await click('save-outfit');
    await w.getByText('The long grey coat').first().waitFor();
    await shot('08-design');
    const { design, councils } = await snap();
    assert.ok(design.characters[0].film.find((f: any) => f.feature === 'Hair').locked);
    assert.notEqual(councils.design.state, 'approved', 'a changed design kept its old approvals');
    await nav('plan');
    await w.getByRole('tab', { name: /Scenes/ }).click();
    await click('lock');
    await w.locator('[data-testid=lock][aria-pressed=true]').waitFor();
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
    await nav('overview');
    await at('stop-after').selectOption('screenplay');
    slow = 700;
    await click('next');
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
    await finished('prepare', since, 400);
    const s = await snap();
    assert.equal(s.drafts.length, s.approvedPlan.scenes.length);
    assert.equal(s.design.characters[0].film.find((f: any) => f.feature === 'Hair').value, 'White and cropped short', 'a locked feature was changed');
    assert.equal(s.review.runs.length, 11);
    assert.equal(s.status.complete, false, 'complete before the agents agreed');
    assert.ok(service.seen.filter((r) => kindOf(r) === 'draft').length <= asked + s.approvedPlan.scenes.length - before + 1, 'finished scenes were asked for again');
  });

  await step('stops for a decision only the user can make, and carries it out', async () => {
    let s = await snap();
    assert.equal(s.agents.runs.at(-1).status, 'waiting');
    assert.equal(s.agents.questions.filter((q: any) => !q.answer).length, 1);
    await nav('agents');
    await w.getByRole('tab', { name: /Agreement/ }).click();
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
    await nav('overview');
    slow = 500;
    const since = new Date().toISOString();
    await click('next');
    await click('launch');
    await nav('agents');
    await w.getByRole('tab', { name: /Agreement/ }).click();
    await w.locator('[data-testid=agent-structure][data-status=Reviewing]').waitFor({ timeout: 60_000 });
    assert.equal(await at('agent-design').getAttribute('data-status'), 'Waiting its turn');
    await shot('12-agents-working');
    await finished('prepare', since);
    slow = 0;
    s = await snap();
    assert.equal(s.consensus.approved, true, s.consensus.why.join(' '));
    assert.equal(s.consensus.approvals.length, 6);
    assert.notEqual(s.councils.design.state, 'approved', 'the final designs were approved before the screenplay was');
    assert.equal(s.agents.issues.find((x: any) => x.id === 'A001').status, 'resolved');
    assert.equal(s.guide, null, 'went on past the place it was asked to stop');
    assert.equal(s.status.complete, false, 'complete without an Editor Guide');
    await w.getByRole('tab', { name: /Scene changes/ }).click();
    await w.locator('ins', { hasText: 'The correction for A001 is on the page.' }).first().waitFor();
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

  await step('writes the Editor Guide from the approved screenplay', async () => {
    await nav('overview');
    await at('stop-after').selectOption('');
    await sent('prepare', 'next');
    const s = await snap();
    assert.equal(s.councils.guide.state, 'approved', s.councils.guide.why.join(' '));
    assert.equal(s.guide.sections.length, s.approvedPlan.scenes.length);
    assert.equal(s.councils.design.state, 'approved', s.councils.design.why.join(' '));
    assert.equal(s.design.movement.length, s.approvedPlan.scenes.length);
    assert.deepEqual([s.derived.packageGaps, s.derived.documentFaults], [[], []]);
    assert.equal(s.status.complete, true, s.status.outstanding.join(' '));
    await w.getByText('The screenplay and its Editor Guide are finished.', { exact: false }).first().waitFor();
    // Every spoken line in the guide is the line in the screenplay, letter for letter.
    for (const g of s.guide.sections) {
      const d = s.drafts.find((x: any) => x.sceneId === g.scene);
      assert.deepEqual(g.lines.map((l: any) => l.text), d.versions.find((v: any) => v.v === d.current).elements.filter((e: any) => e.type === 'dialogue').map((e: any) => e.text));
    }
    await nav('guide');
    await shot('13-guide');
  });

  await step('keeps the user\'s wording in the guide, and locks it', async () => {
    await nav('guide');
    await click('edit-guide');
    await at('guide-goal').fill('Show a person who waits for news.');
    await click('save-guide');
    await w.getByText('Show a person who waits for news.').first().waitFor();
    const g = (await snap()).guide.sections[0];
    assert.equal(g.locked, true);
    await sent('council', 'review-guide');
    assert.equal((await snap()).councils.guide.state, 'approved');
    assert.equal((await snap()).guide.sections[0].goal, 'Show a person who waits for news.');
  });

  await step('saves an edit as a new version, asks before losing one, and withdraws the approvals', async () => {
    const scenes = (await snap()).approvedPlan.scenes;
    const id = scenes[1].id;
    await nav('script');
    await click(`scene-${id}`);
    await click('edit-scene');
    await w.locator('.editing textarea').nth(1).fill('THE NARRATOR, 40, stands at the window with the lamp out.');
    await nav('export');
    await w.getByRole('button', { name: 'Keep editing' }).click();
    await click('save-scene');
    await click('question-ok');
    await w.getByText('with the lamp out').first().waitFor();
    const s = await snap();
    assert.ok(s.drafts.find((d: any) => d.sceneId === id).current > 1);
    assert.equal(s.consensus.approvals.length, 0);
    assert.equal(s.status.complete, false);
    assert.deepEqual(s.consensus.affected, [id]);
    await shot('11-script');
    await nav('guide');
    await click(`guide-${id}`);
    await w.getByText('OUT OF DATE.').first().waitFor();
    await shot('13-guide-outdated');
    await nav('recovery');
    await w.locator('[data-testid="step-review:tone"][data-state=outdated]').waitFor();
    await shot('12-outdated-approvals');
  });

  await step('brings only what changed up to date, and earns the word complete again', async () => {
    const id = (await snap()).approvedPlan.scenes[1].id;
    const before = service.seen.length;
    await nav('overview');
    await sent('prepare', 'next');
    const s = await snap();
    assert.equal(s.consensus.approved, true);
    assert.deepEqual(s.agents.reviews.at(-1).scope.scenes, [id]);
    assert.equal(s.status.complete, true, s.status.outstanding.join(' '));
    assert.ok(!service.seen.slice(before).some((r) => ['read', 'bible', 'structure', 'cast', 'draft'].includes(kindOf(r))), 'finished work was paid for again');
    assert.deepEqual(service.seen.slice(before).filter((r) => kindOf(r) === 'guide').flatMap((r) => scenesIn(r).map((x) => x.id)), [id]);
    assert.equal(s.guide.sections[0].goal, 'Show a person who waits for news.');
    await nav('overview');
    await w.getByText(/^Complete/).first().waitFor();
  });

  await step('shows every checkpoint, and does one chosen step again', async () => {
    await nav('recovery');
    await w.getByRole('button', { name: 'Show every step' }).click();
    const states = Object.fromEntries((await snap()).recovery.steps.map((x: any) => [x.id, x.state]));
    assert.ok(Object.values(states).every((x) => x === 'done'), JSON.stringify(states));
    const before = service.seen.length;
    await sent('study', 'again-study:cinema');
    const kinds = service.seen.slice(before).map((r) => `${kindOf(r)} ${roleOf(r)}`);
    assert.equal(kinds[0], 'study cinema');
    assert.deepEqual(kinds.filter((k) => k.startsWith('challenge')).sort(), ['challenge design', 'challenge dialogue', 'challenge story', 'challenge structure', 'challenge tone']);
    await shot('10-recovery');
  });

  await step('exports and checks every file', async () => {
    await nav('export');
    for (const l of ['Production breakdown', 'Visual production notes']) await w.getByLabel(l).check();
    await job('export', () => click('export'));
    const x = await call<{ folder: string; files: { name: string; checks: string }[]; revision: { id: string; approved: boolean; scriptHash: string } }>('lastExport', project);
    for (const f of x.files) assert.ok(statSync(path.join(x.folder, f.name)).size > 200, `${f.name} is empty`);
    for (const e of ['.pdf', '.docx', '.fountain', '.fdx', '.csv']) assert.ok(x.files.some((f) => f.name.endsWith(e)), `no ${e}`);
    for (const e of ['Editor Guide GR\\d+\\.pdf', 'Editor Guide GR\\d+\\.docx', 'Character Design Bible', 'Wardrobe and Outfit Catalog', 'Costume Continuity Sheet', 'Story Bible', 'Creative Mandate', 'Decision Register', 'Beat Sheet', 'Visual Scene Treatment', 'Lookbook', 'Movement Notes', 'Scene Continuity Sheets', 'Handoff Records']) assert.ok(x.files.some((f) => new RegExp(e).test(f.name)), `no ${e}`);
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
    for (const v of VIEWS) {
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
