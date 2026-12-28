import { DOMParser } from '@xmldom/xmldom';
import type { ElementType, ScriptElement } from '../../shared/types';
import { displayText, type ScriptScene } from '../screenplay/script';
import type { TitlePage } from './fountain';

const TYPE: Record<ElementType, string> = {
  scene_heading: 'Scene Heading', action: 'Action', character: 'Character', parenthetical: 'Parenthetical', dialogue: 'Dialogue', transition: 'Transition',
};
const BACK = Object.fromEntries(Object.entries(TYPE).map(([a, b]) => [b, a])) as Record<string, ElementType>;

const esc = (t: string) => t
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function toFdx(scenes: ScriptScene[], t: TitlePage, numbers: boolean): string {
  const para = (type: string, text: string, attrs = '') => `    <Paragraph${attrs} Type="${type}">\n      <Text>${esc(text)}</Text>\n    </Paragraph>`;
  const body = scenes.flatMap((s, si) => s.elements.map((e, i) =>
    para(TYPE[e.type], displayText(e), e.type === 'scene_heading' && i === 0 && numbers ? ` Number="${si + 1}"` : ''))).join('\n');
  const title = (text: string, align = 'Center') => `      <Paragraph Alignment="${align}" FirstIndent="0.00" Leading="Regular" LeftIndent="1.00" RightIndent="7.50" SpaceBefore="0" Spacing="1" StartsNewPage="No">\n        <Text Font="Courier Final Draft" Size="12">${esc(text)}</Text>\n      </Paragraph>`;
  const blank = (n: number) => Array.from({ length: n }, () => title(''));
  const page = [...blank(18), title(t.title.toUpperCase()), ...blank(2), title(t.credit), ...(t.writer ? [title(t.writer)] : []), ...blank(1), ...(t.source ? [title(t.source)] : []), ...blank(14), ...t.contact.split('\n').filter(Boolean).map((l) => title(l, 'Left')), title(t.draft, 'Left')].join('\n');
  return `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>\n<FinalDraft DocumentType="Script" Template="No" Version="5">\n  <Content>\n${body}\n  </Content>\n  <TitlePage>\n    <Content>\n${page}\n    </Content>\n  </TitlePage>\n</FinalDraft>\n`;
}

/** Reads an FDX file back. Throws if the XML or its structure is not what Final Draft's format defines. */
export function readFdx(src: string): ScriptElement[] {
  const doc = new DOMParser({ onError: (_l, m) => { throw new Error(m); } }).parseFromString(src, 'text/xml');
  const root = doc.documentElement;
  if (root?.nodeName !== 'FinalDraft') throw new Error('The root element is not FinalDraft.');
  if (root.getAttribute('DocumentType') !== 'Script') throw new Error('The document type is not Script.');
  const content = Array.from(root.childNodes).find((n) => n.nodeName === 'Content');
  if (!content) throw new Error('There is no Content element.');
  return Array.from(content.childNodes).filter((n) => n.nodeType === 1).map((n, i) => {
    const e = n as unknown as { nodeName: string; getAttribute(a: string): string | null; childNodes: ArrayLike<{ nodeName: string; textContent: string | null }> };
    const type = BACK[e.getAttribute('Type') ?? ''];
    if (e.nodeName !== 'Paragraph' || !type) throw new Error(`Paragraph ${i + 1} has an unknown type.`);
    return { type, text: Array.from(e.childNodes).filter((c) => c.nodeName === 'Text').map((c) => c.textContent ?? '').join('') };
  });
}
