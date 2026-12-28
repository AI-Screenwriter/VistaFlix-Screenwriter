import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, powerSaveBlocker, safeStorage, session, shell } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { App, type KeyStore } from '../engine/app';
import { writeAtomic } from '../engine/files';
import { isSafeLink } from '../engine/skills/research';
import { UserError } from '../engine/util';
import { CALLABLE, type Reply } from '../shared/api';
import { APP_NAME } from '../shared/labels';

const here = path.dirname(fileURLToPath(import.meta.url));
// Tests point the app at a scratch folder so they never touch real projects.
if (process.env.VFS_DATA_DIR) app.setPath('userData', process.env.VFS_DATA_DIR);
if (process.env.VFS_DOCUMENTS_DIR) app.setPath('documents', process.env.VFS_DOCUMENTS_DIR);

/** The key is encrypted by Windows for the signed-in user (DPAPI) before it is written. */
class SafeKeys implements KeyStore {
  private file = () => path.join(app.getPath('userData'), 'service-key.bin');
  available() { return safeStorage.isEncryptionAvailable(); }
  async get() {
    const b = await fs.readFile(this.file()).catch(() => null);
    if (!b) return null;
    try {
      return safeStorage.decryptString(b);
    } catch {
      return null; // Written by another Windows account or computer.
    }
  }
  async set(k: string) {
    if (!this.available()) throw new UserError('Windows cannot encrypt the key right now, so it was not saved.', 'Sign in to Windows normally and try again.');
    await writeAtomic(this.file(), safeStorage.encryptString(k));
  }
  async clear() { await fs.rm(this.file(), { force: true }); }
}

let win: BrowserWindow | null = null;
let engine: App;
let awake: number | null = null;
let quitting = false;

const assets = () => (app.isPackaged ? path.join(process.resourcesPath, 'assets') : path.join(app.getAppPath(), 'assets'));

async function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 1080, minHeight: 680, show: false, title: APP_NAME,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#14181b' : '#e8eaeb', icon: path.join(assets(), 'brand', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: { preload: path.join(here, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  win.once('ready-to-show', () => win?.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('context-menu', (_e, p) => {
    if (!p.isEditable && !p.selectionText) return;
    Menu.buildFromTemplate([
      ...p.dictionarySuggestions.map((s) => ({ label: s, click: () => win?.webContents.replaceMisspelling(s) })),
      ...(p.dictionarySuggestions.length ? [{ type: 'separator' as const }] : []),
      ...(p.isEditable ? [{ role: 'cut' as const }] : []), { role: 'copy' as const }, ...(p.isEditable ? [{ role: 'paste' as const }] : []), { role: 'selectAll' as const },
    ]).popup();
  });
  win.on('close', (e) => {
    if (quitting || !engine.busy()) return;
    e.preventDefault();
    const pick = dialog.showMessageBoxSync(win!, {
      type: 'question', buttons: ['Keep working', 'Stop and close'], defaultId: 0, cancelId: 0, title: APP_NAME,
      message: 'A job is still running.', detail: 'Finished steps are saved. You can resume the job when you open the app again.',
    });
    if (pick === 1) void leave();
  });
  // The page objects to closing while an edit is unsaved. preventDefault here overrides that and closes.
  win.webContents.on('will-prevent-unload', (e) => {
    const pick = dialog.showMessageBoxSync(win!, {
      type: 'question', buttons: ['Go back', 'Close without saving'], defaultId: 0, cancelId: 0, title: APP_NAME,
      message: 'You have a change that is not saved.', detail: 'Closing now loses it.',
    });
    if (pick === 1) e.preventDefault();
    else quitting = false;
  });
  win.on('closed', () => { win = null; });
  if (process.env.ELECTRON_RENDERER_URL) await win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else await win.loadFile(path.join(here, '../renderer/index.html'));
}

async function leave() {
  quitting = true;
  await engine.shutdown();
  app.quit();
}

const LINKS = { 'anthropic-keys': 'https://platform.claude.com/settings/keys', 'anthropic-pricing': 'https://claude.com/pricing' } as const;

