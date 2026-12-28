import type { Chapter, Paragraph } from '../../shared/types';
import { pad, words } from '../util';

/** A block of text in reading order, before chapters are worked out. */
export interface Block {
  text: string;
  page?: number;
  heading?: boolean;
  /** Start a chapter here even if the text does not look like a heading. */
  chapterTitle?: string;
  break?: boolean;
  exclude?: string;
  ocr?: Paragraph['ocr'];
}

const NUM_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

export function romanToInt(s: string): number | null {
  if (!/^(?=[MDCLXVI])M*(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/i.test(s)) return null;
  const v: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  const u = s.toUpperCase();
  let n = 0;
  for (let i = 0; i < u.length; i++) n += v[u[i]] < (v[u[i + 1]] ?? 0) ? -v[u[i]] : v[u[i]];
  return n;
}

export function parseNumber(s: string): number | null {
  const t = s.trim().toLowerCase().replace(/[.:]$/, '');
  if (/^\d{1,3}$/.test(t)) return Number(t);
  const r = romanToInt(t);
  if (r) return r;
  if (ORDINALS.includes(t)) return ORDINALS.indexOf(t) + 1;
  if (NUM_WORDS.includes(t)) return NUM_WORDS.indexOf(t) + 1;
  const [a, b] = t.split(/[\s-]+/);
  if (TENS.includes(a)) return (TENS.indexOf(a) + 2) * 10 + (b ? NUM_WORDS.indexOf(b) + 1 : 0);
  return null;
}

const NUM = String.raw`(?:\d{1,3}|[ivxlcdm]+|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-](?:one|two|three|four|five|six|seven|eight|nine))?|${[...NUM_WORDS, ...ORDINALS].join('|')})`;
const LABELED = new RegExp(String.raw`^(chapter|part|book|volume|section|act|letter|canto|stave)\s+(${NUM})\b[.:\u2014\u2013-]*\s*(.*)$`, 'i');
const NAMED = /^(prologue|epilogue|preface|foreword|introduction|afterword|interlude|coda|postscript|conclusion)\b[.:]?\s*(.{0,60})$/i;
const BARE = /^(?:[IVXLC]{1,7}|\d{1,3})\.?$/;

export function headingInfo(text: string): { kind: string; n: number | null } | null {
  const t = text.trim();
  if (t.length > 120) return null;
  const l = t.match(LABELED);
  if (l) {
    // "Part of me wanted…" is prose; a heading stops, breaks, or carries a short title.
    if (l[3] && /[a-z][.!?]["\u201d]?$/.test(l[3]) && words(l[3]) > 8) return null;
    return { kind: l[1].toLowerCase(), n: parseNumber(l[2]) };
  }
  if (NAMED.test(t)) return { kind: t.split(/[\s.:]/)[0].toLowerCase(), n: null };
  if (BARE.test(t)) return { kind: 'number', n: parseNumber(t.replace('.', '')) };
  return null;
}

const APPARATUS: [RegExp, string][] = [
  [/^(table of )?contents$/i, 'Table of contents'],
  [/^(copyright|colophon|imprint|legal notice)/i, 'Copyright page'],
  [/^(title ?page|half ?title|cover)/i, 'Title page'],
  [/^(also by|other books|books by|praise for|by the same author)/i, 'Publisher material'],
  [/^(about the (author|publisher)|acknowledge?ments?|bibliography|index|endnotes|footnotes)$/i, 'Back matter'],
  [/project gutenberg|uncopyright/i, 'Distributor text'],
];

export function apparatusReason(title: string): string | null {
  const t = title.trim();
  return APPARATUS.find(([r]) => r.test(t))?.[1] ?? null;
}

/** "N" + "ot now" is one word, "I" + "looked" is two. The rest of the book decides. */
export function joinLetter(cap: string, text: string, vocabulary: Map<string, number>): string {
  const letter = cap.slice(-1).toLowerCase();
  const next = text.match(/^[a-z]+/)?.[0] ?? '';
  const apart = /[aio]/.test(letter) && next !== '' && (vocabulary.get(next) ?? 0) > (vocabulary.get(letter + next) ?? 0);
  return `${cap}${apart ? ' ' : ''}${text}`;
}
/**
 * A large first letter that a converter put on a line of its own belongs to the sentence below it. A chapter number is
 * never followed by a sentence that starts in lower case, so an "I" before one is a word and not a chapter.
 */
function letters(blocks: Block[]): Block[] {
  const alone = (b: Block, next?: Block) => !b.break && !b.exclude && b.chapterTitle === undefined && /^["'\u2018\u201c]?[A-Z]$/.test(b.text.trim()) && !!next && !next.break && !next.exclude && next.chapterTitle === undefined && /^[a-z]/.test(next.text.trim());
  if (!blocks.some((b, i) => alone(b, blocks[i + 1]))) return blocks;
  const vocabulary = new Map<string, number>();
  for (const b of blocks) for (const w of b.text.toLowerCase().match(/[a-z]+/g) ?? []) vocabulary.set(w, (vocabulary.get(w) ?? 0) + 1);
  const out: Block[] = [];
  for (let i = 0; i < blocks.length; i++) {
    if (!alone(blocks[i], blocks[i + 1])) { out.push(blocks[i]); continue; }
    const next = blocks[++i];
    out.push({ ...next, text: joinLetter(blocks[i - 1].text.trim(), next.text.trim(), vocabulary) });
  }
  return out;
}

/** Turns ordered blocks into chapters with permanent ids. */
export function buildChapters(blocks: Block[]): Chapter[] {
  interface Raw { title: string; blocks: Block[]; exclude?: string }
  const raw: Raw[] = [];
  let cur: Raw | null = null;
  const start = (title: string, exclude?: string) => {
    cur = { title, blocks: [], exclude };
    raw.push(cur);
  };
  const usable = letters(blocks.filter((b) => b.break || b.text.trim()));
  for (let i = 0; i < usable.length; i++) {
    const b = usable[i];
    if (b.break) {
      cur?.blocks.push(b);
      continue;
    }
    if (b.exclude) {
      const open = raw.at(-1);
      if (!open || open.exclude !== b.exclude) start(b.exclude, b.exclude);
      raw.at(-1)!.blocks.push(b);
      cur = raw.at(-1)!;
      continue;
    }
    const info = headingInfo(b.text);
    const opens = b.chapterTitle !== undefined || info || (b.heading && !apparatusOnly(b.text, raw.at(-1)?.title));
    if (opens) {
      let title = (b.chapterTitle || b.text).replace(/\s+/g, ' ').trim();
      const next = usable[i + 1];
      // "CHAPTER I" followed by a short unpunctuated line is a number and its name.
      const nameLine = next && !next.break && !next.exclude && next.chapterTitle === undefined && !headingInfo(next.text)
        && info && info.kind !== 'number' && words(b.text) <= 3
        && (next.heading || (words(next.text) <= 10 && !/[.!?,;:"\u201d]$/.test(next.text.trim())));
      start(title);
      if (b.chapterTitle === undefined || b.chapterTitle === b.text) cur!.blocks.push({ ...b, heading: true });
      else cur!.blocks.push(b);
      if (nameLine) {
        title = `${title}: ${next.text.trim()}`;
        cur!.title = title;
        cur!.blocks.push({ ...next, heading: true });
        i++;
      }
      continue;
    }
    if (!cur || (cur as Raw).exclude) start(raw.some((r) => !r.exclude) ? 'Continued' : 'Opening');
    cur!.blocks.push(b);
  }

  // Two or more headings in a row with nothing under them are a printed contents list.
  const bare = (r: Raw) => r.blocks.every((b) => b.break || b.heading);
  for (let i = 0; i < raw.length; i++) {
    let j = i;
    while (j < raw.length && !raw[j].exclude && bare(raw[j])) j++;
    if (j - i >= 3) {
      // The last heading of the run may be the real start of chapter one.
      for (const r of raw.slice(i, j)) r.exclude = 'Table of contents';
      i = j;
    }
  }
  // A few short lines before the first chapter are a title page.
  const lead = raw.find((r) => !r.exclude);
  if (lead?.title === 'Opening' && raw.filter((r) => !r.exclude).length > 1 && lead.blocks.reduce((n, b) => n + words(b.text), 0) < 60 && lead.blocks.every((b) => words(b.text) < 16)) lead.exclude = 'Title page';
  return raw.map((r, ci) => {
    const id = `c${pad(ci + 1, 2)}`;
    const reason = r.exclude ?? apparatusReason(r.title) ?? undefined;
    return {
      id,
      title: r.title.slice(0, 160),
      ...(reason ? { excluded: true, excludeReason: reason } : {}),
      paragraphs: r.blocks.map((b, pi): Paragraph => ({
        id: `${id}.p${pad(pi + 1, 4)}`,
        text: b.break ? '* * *' : b.text.trim(),
        ...(b.page ? { page: b.page } : {}),
        ...(b.heading ? { kind: 'heading' as const } : b.break ? { kind: 'break' as const } : {}),
        ...(b.ocr ? { ocr: b.ocr } : {}),
      })),
    };
  }).filter((c) => c.paragraphs.length);
}

function apparatusOnly(text: string, currentTitle?: string) {
  // A repeated running title is not a new chapter.
  return currentTitle !== undefined && text.trim().toLowerCase() === currentTitle.trim().toLowerCase();
}

export const isSceneBreak = (t: string) => /^\s*(?:[*#~\u2022\u2042\u2015_\u2014-]\s*){1,9}$/.test(t) && !/^\s*[-\u2014]\s*$/.test(t);
