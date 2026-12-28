import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { App, type KeyStore } from '../../src/engine/app';
import type { JobKind } from '../../src/shared/types';

export const tmp = (n = 'vs-') => mkdtempSync(path.join(tmpdir(), n));
export const root = path.resolve(import.meta.dirname, '../..');

export class MemoryKeys implements KeyStore {
  constructor(private k: string | null = 'test-key-123') {}
  async get() { return this.k; }
  async set(k: string) { this.k = k; }
  async clear() { this.k = null; }
  available() { return true; }
}

export async function makeApp(url: string | null, dir = tmp(), kind: 'anthropic' | 'openai-compatible' = 'anthropic') {
  const app = new App({ dataDir: path.join(dir, 'data'), documentsDir: dir, fontsDir: path.join(root, 'assets/fonts'), brandDir: path.join(root, 'assets/brand'), exampleZip: path.join(root, 'assets/example.zip'), keys: new MemoryKeys(), changed() {}, jobChanged() {} });
  await app.init();
  if (url) app.settings.provider = { ...app.settings.provider, kind, baseUrl: url };
  return { app, dir };
}

export async function run(app: App, id: string, kind: JobKind, args: Record<string, unknown> = {}) {
  await app.startJob(id, kind, args);
  await app.settle(id);
  const j = app.snapshot(id).job!;
  if (j.status !== 'done') throw new Error(`${kind} ended ${j.status}: ${j.error?.message} ${j.error?.help}`);
  return app.snapshot(id);
}
