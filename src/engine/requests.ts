import path from 'node:path';
import type { AiRequest, UsageEntry } from '../shared/types';
import { exists, readJson, removeFile, writeJson } from './files';
import type { Project } from './project';
import { now } from './util';

/**
 * Every request to the AI service is written down before it leaves. If the app dies or the line drops, the
 * record says what was asked, whether the service had started on it, and what it may have cost.
 */
export const answerFile = (p: Project, stage: string, key: string) => path.join(p.dir, 'calls', stage, `${key}.json`);
const partialFile = (p: Project, r: AiRequest) => path.join(p.dir, 'calls', r.stage, `${r.key}.unfinished.json`);

const costSoFar = (r: AiRequest) => (r.rates ? (r.input * r.rates[0] + Math.ceil(r.chars / 3.5) * r.rates[1]) / 1e6 : null);

export async function openRequest(p: Project, about: Omit<AiRequest, 'id' | 'at' | 'status' | 'accepted' | 'chars'>): Promise<AiRequest> {
  const r: AiRequest = { id: p.nextId('Q'), at: now(), status: 'sent', accepted: false, chars: 0, ...about };
  // It takes the place of an earlier try at the same thing.
  const old = p.requests.open.filter((x) => x.key === r.key || (x.step === r.step && x.label === r.label));
  p.requests.open = [...p.requests.open.filter((x) => !old.includes(x)), r];
  await p.save('requests');
  for (const x of old) await removeFile(partialFile(p, x));
  return r;
}

/** Keeps what has arrived so far, at most every two seconds. It is marked unfinished and never used as an answer. */
export function partialWriter(p: Project, r: AiRequest) {
  let text = '';
  let last = Date.now();
  let busy: Promise<unknown> = Promise.resolve();
  const write = () => { busy = writeJson(partialFile(p, r), { complete: false, request: r.id, at: now(), label: r.label, text }).catch(() => undefined); };
  return {
    add(t: string) {
      text += t;
      r.chars = text.length;
      if (Date.now() - last < 2000) return;
      last = Date.now();
      write();
    },
    async end() {
      await busy;
      if (text) { write(); await busy; }
    },
  };
}

/** The answer goes to disk first, then the count of what it cost, then the request is closed. Any of them can be made good later. */
export async function finishRequest(p: Project, r: AiRequest, used: UsageEntry, answer?: object) {
  if (answer) await writeJson(answerFile(p, r.stage, r.key), { ...answer, usage: used });
  await p.addUsage(used);
  close(p, r, !!answer);
  await p.save('requests');
  await removeFile(partialFile(p, r));
}

function close(p: Project, r: AiRequest, answered: boolean) {
  p.requests.open = p.requests.open.filter((x) => x !== r);
  if (answered) p.requests.saved[r.step] = [...(p.requests.saved[r.step] ?? []).filter((x) => x !== r.label), r.label];
}

/** A request that brought no answer. `out` is false when the service certainly did no work on it. */
export async function dropRequest(p: Project, r: AiRequest, out: boolean, why: string) {
  await unfinished(p, r, out, why);
  await p.save('requests');
}

async function unfinished(p: Project, r: AiRequest, out: boolean, why: string) {
  Object.assign(r, { endedAt: now(), why, status: out ? 'interrupted' : 'refused' });
  if (!out) { r.cost = 0; return; }
  if (r.local) { r.cost = 0; r.cleared = now(); return; }
  r.cost = costSoFar(r);
  // Counted as spent, so that a limit still holds if the service did bill it.
  await p.addUsage({
    at: now(), stage: r.stage, label: `${r.label} (interrupted)`, ...(r.agent ? { agent: r.agent } : {}), provider: r.host, model: r.model,
    input: r.input, cachedInput: 0, cacheWrite: 0, output: Math.ceil(r.chars / 3.5), cost: r.cost, request: r.id, estimated: true,
  });
}

/** On opening a project: settles the requests that were on their way when the app last closed. */
export async function reconcile(p: Project) {
  const loose = p.requests.open.filter((r) => r.status === 'sent');
  if (!loose.length) return;
  for (const r of loose) {
    const file = answerFile(p, r.stage, r.key);
    const done = (await exists(file)) ? await readJson<{ answer?: unknown; usage?: UsageEntry }>(file).catch(() => null) : null;
    if (done?.answer !== undefined && (!done.usage || done.usage.request === r.id)) {
      if (done.usage && !p.usage.some((u) => u.request === r.id)) await p.addUsage(done.usage);
      close(p, r, true);
      await removeFile(partialFile(p, r));
      continue;
    }
    if (p.usage.some((u) => u.request === r.id)) { close(p, r, false); continue; }
    const part = await readJson<{ request?: string; text: string }>(partialFile(p, r)).catch(() => null);
    if (part?.request === r.id) { r.chars = part.text.length; r.accepted = true; }
    await unfinished(p, r, true, 'The app closed before the answer arrived.');
  }
  await p.save('requests');
}

/** Requests that may have been billed and that the user has not yet agreed to repeat. */
export const uncertain = (p: Project) => p.requests.open.filter((r) => r.status === 'interrupted' && !r.cleared);

export async function readPartial(p: Project, id: string): Promise<{ text: string; at: string } | null> {
  const r = p.requests.open.find((x) => x.id === id);
  return r ? readJson<{ text: string; at: string }>(partialFile(p, r)).catch(() => null) : null;
}
