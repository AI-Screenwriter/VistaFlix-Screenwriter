import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { AgentKey, Book, SourceFormat } from '../../shared/types';
import { readJson, writeAtomic, writeJson } from '../files';
import { emptyRecords, type Project } from '../project';
import { now, sha, UserError } from '../util';
import { checkCoverage, type CoverageHints } from './coverage';
import { parseDocx } from './docx';
import { parseEpub } from './epub';
import { createOcr, type OcrReader } from './ocr';
import { pdfBlocks, readPdfPages, renderPages, type PdfPage } from './pdf';
import { buildChapters, type Block } from './structure';
import { parseTxt } from './txt';

export interface Progress {
  /** done and total count finished steps; total is null when unknown. */
  step(operation: string, item: string, done: number, total: number | null): void;
  check(): void;
  /** Characters received so far for the answer in progress. */
  pulse?(chars: number): void;
  /** The agent and the step the present request belongs to. */
  agent?(key: AgentKey | null, step?: string): void;
  sent?(): void;
  /** A finished answer was used again without asking. */
  reused?(label: string): void;
  log(text: string, level?: 'info' | 'warn' | 'error'): void;
}

export function formatOf(file: string): SourceFormat {
  const ext = path.extname(file).slice(1).toLowerCase();
  if (ext === 'epub' || ext === 'docx' || ext === 'txt' || ext === 'pdf') return ext;
  throw new UserError(
    ext === 'doc' ? 'Older .doc files are not supported.' : `Files of type .${ext || '(none)'} are not supported.`,
    'Import an EPUB, DOCX, TXT or PDF file.',
  );
}

const hintsFile = (p: Project) => path.join(p.dir, 'source/hints.json');
const pagesFile = (p: Project) => path.join(p.dir, 'source/pages.json');

export async function importBook(project: Project, file: string, progress: Progress): Promise<void> {
  if (project.records.units.some((u) => u.readAt)) {
    throw new UserError('This project already has a book that has been read.', 'Create a new project for a different book, so the two never mix.');
  }
  const format = formatOf(file);
  progress.step('Opening the file', path.basename(file), 0, null);
  const data = await fs.readFile(file);
  if (!data.length) throw new UserError('This file is empty.');
  await writeAtomic(path.join(project.dir, 'source', `original.${format}`), data);

  let blocks: Block[];
  let title = '';
  let author = '';
  const hints: CoverageHints = {};
  let pages: PdfPage[] = [];
  if (format === 'pdf') {
    const r = await readPdfPages(data, (n, t) => progress.step('Reading pages', `Page ${n} of ${t}`, n - 1, t), progress.check);
    pages = r.pages;
    ({ title, author } = r);
    if (r.failed.length) hints.problems = [{ kind: 'extraction', severity: 'blocking', message: `${r.failed.length === 1 ? `Page ${r.failed[0]}` : `${r.failed.length} pages`} could not be read.`, pages: r.failed }];
    await writeJson(pagesFile(project), pages);
    const b = pdfBlocks(pages);
    blocks = b.blocks;
    hints.printed = b.printed;
  } else {
    progress.step('Extracting text', path.basename(file), 0, null);
    const r = format === 'txt' ? parseTxt(data) : format === 'docx' ? await parseDocx(data) : await parseEpub(data);
    blocks = r.blocks;
    ({ title, author } = r);
    hints.notes = r.notes;
    if ('problems' in r) hints.problems = (r as Awaited<ReturnType<typeof parseEpub>>).problems;
  }
  progress.check();
  project.book = {
    title: title || path.basename(file, path.extname(file)), author, format, fileName: path.basename(file), sha256: sha(data), importedAt: now(),
    ...(pages.length ? { pageCount: pages.length } : {}),
    imagePages: pages.filter((p) => p.image).map((p) => p.page),
    ocrPages: [],
    chapters: buildChapters(blocks),
  };
  project.records = emptyRecords();
  await writeJson(hintsFile(project), hints);
  progress.step('Checking for gaps', 'Chapters, pages, repeats and cut-off passages', 0, null);
  project.issues = checkCoverage(project.book, hints, []);
  await project.save('book', 'issues', 'records');
}

/** Reads scanned pages. Every finished page is saved, so a stopped run carries on where it was. */
export async function ocrBook(project: Project, progress: Progress, makeReader: () => Promise<OcrReader> = createOcr): Promise<void> {
  const book = project.book;
  if (!book || book.format !== 'pdf') throw new UserError('Only PDF books have scanned pages.');
  if (project.records.units.some((u) => u.readAt)) throw new UserError('The book has already been read, so its text can no longer be rebuilt.', 'Create a new project and run text recognition before reading.');
  const pages = await readJson<PdfPage[]>(pagesFile(project));
  if (!pages) throw new UserError('The page data is missing.', 'Import the book again.');
  const todo = pages.filter((p) => p.image && !p.ocr).map((p) => p.page);
  const total = pages.filter((p) => p.image).length;
  let done = total - todo.length;
  if (todo.length) {
    progress.step('Starting text recognition', `${todo.length} scanned pages`, done, total);
    const reader = await makeReader();
    try {
      const data = await fs.readFile(path.join(project.dir, 'source/original.pdf'));
      await renderPages(data, todo, async (n, png) => {
        progress.step('Recognizing text', `Page ${n}`, done, total);
        const page = pages.find((p) => p.page === n)!;
        page.ocr = await reader.read(png);
        done++;
        await writeJson(pagesFile(project), pages);
        if (page.ocr.confidence < 55) progress.log(`Page ${n} was hard to read (${page.ocr.confidence}% confidence).`, 'warn');
      }, progress.check);
    } finally {
      await reader.close();
      progress.step('Recognizing text', 'Finished', done, total);
    }
  }
  const hints = (await readJson<CoverageHints>(hintsFile(project))) ?? {};
  const b = pdfBlocks(pages);
  hints.printed = b.printed;
  book.chapters = buildChapters(b.blocks);
  book.ocrPages = pages.filter((p) => p.ocr).map((p) => p.page);
  await writeJson(hintsFile(project), hints);
  project.issues = checkCoverage(book, hints, project.issues);
  await project.save('book', 'issues');
}

export async function recheck(project: Project): Promise<void> {
  if (!project.book) return;
  const hints = (await readJson<CoverageHints>(hintsFile(project))) ?? {};
  project.issues = checkCoverage(project.book as Book, hints, project.issues);
  await project.save('book', 'issues');
}
