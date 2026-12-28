import { createRequire } from 'node:module';
import path from 'node:path';
import { UserError, yieldLoop } from '../util';
import { headingInfo, isSceneBreak, type Block } from './structure';

export interface PdfLine { text: string; x: number; y: number; size: number; right: number; /** A large opening letter that still has to be joined to this line. */ cap?: string }
export interface PdfPage {
  page: number;
  height: number;
  lines: PdfLine[];
  image: boolean;
  /** Filled in by OCR; replaces lines. */
  ocr?: { paragraphs: { text: string; confidence: number; uncertain: string[] }[]; confidence: number };
}

const nodeRequire = createRequire(import.meta.url);
/** Files outside the app archive, where native code and workers can load them. */
export const unpacked = (p: string) => p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');

async function open(data: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const root = path.dirname(nodeRequire.resolve('pdfjs-dist/package.json'));
  const dir = (n: string) => `${unpacked(path.join(root, n)).replace(/\\/g, '/')}/`;
  try {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(data), standardFontDataUrl: dir('standard_fonts'), cMapUrl: dir('cmaps'), cMapPacked: true, wasmUrl: dir('wasm'), verbosity: 0 }).promise;
    return { pdfjs, doc };
  } catch (e) {
    if ((e as Error).name === 'PasswordException') throw new UserError('This PDF is protected with a password.', 'Save an unlocked copy, then import that.');
    throw new UserError('This PDF could not be opened. The file may be damaged or incomplete.', 'Open it in a PDF reader and save a new copy.');
  }
}

