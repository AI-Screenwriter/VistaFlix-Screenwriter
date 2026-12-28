import { createHash } from 'node:crypto';

export const now = () => new Date().toISOString();

export const sha = (s: string | Uint8Array, n = 64) => createHash('sha256').update(s).digest('hex').slice(0, n);

/** JSON with sorted keys, so equal content always hashes the same. */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => `${JSON.stringify(k)}:${stable(x)}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

export const words = (s: string) => (s.match(/\S+/g) ?? []).length;

export const pad = (n: number, w = 3) => String(n).padStart(w, '0');

/** Rough token count for planning and budgets. Real usage comes from the provider. */
export const tokens = (s: string) => Math.ceil(s.length / 3.5);

/** Folds typography so a quote still matches when quote marks or dashes differ. */
export function fold(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[\u2018\u2019\u201A\u201B\u2032`]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]|--+/g, '-')
    .replace(/\u2026|(?:\. ?){3}/g, '...')
    .replace(/[*_]/g, '')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export const uniq = <T>(a: T[]) => [...new Set(a)];

export const yieldLoop = () => new Promise<void>((r) => setImmediate(r));

/** An error with advice a person can act on. */
export class UserError extends Error {
  constructor(message: string, readonly help = '') {
    super(message);
    this.name = 'UserError';
  }
}
