import { promises as fs } from 'node:fs';
import path from 'node:path';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { brandPdf } from './brand';
import type { Block } from './reports';

const W = 612;
const H = 792;
const M = 58;
const INK = rgb(0.11, 0.13, 0.17);
const SOFT = rgb(0.36, 0.39, 0.43);
const RULE = rgb(0.79, 0.81, 0.83);
const FILL = rgb(0.955, 0.96, 0.965);

/** A readable document for people, set from the same blocks as the Word file. */
export async function documentPdf(title: string, subtitle: string, blocks: Block[], fonts: string, running: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  // Whole fonts: cutting this typeface down to the letters in use loses the shapes of some of them.
  const load = async (n: string) => doc.embedFont(await fs.readFile(path.join(fonts, `SourceSans3-${n}.ttf`)), { subset: false, features: { liga: false, clig: false, dlig: false } });
  const [regular, bold, italic] = [await load('Regular'), await load('SemiBold'), await load('Italic')];
  doc.setTitle(title);
  doc.setSubject(subtitle);
  const brand = await brandPdf(doc, await fs.readFile(path.join(fonts, 'SourceSans3-Regular.ttf')), 'top');
  const known = new Set(regular.getCharacterSet());
  const safe = (s: string) => [...s.replace(/\s+/g, ' ')].map((c) => (known.has(c.codePointAt(0)!) ? c : known.has(0x25a1) ? '\u25a1' : '?')).join('');
  let page!: PDFPage;
  let y = 0;
  const next = () => { page = doc.addPage([W, H]); brand(page); y = H - M; };
  const room = (h: number) => { if (y - h < M) next(); };
  const fold = (t: string, f: PDFFont, size: number, width: number): string[] => {
    const out: string[] = [];
    for (const para of t.split('\n')) {
      let line = '';
      for (let word of safe(para).split(' ')) {
        while (f.widthOfTextAtSize(word, size) > width) { // a word longer than the line, such as an address
          let n = word.length;
          while (n > 1 && f.widthOfTextAtSize(word.slice(0, n), size) > width) n--;
          if (line) { out.push(line); line = ''; }
          out.push(word.slice(0, n));
          word = word.slice(n);
        }
        const more = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(more, size) > width) { out.push(line); line = word; } else line = more;
      }
      out.push(line);
    }
    return out;
  };
  interface Style { f: PDFFont; size: number; x: number; width: number; lead: number; color: ReturnType<typeof rgb> }
  const text = (t: string, s: Partial<Style> = {}) => {
    const { f = regular, size = 10.5, x = M, width = W - M - x, lead = size * 1.38, color = INK } = s;
    for (const l of fold(t, f, size, width)) { room(lead); y -= lead; page.drawText(l, { x, y: y + lead * 0.26, size, font: f, color }); }
  };
  /** Runs of different weight in one paragraph: a label, then its text. */
  const labelled = (label: string, t: string, f: PDFFont, color = INK) => {
    const size = 10.5;
    const lead = size * 1.38;
    const lw = bold.widthOfTextAtSize(`${safe(label)}: `, size);
    const words = safe(t).split(' ');
    let first = '';
    while (words.length && f.widthOfTextAtSize(first ? `${first} ${words[0]}` : words[0], size) <= W - 2 * M - lw) first = first ? `${first} ${words.shift()}` : words.shift()!;
    room(lead);
    y -= lead;
    page.drawText(`${safe(label)}: `, { x: M, y: y + lead * 0.26, size, font: bold, color: INK });
    if (first) page.drawText(first, { x: M + lw, y: y + lead * 0.26, size, font: f, color });
    if (words.length) text(words.join(' '), { f, color });
  };

  next();
  text(title, { f: bold, size: 24, lead: 30 });
  y -= 4;
  text(subtitle, { size: 10.5, color: SOFT });
  y -= 10;
  let fresh = false;
  for (const b of blocks) {
    if (b.t !== 'break' && b.t !== 'h1') fresh = false;
    switch (b.t) {
      case 'break': next(); fresh = true; break;
      case 'h1': if (!fresh) { room(80); y -= 16; } text(b.text, { f: bold, size: 17, lead: 22 }); y -= 4; fresh = false; break;
      case 'h2': room(56); y -= 10; text(b.text, { f: bold, size: 12.5, lead: 17 }); y -= 2; break;
      case 'label': room(48); y -= 12; page.drawLine({ start: { x: M, y: y + 2 }, end: { x: W - M, y: y + 2 }, thickness: 0.6, color: RULE }); y -= 2; text(b.text.toUpperCase(), { f: bold, size: 9, lead: 13, color: SOFT }); y -= 2; break;
      case 'p': if (b.label) labelled(b.label, b.text, b.quiet ? italic : regular); else text(b.text, b.quiet ? { f: italic, size: 9.5, color: SOFT } : {}); y -= 4; break;
      case 'li': { room(15); const at = y; text(b.text, { x: M + 14 }); const pg = page; if (at - 14.5 >= M) pg.drawCircle({ x: M + 5, y: at - 14.5 + 14.5 * 0.26 + 3.4, size: 1.5, color: INK }); y -= 2.5; break; }
      case 'step': { const lines = fold(b.text, regular, 10.5, W - 2 * M - 72).length; room(Math.min(lines, 3) * 14.5 + 6); y -= 3; const lead = 14.5; page.drawText(b.tag, { x: M, y: y - lead + lead * 0.26 + 0.4, size: 8.5, font: bold, color: SOFT }); text(b.text, { x: M + 72 }); y -= 3; break; }
      case 'line': {
        const x = M + 84;
        const width = W - M - x - 12;
        const said = fold(b.text, regular, 11, width);
        const how = fold(b.delivery || 'None required', regular, 10, W - M - x);
        const lead = 15;
        room(Math.min(14 + said.length * lead + 10 + how.length * 13.8 + 6, H - 2 * M));
        y -= 4;
        const head = 16;
        const h = head + said.length * lead + 8;
        if (y - h >= M) page.drawRectangle({ x: M + 72, y: y - h, width: W - 2 * M - 72, height: h, color: FILL });
        page.drawText('DIALOGUE', { x: M, y: y - 12, size: 8.5, font: bold, color: SOFT });
        page.drawText(safe(b.speaker), { x, y: y - 12.5, size: 10.5, font: bold, color: INK });
        if (b.heard) page.drawText(safe(`(${b.heard})`), { x: x + bold.widthOfTextAtSize(safe(b.speaker), 10.5) + 6, y: y - 12.5, size: 9.5, font: italic, color: SOFT });
        y -= head;
        text(b.text, { x, width, size: 11, lead });
        y -= 10;
        page.drawText('DELIVERY', { x: M, y: y - 13.8 + 3.9, size: 8.5, font: bold, color: SOFT });
        text(b.delivery || 'None required', { x, size: 10, lead: 13.8, ...(b.delivery ? {} : { color: SOFT }) });
        y -= 5;
        break;
      }
      case 'table': {
        const total = b.widths.reduce((s, n) => s + n, 0);
        const w = b.widths.map((n) => (n / total) * (W - 2 * M));
        const size = 9;
        const lead = 12;
        const row = (cells: string[], f: PDFFont, fill: boolean) => {
          const all = cells.map((c, i) => fold(c, f, size, w[i] - 10));
          let from = 0;
          const most = Math.max(...all.map((x) => x.length));
          while (from < most) { // a row longer than a page goes on over the next one
            let n = Math.min(most - from, Math.floor((y - M - 8) / lead));
            if (n < Math.min(most - from, 40)) { next(); n = Math.min(most - from, Math.floor((y - M - 8) / lead)); }
            const h = n * lead + 8;
            let x = M;
            all.forEach((ls, i) => {
              page.drawRectangle({ x, y: y - h, width: w[i], height: h, borderColor: RULE, borderWidth: 0.6, ...(fill ? { color: FILL } : {}) });
              ls.slice(from, from + n).forEach((l, k) => page.drawText(l, { x: x + 5, y: y - 4 - (k + 1) * lead + 3.4, size, font: f, color: INK }));
              x += w[i];
            });
            y -= h;
            from += n;
          }
        };
        room(50);
        y -= 4;
        row(b.head, bold, true);
        for (const r of b.rows) row(r, regular, false);
        y -= 8;
      }
    }
  }
  const pages = doc.getPages();
  pages.forEach((pg, i) => {
    pg.drawText(fold(running, regular, 8.5, W - 2 * M - 60)[0], { x: M, y: 32, size: 8.5, font: regular, color: SOFT });
    const n = `${i + 1} of ${pages.length}`;
    pg.drawText(n, { x: W - M - regular.widthOfTextAtSize(n, 8.5), y: 32, size: 8.5, font: regular, color: SOFT });
  });
  return doc.save();
}
