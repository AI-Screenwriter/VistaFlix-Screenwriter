import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { PDFDocument, PDFName } from 'pdf-lib';
import { afterEach, expect, it } from 'vitest';
import { LABEL, logo, LOGO_FILE, useBrand } from '../src/engine/exports/brand';
import { readFountain } from '../src/engine/exports/fountain';
import { readFdx } from '../src/engine/exports/fdx';
import { makeApp, root, run } from './support/harness';

afterEach(() => useBrand(`${root}/assets/brand`));
const APP = /studio screenwriter|vistaflix screenwriter/i;

it('puts the logo, label and watermark on every page of every export that has pages, and leaves the other formats readable', async () => {
  const { app } = await makeApp(null);
  const id = await app.openExample();
  await run(app, id, 'export', { script: ['pdf', 'docx', 'fountain', 'fdx'], guide: ['pdf', 'docx'], reports: ['bible', 'plan', 'decisions', 'design', 'wardrobe', 'costume', 'continuity', 'issues', 'agents', 'breakdown', 'companion'], sourceMap: true, sceneNumbers: true, writer: '', contact: '' });
  const out = (await app.lastExport(id))!;
  const names = await fs.readdir(out.folder);
  const of = (e: string) => names.filter((n) => n.endsWith(e));
  const read = (n: string) => fs.readFile(path.join(out.folder, n));
  expect([of('.pdf').length, of('.docx').length, of('.md').length]).toEqual([3, 13, 11]);
  for (const n of of('.pdf')) {
    const d = await PDFDocument.load(await read(n), { updateMetadata: false });
    expect(d.getCreator()).toBe(LABEL);
    for (const p of d.getPages()) expect(p.node.Resources()!.lookup(PDFName.of('XObject'))!.toString().match(/Image/g)!.length, n).toBeGreaterThanOrEqual(2);
  }
  for (const n of of('.docx')) {
    const z = await JSZip.loadAsync(await read(n));
    const parts = Object.keys(z.files).filter((f) => /\.xml$/.test(f));
    const text: Record<string, string> = Object.fromEntries(await Promise.all(parts.map(async (f) => [f, await z.file(f)!.async('string')])));
    expect(Object.values(text).some((t) => APP.test(t)), n).toBe(false);
    const heads = parts.filter((f) => /word\/header/.test(f));
    expect(heads.length).toBe(text['word/document.xml'].match(/<w:headerReference/g)!.length);
    for (const h of heads) expect(text[h], `${n} ${h}`).toMatch(/behindDoc="(1|true)"[\s\S]*VistaFlix Property watermark/);
    expect(parts.filter((f) => /word\/(header|footer)/.test(f)).some((f) => text[f].includes(LABEL) && text[f].includes('VistaFlix logo'))).toBe(true);
  }
  for (const n of of('.md')) expect((await read(n)).toString()).toMatch(/!\[VistaFlix logo\]\(<VistaFlix logo\.png>\)\n\nVistaFlix Property\n$/);
  const fountain = (await read(of('.fountain')[0])).toString();
  const fdx = (await read(of('.fdx')[0])).toString();
  expect(fountain).toMatch(/\n\n\/\* VistaFlix Property \*\/\n$/);
  expect(readFountain(fountain)).toEqual(readFdx(fdx));
  for (const n of [...of('.csv'), ...of('.fdx')]) expect((await read(n)).toString()).not.toMatch(/vistaflix/i);
  for (const n of [...of('.md'), ...of('.fountain')]) expect((await read(n)).toString()).not.toMatch(APP);
  expect(names.find((n) => APP.test(n))).toBeUndefined();
  expect((await read(LOGO_FILE)).equals(logo())).toBe(true);
  expect(names.filter((n) => n.includes('About These Files'))).toHaveLength(1);
});

it('adds the logo and a manifest to a backup, and opens it again without them', async () => {
  const { app } = await makeApp(null);
  const p = app.project(await app.openExample());
  const file = await p.backup('manual');
  const z = await JSZip.loadAsync(await fs.readFile(file));
  expect(Object.keys(z.files).filter((f) => f.startsWith('VistaFlix/')).sort()).toEqual(expect.arrayContaining(['VistaFlix/logo.png', 'VistaFlix/manifest.txt']));
  const note = await z.file('VistaFlix/manifest.txt')!.async('string');
  expect(note.startsWith(LABEL)).toBe(true);
  expect(note).not.toMatch(APP);
  const back = app.project(await app.openProjectFile(file));
  expect((await fs.readdir(back.dir)).includes('VistaFlix')).toBe(false);
  expect(back.drafts).toEqual(p.drafts);
});

it('refuses a logo that is not the approved one', async () => {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'brand-'));
  await fs.writeFile(path.join(d, 'export-logo.png'), 'something else');
  useBrand(d);
  expect(() => logo()).toThrow(/missing or damaged/);
});