interface Item { s: string; x: number; y: number; w: number; h: number }
const CAP = /^["'\u2018\u201c]?\p{Lu}$/u;

/** Finds large opening letters that hang beside the first lines of a chapter. */
function dropCaps(items: Item[]) {
  const body = median(items.filter((i) => i.s.trim()).map((i) => i.h));
  const beside = (c: Item) => items.some((i) => i !== c && i.s.trim() && i.h < c.h * 0.6 && i.x >= c.x + c.w * 0.8 && i.y > c.y - body && i.y < c.y + c.h);
  const caps = items.filter((i) => CAP.test(i.s.trim()) && i.h > body * 1.9 && beside(i));
  const used = new Set(caps);
  return {
    caps: caps.map((c) => {
      // An opening quotation mark is often set on its own, smaller than the letter.
      const quote = items.find((i) => /^["'\u2018\u201c]$/.test(i.s.trim()) && Math.abs(i.x + i.w - c.x) < body && i.y > c.y - body && i.y < c.y + c.h);
      if (!quote) return c;
      used.add(quote);
      return { ...c, s: quote.s.trim() + c.s.trim(), x: quote.x, w: c.x + c.w - quote.x };
    }),
    rest: items.filter((i) => !used.has(i)),
  };
}

function restoreCap(c: Item, lines: PdfLine[]) {
  const wrapped = lines.filter((l) => l.size < c.h * 0.6 && l.x >= c.x + c.w * 0.8 && l.y > c.y - l.size && l.y < c.y + c.h);
  if (!wrapped.length) return;
  // Lines beside the letter start further right; move them back to the margin.
  const shift = wrapped[0].x - c.x;
  for (const l of wrapped) l.x -= shift;
  wrapped[0].cap = c.s.trim();
}

/** "N" + "ot now" is one word, "I" + "looked" is two. The rest of the book decides. */
function joinCap(l: PdfLine, vocabulary: Map<string, number>) {
  const cap = l.cap!;
  delete l.cap;
  const letter = cap.slice(-1).toLowerCase();
  const next = l.text.match(/^[a-z]+/)?.[0] ?? '';
  const apart = /[aio]/.test(letter) && next !== '' && (vocabulary.get(next) ?? 0) > (vocabulary.get(letter + next) ?? 0);
  l.text = `${cap}${apart ? ' ' : ''}${l.text}`;
}

/** Cleans one printed line, closing up letter-spaced headings such as "C H A P T E R 1". */
export function tidy(raw: string): string {
  // Characters whose font gives no readable letter stay visible as unreadable.
  const t = raw.replace(/[\u0000-\u0008\u000e-\u001f]/g, '\ufffd').trim();
  const parts = t.split(/\s+/);
  const single = parts.filter((p) => p.length === 1).length;
  if (parts.length < 5 || single < parts.length * 0.7 || !/\p{Lu}/u.test(t) || /\p{Ll}/u.test(t) || !parts.some((p) => /^\p{Lu}$/u.test(p))) return t.replace(/\s+/g, ' ');
  // A wider gap is a word break where the file kept one.
  return t.split(/\s{2,}/).map((w) => w.replace(/\s/g, '')
    .replace(/(\p{L})(\d)/gu, '$1 $2').replace(/(\d)(\p{L})/gu, '$1 $2').replace(/([\p{L}\d])([-\u2013\u2014])(?=[\p{L}\d])/gu, '$1 $2 ')).join(' ');
}

export async function readPdfPages(data: Uint8Array, onPage: (n: number, total: number) => void, check: () => void) {
  const { pdfjs, doc } = await open(data);
  const pages: PdfPage[] = [];
  const failed: number[] = [];
  const vocabulary = new Map<string, number>();
  const meta = await doc.getMetadata().catch(() => null);
  const info = (meta?.info ?? {}) as { Title?: string; Author?: string };
  for (let n = 1; n <= doc.numPages; n++) {
    check();
    onPage(n, doc.numPages);
    try {
      const page = await doc.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items = content.items.filter((i): i is Extract<typeof i, { str: string }> => 'str' in i && i.str !== '')
        .map((i) => ({ s: i.str, x: i.transform[4] as number, y: i.transform[5] as number, w: i.width, h: Math.hypot(i.transform[2] as number, i.transform[3] as number) || i.height }));
      const { caps, rest } = dropCaps(items);
      const rows: (typeof items)[] = [];
      for (const it of rest) {
        const row = rows.find((r) => Math.abs(r[0].y - it.y) < Math.max(2, r[0].h * 0.4));
        if (row) row.push(it);
        else if (it.s.trim()) rows.push([it]);
      }
      const lines = rows.map((r): PdfLine => {
        r.sort((a, b) => a.x - b.x);
        let t = '';
        let end: number | null = null;
        for (const it of r) {
          if (end !== null && it.x - end > it.h * 0.18 && !/\s$/.test(t) && !/^\s/.test(it.s)) t += ' ';
          t += it.s;
          end = it.x + it.w;
        }
        const solid = r.filter((i) => i.s.trim());
        return { text: tidy(t), x: Math.min(...solid.map((i) => i.x)), y: r[0].y, size: Math.max(...solid.map((i) => i.h)), right: end ?? 0 };
      }).filter((l) => l.text).sort((a, b) => b.y - a.y);
      for (const c of caps) restoreCap(c, lines);
      let image = false;
      if (lines.reduce((s, l) => s + l.text.length, 0) < 40) {
        const ops = await page.getOperatorList();
        const O = pdfjs.OPS;
        image = ops.fnArray.some((f: number) => [O.paintImageXObject, O.paintInlineImageXObject, O.paintImageMaskXObject].includes(f));
      }
      for (const l of lines) for (const w of l.text.toLowerCase().match(/[a-z]+/g) ?? []) vocabulary.set(w, (vocabulary.get(w) ?? 0) + 1);
      pages.push({ page: n, height: vp.height, lines, image });
      page.cleanup();
    } catch {
      failed.push(n);
      pages.push({ page: n, height: 0, lines: [], image: false });
    }
    await yieldLoop();
  }
  for (const p of pages) for (const l of p.lines) if (l.cap) joinCap(l, vocabulary);
  await doc.loadingTask.destroy();
  return { pages, failed, title: info.Title?.trim() ?? '', author: info.Author?.trim() ?? '' };
}

/** Draws pages as images for OCR. */
export async function renderPages(data: Uint8Array, pages: number[], each: (page: number, png: Buffer) => Promise<void>, check: () => void) {
  const { doc } = await open(data);
  const { createCanvas } = await import('@napi-rs/canvas');
  try {
    for (const n of pages) {
      check();
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(4, 2200 / base.width) });
      const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
      await page.render({ canvas: canvas as never, canvasContext: canvas.getContext('2d') as never, viewport: vp }).promise;
      await each(n, canvas.toBuffer('image/png'));
      page.cleanup();
    }
  } finally {
    await doc.loadingTask.destroy();
  }
}

const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;

/** Joins page lines into paragraphs and removes running heads and page numbers. */
export function pdfBlocks(pages: PdfPage[]): { blocks: Block[]; printed: { page: number; n: number }[] } {
  const norm = (t: string) => t.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
  const edge = (p: PdfPage) => [...new Set([p.lines[0], p.lines.at(-1)])].filter((l): l is PdfLine => !!l);
  const seen = new Map<string, number>();
  for (const p of pages) for (const l of edge(p)) seen.set(norm(l.text), (seen.get(norm(l.text)) ?? 0) + 1);
  const textPages = pages.filter((p) => p.lines.length).length;
  const printed: { page: number; n: number }[] = [];
  const numberOnly = /^[-\u2013\u2014\s[]*(?:page\s+)?(\d{1,4})(?:\s+of\s+\d+)?[-\u2013\u2014\s\]]*$/i;

  const kept = pages.map((p) => {
    const edges = new Set(edge(p));
    const lines = p.lines.filter((l) => {
      if (!edges.has(l)) return true;
      const m = l.text.match(numberOnly);
      if (m && textPages > 2) {
        printed.push({ page: p.page, n: Number(m[1]) });
        return false;
      }
      const repeated = (seen.get(norm(l.text)) ?? 0) >= Math.max(3, textPages * 0.2);
      if (repeated) {
        const n = l.text.match(/^(\d{1,4})\s|\s(\d{1,4})$/);
        if (n) printed.push({ page: p.page, n: Number(n[1] ?? n[2]) });
      }
      return !repeated;
    });
    return { ...p, lines };
  });

  const all = kept.flatMap((p) => p.lines);
  const body = median(all.map((l) => Math.round(l.size * 2) / 2)) || 12;
  const gaps = kept.flatMap((p) => p.lines.slice(1).map((l, i) => p.lines[i].y - l.y).filter((g) => g > 0 && g < body * 4));
  const lead = median(gaps) || body * 1.2;

  const known = new Map<string, number>();
  for (const l of all) for (const w of l.text.toLowerCase().match(/[a-z]+(?:-[a-z]+)*/g) ?? []) known.set(w, (known.get(w) ?? 0) + 1);
  /** "two-" + "week" keeps its hyphen when both halves are words of the book and the closed-up form is not. */
  const realHyphen = (a: string, b: string) => {
    const x = a.toLowerCase().match(/([a-z]+)-$/)![1];
    const y = b.toLowerCase().match(/^[a-z]+/)![0];
    if (known.has(`${x}-${y}`)) return true;
    return !known.has(x + y) && (known.get(x) ?? 0) > 1 && (known.get(y) ?? 0) > 1;
  };

  const blocks: Block[] = [];
  let open: (Block & { last: PdfLine; lines: number }) | null = null;
  const close = () => {
    if (!open) return;
    const { last: _l, lines: _n, ...b } = open;
    blocks.push(isSceneBreak(b.text) ? { ...b, break: true } : b);
    open = null;
  };
  for (const p of kept) {
    if (p.ocr) {
      close();
      for (const x of p.ocr.paragraphs) {
        const m = x.text.match(numberOnly);
        if (m) {
          printed.push({ page: p.page, n: Number(m[1]) });
          continue;
        }
        blocks.push({ text: x.text, page: p.page, ocr: { confidence: x.confidence, uncertain: x.uncertain } });
      }
      continue;
    }
    if (!p.lines.length) continue;
    // The left margin is the leftmost start that several lines share. On a page of dialogue most lines are indented.
    const starts = p.lines.map((l) => Math.round(l.x));
    const shared = starts.filter((x) => starts.filter((o) => Math.abs(o - x) <= 1).length > 1);
    const left = shared.length ? Math.min(...shared) : median(starts);
    const right = Math.max(...p.lines.map((l) => l.right));
    p.lines.forEach((l, i) => {
      const prev = i ? p.lines[i - 1] : null;
      const heading = (l.size > body * 1.2 || !!headingInfo(l.text)) && l.text.length < 120;
      let fresh = !open || heading || !!open.heading;
      const joined = !!(open && open.heading && heading && prev && prev.y - l.y < l.size * 2 && !headingInfo(l.text) && !headingInfo(open.text));
      if (joined) fresh = false;
      if (open && !fresh && !joined) {
        const ended = /[.!?:\u2026]["'\u201d\u2019)]*$/.test(open.text);
        // Lines that share an indent are a set-off block, unless the line above was a whole paragraph by itself.
        const inset = !!prev && Math.abs(prev.x - l.x) < 2 && !(ended && open.lines === 1);
        const indented = l.x - left > body * 0.7 && !inset;
        if (prev) {
          const gap = prev.y - l.y > lead * 1.45;
          const short = ended && prev.right < right - (right - left) * 0.18;
          fresh = gap || indented || short;
        } else fresh = indented || (ended && open.last.right < right - (right - left) * 0.18) || (ended && !/^[a-z]/.test(l.text) && indented);
      }
      if (fresh) {
        close();
        open = { text: l.text, page: p.page, last: l, lines: 1, ...(heading ? { heading: true } : {}) };
      } else {
        const o = open!;
        // Real hyphens usually sit before capitals; line-break hyphens before lower case.
        if (/[a-z]-$/.test(o.text) && /^[a-z]/.test(l.text)) o.text = (realHyphen(o.text, l.text) ? o.text : o.text.slice(0, -1)) + l.text;
        else o.text += /[\u2014-]$/.test(o.text) ? l.text : ` ${l.text}`;
        o.last = l;
        o.lines++;
      }
    });
  }
  close();
  return { blocks, printed };
}
