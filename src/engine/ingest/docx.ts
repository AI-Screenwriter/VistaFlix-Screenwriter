import JSZip from 'jszip';
import { DOMParser, type Element as XEl } from '@xmldom/xmldom';
import { UserError } from '../util';
import { isSceneBreak, type Block } from './structure';

const xml = (s: string) => new DOMParser({ onError: (l, m) => { if (l === 'fatalError') throw new Error(m); } }).parseFromString(s, 'text/xml');
const els = (n: { getElementsByTagName(t: string): ArrayLike<XEl> } | null | undefined, t: string) => (n ? Array.from(n.getElementsByTagName(t)) : []);

export async function parseDocx(buf: Uint8Array): Promise<{ blocks: Block[]; title: string; author: string; notes: string[] }> {
  const zip = await JSZip.loadAsync(buf).catch(() => {
    throw new UserError('This DOCX file could not be opened. It may be damaged, or it may be an older .doc file.', 'Open it in Word and save it again as .docx.');
  });
  const doc = await zip.file('word/document.xml')?.async('string');
  if (!doc) throw new UserError('This file has no Word document inside it.', 'Open it in Word and save it again as .docx.');
  const notes: string[] = [];

  const headingStyles = new Set<string>();
  const styles = await zip.file('word/styles.xml')?.async('string');
  if (styles) {
    for (const s of els(xml(styles), 'w:style')) {
      const name = els(s, 'w:name')[0]?.getAttribute('w:val') ?? '';
      const lvl = els(s, 'w:outlineLvl')[0]?.getAttribute('w:val');
      if (/^(heading [1-3]|chapter)/i.test(name) || (lvl && Number(lvl) <= 2)) headingStyles.add(s.getAttribute('w:styleId') ?? '');
    }
  }
  const core = await zip.file('docProps/core.xml')?.async('string');
  const cx = core ? xml(core) : null;
  if (zip.file('word/footnotes.xml')) {
    const n = els(xml(await zip.file('word/footnotes.xml')!.async('string')), 'w:t').length;
    if (n) notes.push('This document has footnotes. Their text is not part of the reading; paste any that matter to the story into the paragraph they belong to.');
  }

  const blocks: Block[] = [];
  for (const p of els(xml(doc), 'w:p')) {
    let text = '';
    const walk = (n: XEl) => {
      for (let c = n.firstChild; c; c = c.nextSibling) {
        const e = c as XEl;
        if (e.nodeName === 'w:t') text += e.textContent ?? '';
        else if (e.nodeName === 'w:tab') text += ' ';
        else if (e.nodeName === 'w:br' || e.nodeName === 'w:cr') text += ' ';
        else if (e.nodeName === 'w:noBreakHyphen') text += '-';
        // A nested paragraph (text box) is visited on its own; deleted text is not part of the book.
        else if (!['w:p', 'w:del', 'w:pPr', 'w:rPr', 'mc:Fallback'].includes(e.nodeName) && e.firstChild) walk(e);
      }
    };
    walk(p);
    let anc = p.parentNode;
    let skip = false;
    while (anc) {
      if (anc.nodeName === 'mc:Fallback') skip = true;
      anc = anc.parentNode;
    }
    text = text.replace(/\s+/g, ' ').trim();
    if (skip || !text) continue;
    if (isSceneBreak(text)) {
      blocks.push({ text, break: true });
      continue;
    }
    const style = els(p, 'w:pStyle')[0]?.getAttribute('w:val') ?? '';
    blocks.push({ text, ...(headingStyles.has(style) ? { heading: true } : {}) });
  }
  return {
    blocks,
    title: els(cx, 'dc:title')[0]?.textContent?.trim() ?? '',
    author: els(cx, 'dc:creator')[0]?.textContent?.trim() ?? '',
    notes,
  };
}
