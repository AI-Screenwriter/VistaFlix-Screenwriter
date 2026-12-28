import { promises as fs } from 'node:fs';
import path from 'node:path';

const queue = new Map<string, Promise<unknown>>();
let serial = 0;

/** Writes to a temporary file, flushes it, then renames, so a crash never leaves half a file. */
export function writeAtomic(file: string, data: string | Uint8Array): Promise<void> {
  const prev = queue.get(file) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${++serial}.tmp`;
    const h = await fs.open(tmp, 'w');
    try {
      await h.writeFile(data);
      await h.sync();
    } finally {
      await h.close();
    }
    // Windows can briefly lock a file that a virus scanner or indexer has open.
    for (let i = 0; ; i++) {
      try {
        await fs.rename(tmp, file);
        break;
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (i >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(code ?? '')) {
          await fs.rm(tmp, { force: true });
          throw e;
        }
        await new Promise((r) => setTimeout(r, 25 * 2 ** i));
      }
    }
  });
  queue.set(file, next);
  void next.catch(() => undefined).finally(() => {
    if (queue.get(file) === next) queue.delete(file);
  });
  return next;
}

export const writeJson = (file: string, v: unknown) => writeAtomic(file, JSON.stringify(v, null, 1));

export async function readJson<T>(file: string): Promise<T | null> {
  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
  return JSON.parse(text) as T;
}

/** Windows can briefly hold a file, so removing one is retried as well. */
export const removeFile = (file: string) => fs.rm(file, { force: true, recursive: true, maxRetries: 8, retryDelay: 40 });

export const exists = (p: string) => fs.access(p).then(() => true, () => false);
