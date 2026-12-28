import type { Book, IssueKind, Paragraph, SourceIssue } from '../../shared/types';
import { fold, sha, words } from '../util';
import { headingInfo } from './structure';

export interface CoverageHints {
  printed?: { page: number; n: number }[];
  problems?: { kind: IssueKind; severity: SourceIssue['severity']; message: string; pages?: number[] }[];
  notes?: string[];
}

const ENDS = /[.!?\u2026:;\u2014\u2013-]["'\u201d\u2019)\]*_]*$|["\u201d\u2019)\]]$/;

/** Looks for signs that the text on file is not the whole book. Runs entirely on this computer. */
export function checkCoverage(book: Book, hints: CoverageHints, previous: SourceIssue[]): SourceIssue[] {
  const out: SourceIssue[] = [];
  const add = (kind: IssueKind, severity: SourceIssue['severity'], message: string, pids: string[] = [], pages?: number[]) => {
    const id = sha(`${kind}|${pids.slice(0, 20).join()}|${pages?.join() ?? ''}|${pids.length || pages ? '' : message}`, 10);
    if (out.some((i) => i.id === id)) return;
    const old = previous.find((i) => i.id === id);
    out.push({ id, kind, severity, message, pids, ...(pages ? { pages } : {}), ...(old?.resolution ? { resolution: old.resolution } : {}) });
  };
  for (const p of hints.problems ?? []) add(p.kind, p.severity, p.message, [], p.pages);
  for (const n of hints.notes ?? []) add('structure', 'warning', n);

  const story = book.chapters.filter((c) => !c.excluded);
  const paras: Paragraph[] = story.flatMap((c) => c.paragraphs.filter((p) => !p.excluded && p.kind !== 'break'));
  if (!paras.length && !book.imagePages.length) add('extraction', 'blocking', 'No readable text was found in this file.');

  // Chapter numbers should run without gaps.
  const last = new Map<string, number>();
  for (const c of story) {
    const h = headingInfo(c.title.split(':')[0]);
    if (!h || !h.n) continue;
    const prev = last.get(h.kind);
    if (h.n > (prev ?? 0) + 1) {
      const from = (prev ?? 0) + 1;
      const label = h.kind === 'number' ? 'section' : h.kind;
      const lead = story[story.indexOf(c) - 1];
      const body = lead ? lead.paragraphs.reduce((k, p) => k + words(p.text), 0) : 0;
      if (prev === undefined && h.n === 2 && lead && !headingInfo(lead.title.split(':')[0]) && body > 200) {
        add('structure', 'warning', `The numbering starts at "${c.title}". The text before it seems to be ${label} 1 without its heading.`, [c.paragraphs[0].id]);
        last.set(h.kind, h.n);
        continue;
      }
      const missing = h.n - 1 === from ? `${label} ${from}` : `${label}s ${from} to ${h.n - 1}`;
      add('missing-chapter', 'blocking', `The numbering jumps to "${c.title}". ${missing[0].toUpperCase()}${missing.slice(1)} may be missing.`, [c.paragraphs[0].id]);
    } else if (prev !== undefined && h.n === prev) {
      add('duplicate', 'warning', `Two parts in a row are numbered the same ("${c.title}").`, [c.paragraphs[0].id]);
    }
    last.set(h.kind, h.n);
    // Numbered sections inside a larger division start again at one.
    if (h.kind === 'part' || h.kind === 'book' || h.kind === 'volume') for (const k of ['number', 'section']) last.delete(k);
    if (['part', 'book', 'volume'].includes(h.kind)) {
      const next = story[story.indexOf(c) + 1];
      const nh = next && headingInfo(next.title.split(':')[0]);
      if (nh?.n === 1) last.delete(nh.kind);
    }
  }
  for (const c of story) {
    const n = c.paragraphs.filter((p) => p.kind === undefined || p.kind === 'text').reduce((s, p) => s + words(p.text), 0);
    if (n < 5) add('structure', 'warning', `"${c.title}" has a heading but almost no text.`, [c.paragraphs[0].id]);
  }

  // Printed page numbers should advance with the pages of the file.
  const printed = [...(hints.printed ?? [])].sort((a, b) => a.page - b.page);
  for (let i = 1; i < printed.length; i++) {
    const a = printed[i - 1];
    const b = printed[i];
    const lost = (b.n - a.n) - (b.page - a.page);
    // Only trust a jump that the next numbered page agrees with.
    const next = printed[i + 1];
    if (b.n > a.n && lost > 0 && lost < 60 && (!next || next.n - b.n === next.page - b.page)) {
      const x = a.n + (b.page - a.page);
      const y = b.n - 1;
      add('missing-page', 'blocking', `Printed page numbers jump from ${a.n} to ${b.n}. ${x >= y ? `Page ${y}` : `Pages ${x} to ${y}`} may be missing.`, [], [a.page, b.page]);
    }
  }
  const image = book.imagePages.filter((p) => !book.ocrPages.includes(p));
  if (image.length) {
    const edges = image.every((p) => p === 1 || p === book.pageCount);
    add('scanned', edges ? 'warning' : 'blocking', image.length === 1
      ? `Page ${image[0]} is a picture with no text in it.`
      : `${image.length} pages are pictures with no text in them.`, [], image);
  }

  // Damaged characters.
  const broken = paras.filter((p) => /\uFFFD|[\u0000-\u0008\u000E-\u001F]|[\uE000-\uF8FF]|\u00e2\u20ac|\u00c3[\u0080-\u00bf]/.test(p.text));
  if (broken.length) {
    add('extraction', broken.length > Math.max(3, paras.length * 0.01) ? 'blocking' : 'warning',
      `${broken.length === 1 ? 'One paragraph has' : `${broken.length} paragraphs have`} damaged characters.`, broken.map((p) => p.id));
  }
  const fused = paras.filter((p) => /[A-Za-z]{32,}/.test(p.text));
  if (fused.length) add('extraction', fused.length > 5 ? 'blocking' : 'warning', `${fused.length === 1 ? 'One paragraph has' : `${fused.length} paragraphs have`} words run together with no spaces.`, fused.map((p) => p.id));

  // Repeated passages.
  const first = new Map<string, number>();
  let run: string[] = [];
  let expect = -1;
  const flush = () => {
    const w = run.reduce((s, id) => s + words(paras.find((p) => p.id === id)!.text), 0);
    if (run.length >= 3 || w >= 150) add('duplicate', 'blocking', `${run.length === 1 ? 'A long paragraph appears' : `${run.length} paragraphs in a row appear`} twice.`, run);
    else if (run.length && w >= 25) add('duplicate', 'warning', 'A paragraph appears twice. This may be deliberate repetition.', run);
    run = [];
  };
  paras.forEach((p, i) => {
    const k = fold(p.text);
    const at = first.get(k);
    if (at === undefined || words(p.text) < 6) {
      if (at === undefined) first.set(k, i);
      flush();
      expect = -1;
      return;
    }
    if (expect !== at) flush();
    run.push(p.id);
    expect = at + 1;
  });
  flush();

  // Passages that stop in the middle of a sentence.
  const cut: string[] = [];
  for (const c of story) {
    const body = c.paragraphs.filter((p) => !p.excluded && !p.kind);
    body.forEach((p, i) => {
      if (words(p.text) < 9 || ENDS.test(p.text.trim())) return;
      if (i === body.length - 1 && c === story.at(-1)) add('truncated', 'blocking', 'The last paragraph of the book stops in the middle of a sentence.', [p.id]);
      else if (i === body.length - 1) add('truncated', 'warning', `"${c.title}" stops in the middle of a sentence.`, [p.id]);
      else cut.push(p.id);
    });
  }
  if (cut.length) add('truncated', cut.length > paras.length * 0.05 && cut.length > 10 ? 'blocking' : 'warning', `${cut.length === 1 ? 'One paragraph ends' : `${cut.length} paragraphs end`} without finishing a sentence.`, cut);

  // OCR quality.
  const poor = paras.filter((p) => p.ocr && p.ocr.confidence < 55);
  if (poor.length) add('ocr-uncertain', 'blocking', `${poor.length === 1 ? 'One scanned paragraph is' : `${poor.length} scanned paragraphs are`} close to unreadable. Correct the text or accept the loss.`, poor.map((p) => p.id));
  const unsure = paras.filter((p) => p.ocr && p.ocr.confidence >= 55 && p.ocr.uncertain.length);
  if (unsure.length) add('ocr-uncertain', 'warning', `${unsure.length === 1 ? 'One scanned paragraph has' : `${unsure.length} scanned paragraphs have`} words the scanner was unsure of. They are underlined in the reader.`, unsure.map((p) => p.id));
  return out;
}

export const openBlocking = (issues: SourceIssue[]) => issues.filter((i) => i.severity === 'blocking' && !i.resolution);
