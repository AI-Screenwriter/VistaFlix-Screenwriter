import { Document, HeadingLevel, Packer, Paragraph } from 'docx';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { createCanvas } from '@napi-rs/canvas';

export const CHAPTERS = [1, 2, 3, 4].map((n) => ({
  title: `Chapter ${n}`,
  paras: Array.from({ length: 6 }, (_, i) => `This is paragraph ${i + 1} of chapter ${n}, in which Marta counted the ${n * 10 + i} lamps along the harbor wall and said nothing about the letter she had burned.`),
}));

export const txt = (c = CHAPTERS) => c.map((x) => `${x.title}\n\n${x.paras.join('\n\n')}`).join('\n\n\n');

export async function docx(c = CHAPTERS) {
  return Packer.toBuffer(new Document({ title: 'Harbor', creator: 'A. Writer', sections: [{ children: c.flatMap((x) => [new Paragraph({ text: x.title, heading: HeadingLevel.HEADING_1 }), ...x.paras.map((p) => new Paragraph(p))]) }] }));
}

export async function epub(o: { drop?: number; tocOnly?: string } = {}) {
  const z = new JSZip();
  z.file('mimetype', 'application/epub+zip');
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>');
  const items = CHAPTERS.map((_, i) => `<item id="c${i + 1}" href="c${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('');
  z.file('OEBPS/book.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Harbor</dc:title><dc:creator>A. Writer</dc:creator></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="cr" href="copyright.xhtml" media-type="application/xhtml+xml"/>${items}</manifest><spine><itemref idref="cr"/>${CHAPTERS.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine></package>`);
  z.file('OEBPS/nav.xhtml', `<html xmlns:epub="x"><body><nav epub:type="toc"><ol>${CHAPTERS.map((c, i) => `<li><a href="c${i + 1}.xhtml">${c.title}</a></li>`).join('')}${o.tocOnly ? `<li><a href="lost.xhtml">${o.tocOnly}</a></li>` : ''}</ol></nav></body></html>`);
  z.file('OEBPS/copyright.xhtml', '<html><body><h1>Copyright</h1><p>All rights reserved by nobody.</p></body></html>');
  CHAPTERS.forEach((c, i) => {
    if (o.drop !== i + 1) z.file(`OEBPS/c${i + 1}.xhtml`, `<?xml version="1.0"?><html><head><title/></head><body><section><h2>${c.title}</h2>${c.paras.map((p, k) => (k === 2 ? `<p>${p.replace('Marta', '<em>Marta</em>')}<a epub:type="noteref" href="#n1">1</a></p>` : `<p>${p}</p>`)).join('\n')}<hr/></section></body></html>`);
  });
  return z.generateAsync({ type: 'nodebuffer' });
}

export async function pdf(o: { skipPrinted?: number } = {}) {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.TimesRoman);
  d.setTitle('Harbor');
  let n = 0;
  for (const c of CHAPTERS) for (let part = 0; part < 2; part++) {
    n++;
    if (o.skipPrinted === n) continue;
    const p = d.addPage([420, 595]);
    p.drawText('HARBOR', { x: 180, y: 565, size: 9, font: f });
    let y = 520;
    if (!part) {
      p.drawText(c.title, { x: 160, y, size: 18, font: f });
      y -= 40;
    }
    for (const para of c.paras.slice(part * 3, part * 3 + 3)) {
      let line = '';
      let first = true;
      const flush = () => {
        p.drawText(line, { x: first ? 65 : 50, y, size: 11, font: f });
        y -= 14;
        first = false;
        line = '';
      };
      for (const w of para.split(' ')) {
        if (f.widthOfTextAtSize(`${line} ${w}`, 11) > 300) flush();
        line = line ? `${line} ${w}` : w;
      }
      flush();
    }
    p.drawText(String(n), { x: 205, y: 25, size: 9, font: f });
  }
  return Buffer.from(await d.save());
}

/** Three pages, the second a picture of text with no text layer. */
export async function scanned(lines: string[]) {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.TimesRoman);
  const typed = (t: string[]) => {
    const p = d.addPage([420, 595]);
    t.forEach((l, i) => p.drawText(l, { x: 50, y: 520 - i * 16, size: 11, font: f }));
  };
  typed(['Chapter 1', '', 'Marta walked to the harbor and waited there for the last boat.', 'It did not come.']);
  const c = createCanvas(1240, 1754);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1240, 1754);
  g.fillStyle = '#000';
  g.font = '34px "DejaVu Serif", "Liberation Serif", "Times New Roman", serif';
  lines.forEach((l, i) => g.fillText(l, 120, 200 + i * 52));
  const img = await d.embedPng(c.toBuffer('image/png'));
  d.addPage([420, 595]).drawImage(img, { x: 0, y: 0, width: 420, height: 595 });
  typed(['She went home when the lamps were lit, and told nobody.']);
  return Buffer.from(await d.save());
}

/** The look of many trade paperbacks: spaced-out headings, a large first letter, running heads. */
export async function fancyPdf() {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.TimesRoman);
  const chapter = (heading: string, cap: string, lines: [string, boolean?][], quote = '') => {
    const p = d.addPage([432, 648]);
    p.drawText(cap, { x: quote ? 68 : 63, y: 339, size: 45, font: f });
    if (quote) p.drawText(quote, { x: 59, y: 350, size: 18, font: f });
    p.drawText([...heading.replace(/ /g, '')].join(' '), { x: 140, y: 468, size: 15, font: f });
    lines.forEach(([t, indent], i) => p.drawText(t, { x: (i < 2 ? 112 : 63) + (indent ? 15 : 0), y: 349 - i * 15, size: 10, font: f }));
    const q = d.addPage([432, 648]);
    q.drawText('A WRITER', { x: 54, y: 602, size: 9, font: f });
    lines.slice(2).forEach(([t], i) => q.drawText(`Later, ${t.toLowerCase()}`, { x: 54 + (i ? 0 : 15), y: 574 - i * 15, size: 10, font: f }));
  };
  chapter('CHAPTER 1 - MARA', 'N', [['ot now. Not yet.'], ['The clock over the harbor was slow by', true], ['nine minutes and everybody in the town knew it was.'], ['She looked up at it anyway, because looking was a habit.', true], ['It was cold.']]);
  chapter('CHAPTER 2 - TOM', 'I', [['looked for her along the whole of the sea wall and'], ['found only the bucket she had left behind'], ['on the steps, with the rope still wet from the water.'], ['Nobody had seen her go, or nobody would say so to me.', true]]);
  chapter('CHAPTER 3 - MARA', 'T', [['he boat is gone," he said when I'], ['came up the steps with the lamp in my hand'], ['and the salt drying white along both of my sleeves.'], ['I told him that it was only the tide, and that was a lie.', true]], '"');
  return Buffer.from(await d.save());
}
