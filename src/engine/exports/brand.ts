import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { AlignmentType, Footer, Header, HorizontalPositionAlign, HorizontalPositionRelativeFrom, ImageRun, LineRuleType, PageNumber, Paragraph, TextRun, VerticalPositionAlign, VerticalPositionRelativeFrom } from 'docx';
import { rgb, type PDFDocument, type PDFPage } from 'pdf-lib';
import { UserError } from '../util';

/**
 * The logo, label and watermark on everything the app writes for people. Exports carry the VistaFlix emblem and wordmark, cut unaltered
 * from the approved artwork, and this one label. The app's own name stays out of them. The pictures come with the installed app.
 * Nothing from a book, a project or an AI answer reaches them, and a file that is not the approved one is refused.
 */
export const LABEL = 'VistaFlix Property';
const APPROVED = {
  'export-logo.png': 'df1959b2fa356e79b01934333de787f864ba6e300805c98ce30ea84c1e2573ee',
  'watermark.png': '8c48d2ce96647d674d5aa908928e8c89b664109c08eb8763e01d68c172a9bde3',
};
type Asset = keyof typeof APPROVED;
let dir = '';
const held = new Map<Asset, Buffer>();
export const useBrand = (from: string) => { if (from !== dir) held.clear(); dir = from; };
function asset(name: Asset): Buffer {
  let b = held.get(name);
  if (!b) {
    try { b = readFileSync(path.join(dir, name)); } catch { b = Buffer.alloc(0); }
    if (createHash('sha256').update(b).digest('hex') !== APPROVED[name]) throw new UserError('The app\'s logo files are missing or damaged.', 'Run the installer again. Your projects stay as they are.');
    held.set(name, b);
  }
  return b;
}
export const logo = () => asset('export-logo.png');
export const LOGO_FILE = 'VistaFlix logo.png';
/** The picture's width for each unit of height. */
const WIDE = 966 / 493;

// ----- PDF -----

const SOFT = rgb(0.36, 0.39, 0.43);
/**
 * Returns what to call on each new page before anything else is drawn, so that the watermark lies behind the text. The label is drawn
 * as shapes: selecting, searching or importing the text gives the document's own words only.
 */
export async function brandPdf(doc: PDFDocument, font: Buffer, place: 'top' | 'foot'): Promise<(p: PDFPage) => void> {
  doc.setCreator(LABEL);
  const [mark, small] = [await doc.embedPng(asset('watermark.png')), await doc.embedPng(asset('export-logo.png'))];
  const size = 9;
  const f = fontkit.create(font) as unknown as { unitsPerEm: number; layout(t: string): { glyphs: { path: { toSVG(): string }; advanceWidth: number }[] } };
  const scale = size / f.unitsPerEm;
  let at = 0;
  const letters = f.layout(LABEL).glyphs.map((g) => { const x = at; at += g.advanceWidth * scale; return { x, d: g.path.toSVG() }; }).filter((g) => g.d);
  return (p) => {
    const { width, height } = p.getSize();
    const wide = 440;
    p.drawImage(mark, { x: (width - wide) / 2, y: (height - wide) / 2, width: wide, height: wide });
    const high = place === 'top' ? 27 : 24;
    const side = high * WIDE;
    const x = place === 'top' ? 58 : (width - side - 7 - at) / 2;
    const y = place === 'top' ? height - 47 : 28;
    p.drawImage(small, { x, y, width: side, height: high });
    // SVG counts downward and letters are drawn upward, so the scale is turned over.
    for (const g of letters) p.drawSvgPath(flip(g.d), { x: x + side + 7 + g.x, y: y + high / 2 - 3, scale, color: SOFT });
  };
}
/** Mirrors a glyph outline, which is made of absolute M, L, Q, C and Z only, top to bottom. */
const flip = (d: string) => d.replace(/([MLQC])([^MLQCZ]*)/g, (_, c: string, n: string) => c + n.trim().split(/[\s,]+/).map((v, i) => (i % 2 ? -Number(v) : v)).join(' '));
/** The larger logo on a title page. */
export async function coverPdf(doc: PDFDocument, p: PDFPage) {
  const high = 96;
  p.drawImage(await doc.embedPng(asset('export-logo.png')), { x: (p.getWidth() - high * WIDE) / 2, y: 610, width: high * WIDE, height: high });
}

// ----- Word -----

const PT = 96 / 72;
const picture = (name: Asset, high: number, alt: string, floating?: ConstructorParameters<typeof ImageRun>[0]['floating']) => new ImageRun({
  type: 'png', data: asset(name), transformation: { width: Math.round(high * PT * (name === 'export-logo.png' ? WIDE : 1)), height: Math.round(high * PT) }, altText: { name: alt, title: alt, description: alt }, ...(floating ? { floating } : {}),
});
const center = { relative: HorizontalPositionRelativeFrom.PAGE, align: HorizontalPositionAlign.CENTER };
const watermark = () => picture('watermark.png', 440, `${LABEL} watermark`, {
  horizontalPosition: center, verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, align: VerticalPositionAlign.CENTER }, behindDocument: true, allowOverlap: true,
});
const strip = (high: number) => [picture('export-logo.png', high, 'VistaFlix logo'), new TextRun({ text: `  ${LABEL}`, font: 'Calibri', size: 17, color: '5B6169' })];
/** The larger logo on a title page. It floats, so the lines below stay where they were. */
export const coverDocx = () => picture('export-logo.png', 96, 'VistaFlix logo', { horizontalPosition: center, verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 86 * 12700 }, allowOverlap: true });
/** A script's header holds its page number, so the logo goes to the foot, which scripts leave empty. */
export const scriptHeader = (numbered: boolean) => new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [watermark(), ...(numbered ? [new TextRun({ children: [PageNumber.CURRENT, '.'] })] : [])] })] });
export const scriptFooter = () => new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { line: 240, lineRule: LineRuleType.AUTO }, children: strip(24) })] });
export const reportHeader = () => new Header({ children: [new Paragraph({ children: [watermark(), ...strip(27)] })] });

// ----- Plain text and packages -----

/** Fountain programs leave out what stands between these signs when they print or import. */
export const FOUNTAIN_NOTE = `/* ${LABEL} */`;
export const markdownBrand = () => `\n---\n\n![VistaFlix logo](<${LOGO_FILE}>)\n\n${LABEL}\n`;
/** Kept in one folder of a backup, which is left out again when the backup is opened. */
export const ZIP_FOLDER = 'VistaFlix/';
export const zipBrand = (): [string, string | Buffer][] => [
  [`${ZIP_FOLDER}logo.png`, asset('export-logo.png')],
  [`${ZIP_FOLDER}manifest.txt`, `${LABEL}\n\nThis zip file is a project backup.\nTo use it, choose "Open a project file" in the project library.\nThe project's own files are stored exactly as they are, without a logo or watermark.\n`],
];
