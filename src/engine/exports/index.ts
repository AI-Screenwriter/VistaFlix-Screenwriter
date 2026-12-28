import { promises as fs } from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import type { ScriptElement } from '../../shared/types';
import { writeAtomic } from '../files';
import type { Progress } from '../ingest';
import { scopeNote, type Project } from '../project';
import { currentScript, displayText, paginate, type ScriptScene } from '../screenplay/script';
import { UserError } from '../util';
import { reportDocx, scriptDocx } from './docx';
import { readFdx, toFdx } from './fdx';
import { readFountain, toFountain, type TitlePage } from './fountain';
import { toPdf } from './pdf';
import { consensus } from '../agents/state';
import { scriptHash } from '../screenplay/script';
import { report, REPORT_TITLE, sourceMapCsv, toMarkdown, type ReportKey } from './reports';

export type ScriptFormat = 'pdf' | 'docx' | 'fountain' | 'fdx';
export interface ExportRequest {
  script: ScriptFormat[];
  reports: ReportKey[];
  sourceMap: boolean;
  sceneNumbers: boolean;
  writer: string;
  contact: string;
}
export interface ExportResult {
  folder: string;
  files: { name: string; checks: string }[];
  /** The reviewed revision these files contain, and whether all five agents approved exactly that text. */
  revision?: { id: string; approved: boolean; scriptHash: string } | null;
}

const flat = (s: ScriptScene[]) => s.flatMap((x) => x.elements).map((e): ScriptElement => ({ type: e.type, text: displayText(e).replace(/\s+/g, ' ') }));
const squash = (s: string) => s.replace(/\s+/g, '');

function sameScript(want: ScriptElement[], got: ScriptElement[], format: string) {
  const g = got.map((e) => ({ type: e.type, text: e.text.replace(/\s+/g, ' ').trim() }));
  const at = want.findIndex((w, i) => w.type !== g[i]?.type || w.text !== g[i]?.text);
  if (at >= 0 || g.length !== want.length) throw new UserError(`The ${format} file did not match the screenplay when it was read back, so it was not saved.`, `First difference: "${(want[Math.max(0, at)] ?? g[want.length]).text.slice(0, 60)}"`);
}

