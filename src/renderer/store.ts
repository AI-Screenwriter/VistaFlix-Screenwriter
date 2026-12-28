import { useSyncExternalStore } from 'react';
import type { Engine, Reply, Shell } from '../shared/api';
import type { AiRequest, Job, JobKind, ProjectSnapshot } from '../shared/types';

interface Bridge {
  call(method: string, args: unknown[]): Promise<Reply>;
  shell(method: string, args: unknown[]): Promise<Reply>;
  pathOf(f: File): string;
  onChanged(f: (id: string) => void): () => void;
  onJob(f: (id: string, job: Job) => void): () => void;
}
declare global { interface Window { desktop: Bridge } }

/** A refusal with a reason, already worded for the person using the app. */
export class Refusal extends Error {
  constructor(message: string, readonly help: string) { super(message); }
}
const open = (r: Reply) => {
  if (r.ok) return r.value;
  throw new Refusal(r.message, r.help);
};
/** Calls that change nothing. After any other call the open project is read again before the call returns,
 *  so the next click always works on what was just saved. */
const READS = new Set(['snapshot', 'chapter', 'paragraphs', 'search', 'getSettings', 'library', 'backups', 'estimate', 'lastExport', 'testConnection', 'unfinished', 'skills']);
const proxy = <T extends object>(via: 'call' | 'shell') => new Proxy({} as T, {
  get: (_t, m: string) => async (...a: unknown[]) => {
    const v = open(await window.desktop[via](m, a));
    if (via === 'call' && !READS.has(m)) await refresh();
    return v;
  },
});

const calls = proxy<Engine>('call');
/** Saves that the engine has been asked for and has not answered yet. They never wait for the user. */
const saving = new Set<Promise<unknown>>();
export const engine = new Proxy(calls, {
  get: (to, name: string) => (/^(save|edit|decide|set)/.test(name) ? (...a: unknown[]) => {
    const work = (Reflect.get(to, name) as (...x: unknown[]) => Promise<unknown>)(...a);
    saving.add(work);
    void work.catch(() => {}).then(() => saving.delete(work));
    return work;
  } : Reflect.get(to, name)),
}) as Engine;
export const shell = proxy<Pick<Shell, 'chooseBook' | 'chooseProjectFile' | 'chooseFolder' | 'openFolder' | 'openExportedFile' | 'trashProject' | 'openLink' | 'openSource' | 'info'>>('shell');

export type View = 'library' | 'settings' | 'overview' | 'recovery' | 'import' | 'reader' | 'readings' | 'bible' | 'plan' | 'design' | 'script' | 'guide' | 'review' | 'agents' | 'research' | 'export';
/** What the next view should have selected when it opens. */
export interface Focus { pid?: string; interpretation?: string; entry?: string; item?: string; scene?: string; finding?: string; character?: string; outfit?: string; tab?: string; whole?: boolean }
export type Settings = Awaited<ReturnType<Engine['getSettings']>>;
export interface Notice { id: number; kind: 'ok' | 'error' | 'why'; text: string; help?: string }
export interface Question { title: string; body?: string; input?: { label: string; value?: string; required?: boolean; long?: boolean }; confirm: string; danger?: boolean; cancel?: string; done(answer: string | null): void }
export interface Launch { kind: JobKind; args: Record<string, unknown>; title: string; sends: string }

interface State {
  view: View;
  focus: Focus;
  snap: ProjectSnapshot | null;
  settings: Settings | null;
  notices: Notice[];
  question: Question | null;
  launch: Launch | null;
  peek: string | null;
}

let state: State = { view: 'library', focus: {}, snap: null, settings: null, notices: [], question: null, launch: null, peek: null };
const listeners = new Set<() => void>();
export const get = () => state;
export function set(p: Partial<State>) {
  state = { ...state, ...p };
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => { listeners.delete(f); };
};
export const use = <T,>(pick: (s: State) => T): T => useSyncExternalStore(subscribe, () => pick(state));

/** The open project. Views under a project are only shown while one is open. */
export const useSnap = () => use((s) => s.snap)!;

// ---------- Messages ----------

