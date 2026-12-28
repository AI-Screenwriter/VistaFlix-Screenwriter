import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { openBlocking } from '../src/engine/ingest/coverage';
import { CHAPTERS, docx, epub, pdf, scanned, txt } from './support/books';
import { makeApp, run, tmp } from './support/harness';

async function load(name: string, data: string | Uint8Array) {
  const { app } = await makeApp(null);
  const id = await app.createProject(name);
  const f = path.join(tmp(), name);
  writeFileSync(f, data);
  await run(app, id, 'ingest', { file: f });
  return { app, id, p: app.project(id) };
}
const flat = CHAPTERS.flatMap((c) => c.paras);
const body = (p: Awaited<ReturnType<typeof load>>['p']) => p.storyParagraphs().filter((x) => x.p.kind !== 'heading').map((x) => x.p.text);

describe('complete ingestion', () => {
  it.each([['book.txt', async () => txt()], ['book.docx', docx], ['book.epub', () => epub()], ['book.pdf', () => pdf()]] as const)('reads every paragraph of %s in order', async (name, make) => {
    const { p } = await load(name, await make());
    expect(body(p)).toEqual(flat);
    expect(p.book!.chapters.filter((c) => !c.excluded).map((c) => c.title)).toEqual(CHAPTERS.map((c) => c.title));
    expect(openBlocking(p.issues)).toEqual([]);
  });

  it('gives paragraphs permanent ids that survive a correction', async () => {
    const { app, id, p } = await load('a.txt', txt());
    const before = p.storyParagraphs().map((x) => x.p.id);
    await app.editParagraph(id, before[3], 'A corrected line of text.');
    expect(p.storyParagraphs().map((x) => x.p.id)).toEqual(before);
    expect(p.paragraph(before[3])!.p.original).toBe(flat[2]);
  });

  it('keeps publisher material out of the story but on file', async () => {
    const { p } = await load('b.epub', await epub());
    const x = p.book!.chapters.find((c) => c.excluded)!;
    expect(x.excludeReason).toBe('Copyright page');
    expect(x.paragraphs.length).toBeGreaterThan(0);
  });
});

describe('gaps in the source', () => {
  const kinds = (p: { issues: { kind: string; severity: string }[] }) => p.issues.map((i) => `${i.severity}:${i.kind}`);

  it('finds a missing chapter by its number', async () => {
    const { p } = await load('m.txt', txt(CHAPTERS.filter((_, i) => i !== 1)));
    expect(p.issues[0].message).toContain('Chapter 2 may be missing');
    expect(kinds(p)).toContain('blocking:missing-chapter');
  });
  it('finds an EPUB section that is listed but absent', async () => {
    expect(kinds((await load('e.epub', await epub({ drop: 3 }))).p)).toContain('blocking:missing-chapter');
    expect((await load('f.epub', await epub({ tocOnly: 'The Lost Chapter' }))).p.issues.some((i) => i.message.includes('The Lost Chapter'))).toBe(true);
  });
  it('finds a missing page from printed page numbers', async () => {
    const { p } = await load('p.pdf', await pdf({ skipPrinted: 4 }));
    expect(p.issues.find((i) => i.kind === 'missing-page')?.message).toContain('jump from 3 to 5');
  });
  it('finds repeated passages, cut-off endings and damaged characters', async () => {
    const dup = [...CHAPTERS.slice(0, 3), { title: 'Chapter 4', paras: [...CHAPTERS[0].paras.slice(0, 4), 'Then the \uFFFD\uFFFD lamp went out and she turned to say that she had'] }];
    const { p } = await load('d.txt', txt(dup));
    expect(kinds(p)).toEqual(expect.arrayContaining(['blocking:duplicate', 'blocking:truncated', 'warning:extraction']));
  });
  it('will not read a book while a blocking problem is open', async () => {
    const { app, id, p } = await load('m.txt', txt(CHAPTERS.filter((_, i) => i !== 1)));
    app.settings.provider = { ...app.settings.provider, baseUrl: 'http://127.0.0.1:9' };
    await expect(run(app, id, 'read')).rejects.toThrow(/settled before the book can be read/);
    await expect(app.resolveIssue(id, p.issues[0].id, ' ')).rejects.toThrow(/Say why/);
    await app.resolveIssue(id, p.issues[0].id, 'The author skipped a number on purpose.');
    expect(app.snapshot(id).status.stages[0].state).toBe('done');
  });
  it('refuses files it cannot read, with a reason', async () => {
    await expect(load('x.epub', 'not a zip')).rejects.toThrow(/could not be opened/);
    await expect(load('x.pdf', 'not a pdf')).rejects.toThrow(/could not be opened/);
    await expect(load('x.mobi', 'zzz')).rejects.toThrow(/not supported/);
  });
});

describe('scanned pages', () => {
  it('detects them, recognizes the text on this computer and marks doubtful words', async () => {
    const lines = ['The keeper of the light told her that', 'no boat had crossed since the autumn', 'storm, and that none would cross again.'];
    const { app, id, p } = await load('s.pdf', await scanned(lines));
    expect(p.book!.imagePages).toEqual([2]);
    expect(p.issues.some((i) => i.kind === 'scanned' && i.severity === 'blocking')).toBe(true);
    await run(app, id, 'ocr');
    const text = body(p).join(' ');
    expect(text).toContain('keeper of the light');
    expect(text).toContain('none would cross again');
    expect(text.indexOf('It did not come')).toBeLessThan(text.indexOf('keeper'));
    expect(text.indexOf('keeper')).toBeLessThan(text.indexOf('She went home'));
    expect(p.storyParagraphs().some((x) => x.p.ocr)).toBe(true);
    expect(p.issues.some((i) => i.kind === 'scanned')).toBe(false);
  });
});