const shellMethods: Record<string, (...a: never[]) => Promise<unknown>> = {
  async chooseBook() {
    const r = await dialog.showOpenDialog(win!, { title: 'Import a book', properties: ['openFile'], filters: [{ name: 'Books', extensions: ['epub', 'docx', 'txt', 'pdf'] }] });
    return r.canceled ? null : r.filePaths[0];
  },
  async chooseProjectFile() {
    const r = await dialog.showOpenDialog(win!, { title: 'Open a project file or backup', properties: ['openFile'], filters: [{ name: 'Project files', extensions: ['zip'] }] });
    return r.canceled ? null : r.filePaths[0];
  },
  async chooseFolder(start: string) {
    const r = await dialog.showOpenDialog(win!, { title: 'Choose a folder', defaultPath: String(start), properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  },
  async openFolder(id: string, what: string) {
    const dir = engine.project(id).dir;
    const target = what === 'export' ? (await engine.lastExport(id))?.folder ?? path.join(dir, 'exports') : what === 'backups' ? path.join(dir, 'backups') : dir;
    await fs.mkdir(target, { recursive: true });
    const err = await shell.openPath(target);
    if (err) throw new UserError('That folder could not be opened.', err);
  },
  async openExportedFile(id: string, name: string) {
    const x = await engine.lastExport(id);
    if (!x?.files.some((f) => f.name === name)) throw new UserError('That file is not part of the last export.');
    const err = await shell.openPath(path.join(x.folder, name));
    if (err) throw new UserError('Windows has no program set up for this kind of file.', 'Open the folder and choose a program yourself.');
  },
  async trashProject(id: string, name: string) {
    const broken = path.isAbsolute(id);
    const dir = broken ? id : engine.project(id).dir;
    if (path.dirname(dir) !== path.resolve(engine.settings.projectsRoot)) throw new UserError('That folder is outside the projects folder, so the app will not remove it.');
    const r = await dialog.showMessageBox(win!, { type: 'warning', buttons: ['Cancel', 'Move to Recycle Bin'], defaultId: 0, cancelId: 0, title: APP_NAME, message: `Move "${String(name)}" to the Recycle Bin?`, detail: 'The book, screenplay, versions and backups in its folder go with it.' });
    if (r.response !== 1) return false;
    if (!broken) await engine.forget(id);
    await shell.trashItem(dir);
    return true;
  },
  async openLink(which: keyof typeof LINKS) {
    if (LINKS[which]) await shell.openExternal(LINKS[which]);
  },
  /** Opens a page that research relied on, in the person's own browser. */
  async openSource(url: string) {
    if (!isSafeLink(String(url))) throw new UserError('That address is not a safe web address, so it is not opened.');
    await shell.openExternal(new URL(String(url)).href);
  },
  async info() { return { version: app.getVersion(), dataDir: app.getPath('userData') }; },
};

async function reply(f: () => unknown): Promise<Reply> {
  try {
    return { ok: true, value: await f() };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, message: e.message, help: e.help };
    console.error((e as Error).stack);
    return { ok: false, message: 'Something went wrong inside the app.', help: (e as Error).message };
  }
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId('com.vistaflix.screenwriter');
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(async () => {
    Menu.setApplicationMenu(app.isPackaged ? null : Menu.getApplicationMenu());
    session.defaultSession.setPermissionRequestHandler((_w, _p, ok) => ok(false));
    engine = new App({
      dataDir: app.getPath('userData'), documentsDir: app.getPath('documents'), fontsDir: path.join(assets(), 'fonts'), brandDir: path.join(assets(), 'brand'), exampleZip: path.join(assets(), 'example.zip'), keys: new SafeKeys(),
      changed: (id) => win?.webContents.send('changed', id),
      jobChanged: (id, job) => {
        win?.webContents.send('job', id, job);
        if (engine.busy()) {
          win?.setProgressBar(job.total ? job.done / job.total : 2, { mode: job.total ? 'normal' : 'indeterminate' });
          awake ??= powerSaveBlocker.start('prevent-app-suspension');
        } else {
          win?.setProgressBar(job.status === 'failed' ? 1 : -1, { mode: job.status === 'failed' ? 'error' : 'none' });
          if (awake !== null) powerSaveBlocker.stop(awake);
          awake = null;
          if (win && !win.isFocused()) win.flashFrame(true);
        }
      },
    });
    await engine.init();
    nativeTheme.themeSource = engine.settings.theme;
    const allowed = new Set<string>(CALLABLE);
    ipcMain.handle('engine', (_e, method: string, args: unknown[]) => reply(async () => {
      if (!allowed.has(method)) throw new UserError('That action is not available.');
      const r = await (engine as unknown as Record<string, (...a: unknown[]) => unknown>)[method](...args);
      if (method === 'saveSettings') nativeTheme.themeSource = engine.settings.theme;
      return r;
    }));
    ipcMain.handle('shell', (_e, method: string, args: unknown[]) => reply(() => {
      if (!Object.hasOwn(shellMethods, method)) throw new UserError('That action is not available.');
      return shellMethods[method](...(args as never[]));
    }));
    await createWindow();
  });
}
