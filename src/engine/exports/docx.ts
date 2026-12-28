import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, Packer, PageBreak, PageNumber, Paragraph, ShadingType, Tab, TabStopType, Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';
import type { ElementType } from '../../shared/types';
import { displayText, type ScriptScene } from '../screenplay/script';
import { coverDocx, LABEL, reportHeader, scriptFooter, scriptHeader } from './brand';
import type { TitlePage } from './fountain';
import type { Block } from './reports';

const IN = 1440;
const FMT: Record<ElementType, { left: number; right: number; before: number }> = {
  scene_heading: { left: 0, right: 0, before: 480 }, action: { left: 0, right: 0, before: 240 }, character: { left: 2.2 * IN, right: 0, before: 240 },
  parenthetical: { left: 1.6 * IN, right: 2 * IN, before: 0 }, dialogue: { left: IN, right: 1.5 * IN, before: 0 }, transition: { left: 0, right: 0, before: 240 },
};

export async function scriptDocx(scenes: ScriptScene[], t: TitlePage, numbers: boolean): Promise<Uint8Array> {
  const center = (text: string, before = 0, bold = false) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before }, children: [new TextRun({ text, bold })] });
  const page = { size: { width: 12240, height: 15840 }, margin: { top: IN, bottom: IN, left: 1.5 * IN, right: IN, header: IN / 2, footer: 500 } };
  const style = (id: ElementType, name: string, next: string) => ({
    id: name.replace(/ /g, ''), name, basedOn: 'Normal', next: next.replace(/ /g, ''), quickFormat: true,
    run: { bold: id === 'scene_heading' },
    paragraph: {
      indent: { left: FMT[id].left, right: FMT[id].right }, spacing: { before: FMT[id].before, after: 0, line: 240 },
      keepNext: ['scene_heading', 'character', 'parenthetical'].includes(id), alignment: id === 'transition' ? AlignmentType.RIGHT : AlignmentType.LEFT,
    },
  });
  const NAME: Record<ElementType, string> = { scene_heading: 'Scene Heading', action: 'Action', character: 'Character', parenthetical: 'Parenthetical', dialogue: 'Dialogue', transition: 'Transition' };
  const doc = new Document({
    title: t.title, creator: t.writer || LABEL,
    styles: {
      default: { document: { run: { font: 'Courier New', size: 24 }, paragraph: { spacing: { line: 240, after: 0 } } } },
      paragraphStyles: [
        style('scene_heading', NAME.scene_heading, 'Action'), style('action', NAME.action, 'Action'), style('character', NAME.character, 'Dialogue'),
        style('parenthetical', NAME.parenthetical, 'Dialogue'), style('dialogue', NAME.dialogue, 'Action'), style('transition', NAME.transition, 'Scene Heading'),
      ],
    },
    sections: [
      { properties: { page }, headers: { default: scriptHeader(false) }, footers: { default: scriptFooter() }, children: [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 4200 }, children: [coverDocx(), new TextRun({ text: t.title.toUpperCase(), bold: true })] }), center(t.credit, 480), ...(t.writer ? [center(t.writer, 240)] : []), ...(t.source ? [center(t.source, 480)] : []), ...[...t.contact.split('\n').filter(Boolean), t.draft].map((l, i) => new Paragraph({ spacing: { before: i ? 0 : 3600 }, children: [new TextRun(l)] }))] },
      {
        properties: { page: { ...page, pageNumbers: { start: 1 } }, titlePage: true },
        headers: { default: scriptHeader(true), first: scriptHeader(false) },
        footers: { default: scriptFooter(), first: scriptFooter() },
        children: scenes.flatMap((s, si) => s.elements.map((e, i) => new Paragraph({
          style: NAME[e.type].replace(/ /g, ''),
          children: displayText(e).split('\n').map((l, k) => new TextRun({ text: `${numbers && e.type === 'scene_heading' && i === 0 && !k ? `${si + 1}  ` : ''}${l}`, ...(k ? { break: 1 } : {}) })),
        }))),
      },
    ],
  });
  return new Uint8Array(await Packer.toBuffer(doc));
}