let nextNotice = 1;
export function notify(kind: Notice['kind'], text: string, help?: string) {
  const id = nextNotice++;
  set({ notices: [...state.notices.filter((n) => n.text !== text).slice(-2), { id, kind, text, help }] });
  if (kind !== 'error') setTimeout(() => dismiss(id), kind === 'why' ? 7000 : 4000);
}
export const dismiss = (id: number) => set({ notices: state.notices.filter((n) => n.id !== id) });

/** Runs an action and shows any refusal. Returns undefined when it did not work. */
export async function act<T>(f: () => Promise<T>, done?: string): Promise<{ value: T } | undefined> {
  try {
    const value = await f();
    if (done) notify('ok', done);
    return { value };
  } catch (e) {
    notify('error', (e as Error).message, (e as Refusal).help);
    return undefined;
  }
}

export const question = (q: Omit<Question, 'done'>) => new Promise<string | null>((r) => {
  set({ question: { ...q, done: (a) => { set({ question: null }); r(a); } } });
});

// ---------- Unsaved edits ----------

const unsaved = new Set<string>();
export const markUnsaved = (key: string, on: boolean) => { if (on) unsaved.add(key); else unsaved.delete(key); };
export async function mayLeave(): Promise<boolean> {
  if (!unsaved.size) return true;
  // A save that is still on its way settles whether anything is unsaved, so it is waited for first.
  if (saving.size) {
    await Promise.race([Promise.allSettled([...saving]), new Promise((r) => setTimeout(r, 3000))]);
    await new Promise((r) => setTimeout(r));
    if (!unsaved.size) return true;
  }
  const a = await question({ title: 'Discard your unsaved changes?', body: 'You have edits on this page that are not saved.', confirm: 'Discard changes', danger: true, cancel: 'Keep editing' });
  if (a === null) return false;
  unsaved.clear();
  return true;
}
window.addEventListener('beforeunload', (e) => { if (unsaved.size) e.preventDefault(); });

// ---------- Moving around ----------

export async function go(view: View, focus: Focus = {}) {
  if (!(await mayLeave())) return;
  set({ view, focus, peek: null, notices: state.notices.filter((n) => n.kind !== 'why') });
}

export async function openProject(id: string, view: View = 'overview') {
  await act(async () => set({ snap: await engine.snapshot(id), view, focus: {}, peek: null }));
}

let reads = 0;
let shown = 0;
let waiting: ReturnType<typeof setTimeout> | null = null;
async function refresh() {
  waiting = null;
  const id = state.snap?.meta.id;
  if (!id) return;
  const n = ++reads;
  const snap = await engine.snapshot(id).catch(() => null);
  if (snap && n > shown && state.snap?.meta.id === id) {
    shown = n;
    set({ snap });
  }
}
export function listen() {
  window.desktop.onChanged((id) => {
    if (id === state.snap?.meta.id) waiting ??= setTimeout(() => void refresh(), 80);
  });
  window.desktop.onJob((id, job) => {
    if (!state.snap || id !== state.snap.meta.id) return;
    set({ snap: { ...state.snap, job } });
    if (!['running', 'pausing'].includes(job.status)) void refresh();
  });
}
export const reloadSettings = async () => set({ settings: await engine.getSettings() });

// ---------- Jobs ----------

export const isBusy = (s: ProjectSnapshot | null) => !!s?.job && ['running', 'pausing'].includes(s.job.status);
export const busyWhy = (s: ProjectSnapshot | null) => (isBusy(s) ? `"${s!.job!.title}" is running. Pause or stop it first.` : undefined);

