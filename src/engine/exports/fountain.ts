import type { ScriptElement } from '../../shared/types';
import { displayText, type ScriptScene } from '../screenplay/script';
import { LABEL, FOUNTAIN_NOTE } from './brand';

export interface TitlePage { title: string; credit: string; source: string; writer: string; contact: string; draft: string }

const esc = (t: string) => t.replace(/([*_\\])/g, '\\$1');
const unesc = (t: string) => t.replace(/\\([*_\\])/g, '$1');
const NATURAL_HEADING = /^(INT|EXT|EST|INT\.?\/EXT|I\/E)[. ]/i;

export function toFountain(scenes: ScriptScene[], t: TitlePage, numbers: boolean): string {
  const head = [
    `Title: ${t.title}`, `Credit: ${t.credit}`, ...(t.writer ? [`Author: ${t.writer}`] : []), ...(t.source ? [`Source: ${t.source}`] : []),
    `Draft date: ${t.draft}`, ...(t.contact ? [`Contact:\n${t.contact.split('\n').map((l) => `\t${l}`).join('\n')}`] : []),
  ].join('\n');
  const out: string[] = [];
  scenes.forEach((s, si) => s.elements.forEach((e, i) => {
    const text = esc(displayText(e).replace(/\n{2,}/g, '\n'));
    switch (e.type) {
      case 'scene_heading':
        out.push(`\n\n${NATURAL_HEADING.test(text) ? '' : '.'}${text}${numbers && i === 0 ? ` #${si + 1}#` : ''}`);
        break;
      case 'character': out.push(`\n\n${/^[A-Z0-9 .'()\u2019-]*[A-Z][A-Z0-9 .'()\u2019-]*$/.test(text) && !NATURAL_HEADING.test(text) ? '' : '@'}${text}`); break;
      case 'parenthetical': case 'dialogue': out.push(`\n${text}`); break;
      case 'transition': out.push(`\n\n${/^[A-Z ]+ TO:$/.test(text) ? '' : '> '}${text}`); break;
      default: out.push(`\n\n${/^[!@.>#=~]|^\/\*|^\[\[/.test(text) || !/[a-z]/.test(text) || NATURAL_HEADING.test(text) ? '!' : ''}${text}`);
    }
  }));
  return `${head}\n${out.join('')}\n\n${FOUNTAIN_NOTE}\n`;
}

/** A small reader for the subset written above, used to prove an export says what the project says. */
export function readFountain(src: string): ScriptElement[] {
  const body = src.replace(/\r\n/g, '\n').replace(/^[\s\S]*?\n\n/, '').replace(new RegExp(`\\n\\n/\\* ${LABEL} \\*/\\n$`), '');
  const out: ScriptElement[] = [];
  for (const chunk of body.split(/\n{2,}/).map((c) => c.trim()).filter(Boolean)) {
    const lines = chunk.split('\n');
    const f = lines[0];
    if (f.startsWith('!')) out.push({ type: 'action', text: unesc(chunk.slice(1)) });
    else if (/^\.(?!\.)/.test(f) || NATURAL_HEADING.test(f)) out.push({ type: 'scene_heading', text: unesc(f.replace(/^\./, '').replace(/\s*#[^#]+#$/, '')) });
    else if (f.startsWith('>')) out.push({ type: 'transition', text: unesc(f.slice(1).trim()) });
    else if (lines.length === 1 && /^[A-Z ]+ TO:$/.test(f)) out.push({ type: 'transition', text: f });
    else if (lines.length > 1 && (f.startsWith('@') || (!/[a-z]/.test(f) && /[A-Z]/.test(f)))) {
      out.push({ type: 'character', text: unesc(f.replace(/^@/, '')) });
      for (const l of lines.slice(1)) out.push({ type: /^\(.*\)$/.test(l) ? 'parenthetical' : 'dialogue', text: unesc(l) });
    } else out.push({ type: 'action', text: unesc(chunk) });
  }
  return out;
}
