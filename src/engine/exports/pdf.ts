import { promises as fs } from 'node:fs';
import path from 'node:path';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { paginate, wrap, type ScriptScene } from '../screenplay/script';
import { brandPdf, coverPdf } from './brand';
import type { TitlePage } from './fountain';

const CH = 7.2;
const LH = 12;

export async function toPdf(scenes: ScriptScene[], t: TitlePage, numbers: boolean, fonts: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(await fs.readFile(path.join(fonts, 'CourierPrime-Regular.ttf')), { subset: true });
  const bold = await doc.embedFont(await fs.readFile(path.join(fonts, 'CourierPrime-Bold.ttf')), { subset: true });
  doc.setTitle(t.title);
  if (t.writer) doc.setAuthor(t.writer);
  const brand = await brandPdf(doc, await fs.readFile(path.join(fonts, 'SourceSans3-Regular.ttf')), 'foot');
  const black = rgb(0, 0, 0);
  const known = new Set(font.getCharacterSet());
  // A letter the typeface lacks is shown as a box rather than dropped.
  const safe = (s: string) => [...s].map((c) => (known.has(c.codePointAt(0)!) ? c : known.has(0x25a1) ? '\u25a1' : '?')).join('');

  const cover = doc.addPage([612, 792]);
  brand(cover);
  await coverPdf(doc, cover);
  const center = (s: string, y: number, f = font) => {
    for (const [i, l] of wrap(s, 60).entries()) cover.drawText(safe(l), { x: (612 - l.length * CH) / 2, y: y - i * LH, size: 12, font: f, color: black });
  };
  center(t.title.toUpperCase(), 520, bold);
  center(t.credit, 472);
  if (t.writer) center(t.writer, 448);
  if (t.source) center(t.source, 412);
  [...t.contact.split('\n').filter(Boolean), t.draft].forEach((l, i, a) => cover.drawText(safe(l), { x: 108, y: 72 + (a.length - 1 - i) * LH, size: 12, font, color: black }));

  const { pages } = paginate(scenes);
  pages.forEach((p, i) => {
    const pg = doc.addPage([612, 792]);
    brand(pg);
    if (i) pg.drawText(`${i + 1}.`, { x: 540 - `${i + 1}.`.length * CH, y: 750, size: 12, font, color: black });
    p.lines.forEach((l, n) => {
      if (!l.text) return;
      const y = 720 - LH - n * LH + 3;
      pg.drawText(safe(l.text), { x: l.left * CH, y, size: 12, font: l.type === 'scene_heading' ? bold : font, color: black });
      if (numbers && l.sceneNo) {
        pg.drawText(String(l.sceneNo), { x: 72, y, size: 12, font, color: black });
        pg.drawText(String(l.sceneNo), { x: 550, y, size: 12, font, color: black });
      }
    });
  });
  return doc.save();
}
