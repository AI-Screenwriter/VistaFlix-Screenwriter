import JSZip from 'jszip';
import { DOMParser, type Element as XEl } from '@xmldom/xmldom';
import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import path from 'node:path';
import type { SourceIssue } from '../../shared/types';
import { UserError } from '../util';
import { apparatusReason, isSceneBreak, type Block } from './structure';

type Node = DefaultTreeAdapterTypes.Node;
type El = DefaultTreeAdapterTypes.Element;

const xml = (s: string) => new DOMParser({ onError: (l, m) => { if (l === 'fatalError') throw new Error(m); } }).parseFromString(s, 'text/xml');
const byLocal = (d: { getElementsByTagName(t: string): ArrayLike<XEl> }, n: string) => Array.from(d.getElementsByTagName('*')).filter((e) => e.localName === n || e.nodeName === n);
const attr = (e: El, n: string) => e.attrs.find((a) => a.name === n)?.value ?? '';
const kids = (n: Node): Node[] => ('childNodes' in n ? n.childNodes : []);

const BLOCK = new Set(['p', 'div', 'section', 'article', 'blockquote', 'li', 'ul', 'ol', 'dl', 'dt', 'dd', 'table', 'tr', 'td', 'th', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'footer', 'figure', 'figcaption', 'main', 'body', 'pre', 'hr', 'aside', 'nav', 'center', 'hgroup', 'address']);

function text(n: Node): string {
  if (n.nodeName === '#text') return (n as DefaultTreeAdapterTypes.TextNode).value;
  if (n.nodeName === 'br') return ' ';
  if (['script', 'style', 'head', 'rt', 'rp'].includes(n.nodeName)) return '';
  // Superscript note markers are apparatus, not words of the book.
  if (n.nodeName === 'a' && /noteref/.test(attr(n as El, 'epub:type') + attr(n as El, 'role'))) return '';
  return kids(n).map(text).join('');
}

export interface EpubProblem { kind: SourceIssue['kind']; severity: SourceIssue['severity']; message: string }