const SENDS: Partial<Record<JobKind, [string, string]>> = {
  read: ['Read the whole book', 'The full story text, in order, a section at a time. Later requests send the notes made so far and the passages they rest on.'],
  crosscheck: ['Check the readings', 'The readings to test, their passages, and the notes made about the whole book.'],
  prepare: ['From the book to the finished screenplay', 'At each step only what that step needs: the story text, the notes and records made from it, the plan, the designs, the scenes and your decisions. Each of the six agents reviews every step, so parts of the book are sent more than once.'],
  council: ['Review by the six agents', 'For each agent and each round: the work under review, the records it rests on, your decisions and the book passages behind it. Corrections send the parts concerned.'],
  design: ['Design characters and wardrobe', 'The story bible, the brief, the plan, the designs made so far and the passages about each person.'],
  guide: ['Write the Editor Guide', 'The approved scenes, their wardrobe records and story days. The six agents then review the guide beside the screenplay.'],
  research: ['Look something up', 'Your question. Nothing from the book is sent. The service searches the public web for it.'],
  study: ['First findings by the six agents', 'The reading records and the story text, once for each agent. A book too long for one request is sent as selected passages.'],
  agents: ['Review the screenplay with the six agents', 'For each agent and each round: the full screenplay, the story bible, the wardrobe records, the approved plan, your decisions and the book text behind the scenes. Corrections send the scenes concerned and their passages.'],
  agentReview: ['Review by one agent', 'The full screenplay, the story bible, the approved plan, your decisions and the book text behind the scenes.'],
  agentRevise: ['Ask for a targeted revision', 'The scenes to change, their neighbors, the story bible, the approved plan, your decisions and the passages behind them.'],
  bible: ['Build the story bible', 'The notes from the reading, the findings of the six agents and the book text they refer to.'],
  brief: ['Recommend a brief', 'The story bible.'],
  handoff: ['Make this document again', 'The story bible, your brief, the documents approved so far and the book passages behind them. The six agents then review it.'],
  plan: ['Plan the adaptation', 'The story bible, your brief, the list of book scenes and passages from the book.'],
  rework: ['Rework this part of the plan', 'The story bible, your brief, the plan outline and the book scenes behind this item.'],
  draft: ['Write the screenplay', 'The story bible, your brief, the approved plan, scenes already written, and the book passages behind each scene.'],
  review: ['Review the screenplay', 'The full screenplay, the story bible and the approved plan.'],
  revise: ['Propose a revision', 'The scenes to change, their neighbors, the story bible, the approved plan and the book passages behind them.'],
  continuity: ['Update continuity notes', 'The scene as it now stands and the notes from earlier scenes.'],
};

export const canResume = (s: ProjectSnapshot | null) => !!s?.job && ['paused', 'stopped', 'failed', 'interrupted'].includes(s.job.status);

/** What is known about a request that was cut off, in plain words. */
export function uncertainText(r: AiRequest) {
  const had = r.accepted ? `The service had started on it${r.chars ? ` and ${r.chars.toLocaleString('en-US')} characters had arrived` : ''}, so it was probably charged for.` : 'It is not known whether the service had started on it, so it may have been charged for.';
  return `${had} ${r.cost == null ? 'No price is set, so the app cannot estimate the cost.' : `The app has counted $${r.cost < 0.01 ? r.cost.toFixed(4) : r.cost.toFixed(2)} for it as an estimate.`}`;
}
/** Nothing that may already be paid for is asked a second time before the user has been told. */
export async function askAgain(): Promise<boolean> {
  const list = state.snap?.recovery.uncertain ?? [];
  if (!list.length) return true;
  const a = await question({
    title: list.length === 1 ? `Ask "${list[0].label}" again?` : `Ask ${list.length} requests again?`,
    body: `${list.map((r) => `${list.length > 1 ? `${r.label}: ` : ''}${uncertainText(r)}`).join(' ')} A request like this cannot be looked up afterwards, so check your account page with the service if you want to be sure. Asking again starts the answer over and is a new charge. Finished steps are not asked again.`,
    confirm: 'Ask again',
  });
  return a !== null && !!(await act(() => engine.acceptRetry(state.snap!.meta.id)));
}
export async function resume() {
  if (await askAgain()) await act(() => engine.resumeJob(state.snap!.meta.id));
}

/** AI work always goes through a dialog that shows what is sent, to whom, and the likely cost. */
export async function launch(kind: JobKind, args: Record<string, unknown> = {}, title?: string) {
  if (!(await mayLeave())) return;
  if (!(await askAgain())) return;
  const [t, sends] = SENDS[kind]!;
  set({ launch: { kind, args, title: title ?? t, sends } });
}
export async function runLocal(kind: JobKind, args: Record<string, unknown> = {}) {
  await act(() => engine.startJob(state.snap!.meta.id, kind, args));
}
