import { isSceneBreak, type Block } from './structure';

export function decodeText(buf: Uint8Array): { text: string; encoding: string } {
  if (buf[0] === 0xff && buf[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(buf), encoding: 'UTF-16' };
  if (buf[0] === 0xfe && buf[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(buf), encoding: 'UTF-16' };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), encoding: 'UTF-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(buf), encoding: 'Windows-1252' };
  }
}

const PG_START = /^\*{3}\s*START OF (?:THE|THIS) PROJECT GUTENBERG.*$/im;
const PG_END = /^(?:\*{3}\s*END OF (?:THE|THIS) PROJECT GUTENBERG.*|End of (?:the )?Project Gutenberg.*)$/im;

function toBlocks(text: string, exclude?: string): Block[] {
  const lines = text.split('\n').map((l) => l.replace(/\s+$/, ''));
  const filled = lines.filter((l) => l.trim());
  const blanks = lines.length - filled.length;
  // Files with almost no blank lines hold one paragraph per line.
  const perLine = filled.length > 3 && blanks < filled.length / 12;
  const groups: string[][] = [];
  if (perLine) for (const l of filled) groups.push([l]);
  else {
    let g: string[] = [];
    for (const l of [...lines, '']) {
      if (l.trim()) g.push(l);
      else if (g.length) {
        groups.push(g);
        g = [];
      }
    }
  }
  return groups.map((g): Block => {
    const joined = g.map((l) => l.trim()).join(' ').replace(/\s+/g, ' ');
    if (isSceneBreak(joined)) return { text: joined, break: true };
    return { text: joined, ...(exclude ? { exclude } : {}) };
  });
}

export function parseTxt(buf: Uint8Array): { blocks: Block[]; title: string; author: string; notes: string[] } {
  const { text: raw, encoding } = decodeText(buf);
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\f/g, '\n\n');
  const title = text.slice(0, 4000).match(/^Title:\s*(.+)$/m)?.[1]?.trim() ?? '';
  const author = text.slice(0, 4000).match(/^Author:\s*(.+)$/m)?.[1]?.trim()
    ?? text.split('\n').filter((l) => l.trim()).slice(0, 8).join('\n').match(/^[ \t]*by[ \t]+((?:\p{Lu}[\p{L}.'-]*[ \t]*){2,5})$/mu)?.[1]?.trim() ?? '';
  const s = text.match(PG_START);
  const e = text.match(PG_END);
  const from = s ? s.index! + s[0].length : 0;
  const to = e && e.index! > from ? e.index! : text.length;
  const blocks = [
    ...(from ? toBlocks(text.slice(0, from), 'Distributor text') : []),
    ...toBlocks(text.slice(from, to)),
    ...(to < text.length ? toBlocks(text.slice(to), 'Distributor text') : []),
  ];
  return { blocks, title, author, notes: encoding === 'UTF-8' ? [] : [`Read as ${encoding}.`] };
}