/** Writes files and reads each one back. A file that fails its check is not kept. */
export async function exportProject(P: Project, req: ExportRequest, fonts: string, progress: Progress): Promise<ExportResult> {
  const total = req.script.length + req.reports.length + (req.sourceMap ? 1 : 0);
  if (!total) throw new UserError('Choose at least one file to export.');
  const script = currentScript(P);
  if (req.script.length && !script.length) throw new UserError('No scenes have been written yet.');
  const status = P.snapshot().status;
  const panel = consensus(P);
  const rev = P.agents.revisions.find((r) => r.id === panel.revision);
  // The files are made from `script` below, so this is the text that was approved or the label is not used.
  if (rev && rev.scriptHash !== scriptHash(script)) throw new UserError('The screenplay changed while it was being exported.', 'Export it again.');
  const revision = rev ? { id: rev.id, approved: panel.approved, scriptHash: rev.scriptHash } : null;
  const label = revision ? `${revision.id}, ${revision.approved ? 'approved by all five editorial agents' : 'not approved by all five editorial agents'}` : 'not reviewed by the editorial agents in this form';
  const day = new Date();
  const stamp = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const book = P.book;
  const full = P.approvedPlan ? script.length === P.approvedPlan.scenes.length : false;
  // A script made from part of a book has to say so on its own first page, where nobody can miss it.
  const used = book?.chapters.filter((c) => !c.excluded) ?? [];
  const part = !scopeNote(P) ? '' : used.length === 1 && used[0].title.length <= 24 ? `${used[0].title} of ` : 'part of ';
  const title: TitlePage = {
    title: book?.title ?? P.meta.name, credit: req.writer ? 'Adapted for the screen by' : 'Screenplay adaptation', writer: req.writer,
    source: book ? `Based on ${part}"${book.title}"${book.author ? ` by ${book.author}` : ''}` : '', contact: req.contact,
    draft: `${status.complete ? 'Draft' : full ? 'Working draft' : 'Partial draft'}${revision ? ` ${revision.id}` : ''}, ${stamp}`,
  };
  const base = (book?.title ?? P.meta.name).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').slice(0, 60).trim() || 'Screenplay';
  const folder = path.join(P.dir, 'exports', `${stamp} ${String(day.getHours()).padStart(2, '0')}${String(day.getMinutes()).padStart(2, '0')}${String(day.getSeconds()).padStart(2, '0')}`);
  await fs.mkdir(folder, { recursive: true });
  const files: ExportResult['files'] = [];
  let done = 0;
  const save = async (name: string, data: string | Uint8Array, checks: string) => {
    await writeAtomic(path.join(folder, name), data);
    files.push({ name, checks });
    done++;
  };
  const want = flat(script);
  for (const f of req.script) {
    progress.check();
    progress.step('Exporting', `Screenplay, ${f.toUpperCase()}`, done, total);
    if (f === 'fountain') {
      const t = toFountain(script, title, req.sceneNumbers);
      sameScript(want, readFountain(t), 'Fountain');
      await save(`${base}.fountain`, t, 'Read back and matched line by line');
    } else if (f === 'fdx') {
      const t = toFdx(script, title, req.sceneNumbers);
      sameScript(want, readFdx(t), 'FDX');
      await save(`${base}.fdx`, t, 'Structure checked, read back and matched line by line');
    } else if (f === 'pdf') {
      const data = await toPdf(script, title, req.sceneNumbers, fonts);
      await checkPdf(data, script);
      await save(`${base}.pdf`, data, `Text read back, ${paginate(script).pages.length} script pages`);
    } else {
      const data = await scriptDocx(script, title, req.sceneNumbers);
      await checkDocx(data, want.map((w) => w.text));
      await save(`${base}.docx`, data, 'Opened and text matched');
    }
  }
  const sub = `${base}. ${status.headline}. Screenplay revision: ${label}. Exported ${stamp}.`;
  for (const r of req.reports) {
    progress.check();
    progress.step('Exporting', REPORT_TITLE[r], done, total);
    const blocks = report(P, r);
    const data = await reportDocx(REPORT_TITLE[r], sub, blocks);
    await checkDocx(data, blocks.flatMap((b) => ('text' in b && b.text ? [b.text] : [])));
    await writeAtomic(path.join(folder, `${base} - ${REPORT_TITLE[r]}.md`), toMarkdown(REPORT_TITLE[r], sub, blocks));
    await save(`${base} - ${REPORT_TITLE[r]}.docx`, data, 'Opened and text matched. A Markdown copy is beside it');
  }
  if (req.sourceMap) {
    progress.step('Exporting', 'Source map', done, total);
    await save(`${base} - Source Map.csv`, sourceMapCsv(P), `${P.storyParagraphs().length} paragraphs listed`);
  }
  progress.step('Exporting', 'Finished', total, total);
  return { folder, files, revision };
}

async function checkDocx(data: Uint8Array, texts: string[]) {
  const { DOMParser } = await import('@xmldom/xmldom');
  const zip = await JSZip.loadAsync(data);
  const xml = await zip.file('word/document.xml')!.async('string');
  const doc = new DOMParser({ onError: (_l, m) => { throw new Error(m); } }).parseFromString(xml, 'text/xml');
  const body = squash(Array.from(doc.getElementsByTagName('w:t')).map((t) => t.textContent ?? '').join(''));
  const lost = texts.find((t) => !body.includes(squash(t)));
  if (lost) throw new UserError('The DOCX file did not match when it was read back, so it was not saved.', `Missing: "${lost.slice(0, 60)}"`);
}

async function checkPdf(data: Uint8Array, script: ScriptScene[]) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data), verbosity: 0 }).promise;
  const { pages } = paginate(script);
  try {
    if (doc.numPages !== pages.length + 1) throw new UserError('The PDF has the wrong number of pages, so it was not saved.');
    for (let i = 0; i < pages.length; i++) {
      const c = await (await doc.getPage(i + 2)).getTextContent();
      const got = squash(c.items.map((x) => ('str' in x ? x.str : '')).join(''));
      // Letters the typeface lacks are drawn as boxes, so compare only the letters it certainly has.
      const strip = (t: string) => squash(t).replace(/[^\x21-\x7e]/g, '');
      const g = strip(got);
      const lost = pages[i].lines.find((l) => l.text && !g.includes(strip(l.text)));
      if (lost) throw new UserError('The PDF did not match the screenplay when it was read back, so it was not saved.', `Page ${i + 1}: "${lost.text}"`);
    }
  } finally {
    await doc.loadingTask.destroy();
  }
}