export async function parseEpub(buf: Uint8Array): Promise<{ blocks: Block[]; title: string; author: string; notes: string[]; problems: EpubProblem[] }> {
  const zip = await JSZip.loadAsync(buf).catch(() => {
    throw new UserError('This EPUB could not be opened. The file may be damaged or incomplete.', 'Download it again, or export it again from the program that made it.');
  });
  if (zip.file('META-INF/encryption.xml')) {
    const enc = await zip.file('META-INF/encryption.xml')!.async('string');
    if (/xmlenc#(aes|kw)/i.test(enc) || zip.file('META-INF/rights.xml')) {
      throw new UserError('This EPUB is locked with copy protection, so its text cannot be read.', 'Use an unlocked copy that you have the right to adapt.');
    }
  }
  const container = await zip.file('META-INF/container.xml')?.async('string');
  const opfPath = container?.match(/full-path\s*=\s*["']([^"']+)["']/)?.[1];
  const opfText = opfPath && (await zip.file(opfPath)?.async('string'));
  if (!opfPath || !opfText) throw new UserError('This EPUB has no readable contents file.', 'Open it in an e-book editor such as Calibre and export it again.');
  const opf = xml(opfText);
  const base = path.posix.dirname(opfPath);
  const at = (from: string, href: string) => path.posix.normalize(path.posix.join(from, decodeURIComponent(href.split('#')[0])));

  const manifest = new Map<string, { href: string; type: string; props: string }>();
  for (const e of byLocal(opf, 'item')) {
    manifest.set(e.getAttribute('id') ?? '', { href: at(base, e.getAttribute('href') ?? ''), type: e.getAttribute('media-type') ?? '', props: e.getAttribute('properties') ?? '' });
  }
  const problems: EpubProblem[] = [];
  const spine = byLocal(opf, 'itemref').map((e) => ({ id: e.getAttribute('idref') ?? '', linear: e.getAttribute('linear') !== 'no' }));

  // Contents: path -> title, and path#fragment -> title.
  const toc = new Map<string, string>();
  const nav = [...manifest.values()].find((m) => /\bnav\b/.test(m.props));
  const ncx = [...manifest.values()].find((m) => m.type === 'application/x-dtbncx+xml');
  const put = (from: string, href: string, label: string) => {
    const frag = href.split('#')[1];
    const key = at(path.posix.dirname(from), href) + (frag ? `#${frag}` : '');
    if (label && !toc.has(key)) toc.set(key, label.replace(/\s+/g, ' ').trim());
  };
  const navText = nav && (await zip.file(nav.href)?.async('string'));
  if (nav && navText) {
    const walk = (n: Node, inToc: boolean) => {
      const here = inToc || (n.nodeName === 'nav' && /toc/.test(attr(n as El, 'epub:type') || 'toc'));
      if (here && n.nodeName === 'a') put(nav.href, attr(n as El, 'href'), text(n));
      kids(n).forEach((k) => walk(k, here));
    };
    walk(parse(navText), false);
  }
  const ncxText = !toc.size && ncx && (await zip.file(ncx.href)?.async('string'));
  if (ncx && ncxText) {
    for (const p of byLocal(xml(ncxText), 'navPoint')) {
      put(ncx.href, byLocal(p, 'content')[0]?.getAttribute('src') ?? '', byLocal(p, 'text')[0]?.textContent ?? '');
    }
  }

  const blocks: Block[] = [];
  const spinePaths = new Set<string>();
  for (const { id, linear } of spine) {
    const m = manifest.get(id);
    const src = m && (await zip.file(m.href)?.async('string'));
    if (!m || src === undefined || src === null) {
      problems.push({ kind: 'missing-chapter', severity: 'blocking', message: `The book lists a section (${m?.href ?? id}) that is not in the file.` });
      continue;
    }
    spinePaths.add(m.href);
    if (m === nav) continue;
    // Self-closing tags are legal XHTML but would swallow the page in an HTML parser.
    const html = src.replace(/<(title|script|style|a|p|div|span|i|b|em|strong|td|section)(\s[^<>]*?)?\/>/gi, '<$1$2></$1>');
    const before = blocks.length;
    let pending: string | undefined = toc.get(m.href);
    let first = true;
    let exclude: string | undefined;
    const emit = (raw: string, heading: boolean, type: string) => {
      const t = raw.replace(/\s+/g, ' ').trim();
      if (!t) return;
      if (isSceneBreak(t)) {
        blocks.push({ text: t, break: true });
        return;
      }
      if (first) {
        const reason = apparatusReason(pending ?? '') ?? apparatusReason(heading ? t : '') ?? (/titlepage|copyright|imprint|colophon|toc|dedication/.test(type) ? 'Front or back matter' : null) ?? (linear ? null : 'Marked by the publisher as outside the main text');
        exclude = reason ?? undefined;
      }
      const b: Block = { text: t };
      if (exclude) b.exclude = exclude;
      else if (pending !== undefined || (first && heading)) b.chapterTitle = pending ?? t;
      if (heading) b.heading = true;
      // Headings inside a section that the contents list does not name stay in their chapter.
      if (heading && !first && pending === undefined && !exclude && toc.size) delete b.heading;
      blocks.push(b);
      pending = undefined;
      first = false;
    };
    const walk = (n: Node, type: string) => {
      const el = 'attrs' in n ? (n as El) : null;
      const ty = el ? `${type} ${attr(el, 'epub:type')}` : type;
      const idKey = el && attr(el, 'id') ? toc.get(`${m.href}#${attr(el, 'id')}`) : undefined;
      if (idKey) pending = idKey;
      if (n.nodeName === 'hr') {
        blocks.push({ text: '* * *', break: true });
        return;
      }
      if (['head', 'script', 'style'].includes(n.nodeName)) return;
      const children = kids(n);
      if (children.some((c) => BLOCK.has(c.nodeName) || kids(c).some((g) => BLOCK.has(g.nodeName)))) {
        let run = '';
        for (const c of children) {
          if (BLOCK.has(c.nodeName) || kids(c).some((g) => BLOCK.has(g.nodeName))) {
            emit(run, false, ty);
            run = '';
            walk(c, ty);
          } else run += text(c);
        }
        emit(run, false, ty);
        return;
      }
      for (const c of children) {
        const k = 'attrs' in c && attr(c as El, 'id') ? toc.get(`${m.href}#${attr(c as El, 'id')}`) : undefined;
        if (k) pending = k;
      }
      emit(text(n), /^h[1-6]$/.test(n.nodeName), ty);
    };
    walk(parse(html), '');
    if (blocks.length === before && /<(img|svg|image)\b/i.test(src) && toc.has(m.href) && !apparatusReason(toc.get(m.href)!)) {
      problems.push({ kind: 'extraction', severity: 'blocking', message: `"${toc.get(m.href)}" contains only an image, so its text could not be read.` });
    }
  }
  for (const [key, label] of toc) {
    if (!spinePaths.has(key.split('#')[0])) problems.push({ kind: 'missing-chapter', severity: 'blocking', message: `The contents list names "${label}", but that section is not in the file.` });
  }
  return {
    blocks, problems, notes: [],
    title: byLocal(opf, 'title')[0]?.textContent?.trim() ?? '',
    author: byLocal(opf, 'creator')[0]?.textContent?.trim() ?? '',
  };
}