export async function reportDocx(title: string, subtitle: string, blocks: Block[]): Promise<Uint8Array> {
  const line = { style: BorderStyle.SINGLE, size: 4, color: 'C9CCD1' };
  const cell = (text: string, head: boolean, width: number) => new TableCell({
    width: { size: width, type: WidthType.DXA }, margins: { top: 60, bottom: 60, left: 90, right: 90 }, borders: { top: line, bottom: line, left: line, right: line },
    ...(head ? { shading: { fill: 'EEF0F2' } } : {}),
    children: text.split('\n').map((l) => new Paragraph({ children: [new TextRun({ text: l, bold: head, size: 18 })] })),
  });
  const children = blocks.flatMap((b): (Paragraph | Table)[] => {
    switch (b.t) {
      case 'h1': return [new Paragraph({ heading: HeadingLevel.HEADING_1, keepNext: true, spacing: { before: 360, after: 120 }, children: [new TextRun(b.text)] })];
      case 'h2': return [new Paragraph({ heading: HeadingLevel.HEADING_2, keepNext: true, spacing: { before: 240, after: 80 }, children: [new TextRun(b.text)] })];
      case 'p': return [new Paragraph({ spacing: { after: 100 }, children: [...(b.label ? [new TextRun({ text: `${b.label}: `, bold: true })] : []), new TextRun({ text: b.text, italics: b.quiet, ...(b.quiet ? { color: '5B6169' } : {}) })] })];
      case 'li': return [new Paragraph({ bullet: { level: 0 }, spacing: { after: 40 }, children: [new TextRun(b.text)] })];
      case 'label': return [new Paragraph({ keepNext: true, spacing: { before: 200, after: 60 }, border: { top: line }, children: [new TextRun({ text: b.text.toUpperCase(), bold: true, size: 18, color: '5B6169' })] })];
      case 'step': return [new Paragraph({ spacing: { before: 60, after: 60 }, indent: { left: 1300, hanging: 1300 }, tabStops: [{ type: TabStopType.LEFT, position: 1300 }], children: [new TextRun({ text: b.tag, bold: true, size: 18, color: '5B6169' }), new TextRun({ children: [new Tab()] }), new TextRun(b.text)] })];
      case 'line': {
        const shade = { type: ShadingType.CLEAR, fill: 'F3F4F6' };
        return [
          new Paragraph({ keepNext: true, spacing: { before: 100, after: 0 }, shading: shade, indent: { left: 1300, hanging: 1300 }, tabStops: [{ type: TabStopType.LEFT, position: 1300 }], children: [new TextRun({ text: 'DIALOGUE', bold: true, size: 18, color: '5B6169' }), new TextRun({ children: [new Tab()] }), new TextRun({ text: b.speaker, bold: true }), ...(b.heard ? [new TextRun({ text: ` (${b.heard})`, italics: true, color: '5B6169' })] : [])] }),
          new Paragraph({ keepNext: true, spacing: { after: 0 }, shading: shade, indent: { left: 1300 }, children: [new TextRun({ text: b.text, size: 22 })] }),
          new Paragraph({ spacing: { before: 40, after: 120 }, indent: { left: 1300, hanging: 1300 }, tabStops: [{ type: TabStopType.LEFT, position: 1300 }], children: [new TextRun({ text: 'DELIVERY', bold: true, size: 18, color: '5B6169' }), new TextRun({ children: [new Tab()] }), new TextRun({ text: b.delivery || 'None required', ...(b.delivery ? {} : { color: '5B6169' }) })] }),
        ];
      }
      case 'break': return [new Paragraph({ children: [new PageBreak()] })];
      case 'table': {
        const total = 9360;
        const w = b.widths.map((x) => Math.round((x / b.widths.reduce((s, y) => s + y, 0)) * total));
        return [new Table({ width: { size: total, type: WidthType.DXA }, columnWidths: w, rows: [new TableRow({ tableHeader: true, children: b.head.map((h, i) => cell(h, true, w[i])) }), ...b.rows.map((r) => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, false, w[i])) }))] }), new Paragraph('')];
      }
    }
  });
  const doc = new Document({
    title, creator: LABEL,
    styles: { default: { document: { run: { font: 'Calibri', size: 21 } }, heading1: { run: { font: 'Calibri', size: 32, bold: true, color: '1D2530' } }, heading2: { run: { font: 'Calibri', size: 24, bold: true, color: '1D2530' } } } },
    sections: [{
      properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: IN, bottom: IN, left: IN, right: IN, header: 500 } } },
      headers: { default: reportHeader() },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: 18 })] })] }) },
      children: [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: title, font: 'Calibri', size: 44, bold: true })] }), new Paragraph({ spacing: { after: 240 }, children: [new TextRun({ text: subtitle, color: '5B6169' })] }), ...children],
    }],
  });
  return new Uint8Array(await Packer.toBuffer(doc));
}
