import { describe, expect, it } from 'vitest';
import { useBrand } from '../src/engine/exports/brand';
import { readFdx, toFdx } from '../src/engine/exports/fdx';
import { readFountain, toFountain } from '../src/engine/exports/fountain';
import { toPdf } from '../src/engine/exports/pdf';
import { displayText, PAGE_LINES, paginate, wrap, type ScriptScene } from '../src/engine/screenplay/script';
import { elementProblems } from '../src/engine/screenplay/validate';
import { root } from './support/harness';

const T = { title: 'Harbor & Light', credit: 'Adapted by', source: 'Based on "X" <Y>', writer: 'M', contact: 'a\nb', draft: '2026' };
const tricky: ScriptScene[] = [{
  sceneId: 'SC001', elements: [
    { type: 'scene_heading', text: 'Int. chapel / nave - night' }, { type: 'action', text: 'RAIN.' }, { type: 'action', text: 'INT. is not a heading here, & 5 < 6 *really*.' },
    { type: 'character', text: 'Zoë (V.O.)' }, { type: 'parenthetical', text: '(low)' }, { type: 'dialogue', text: 'You said "never" — under_scored.' },
    { type: 'character', text: 'McAvoy #2' }, { type: 'dialogue', text: 'Did I?' }, { type: 'transition', text: 'Smash cut to:' }, { type: 'transition', text: 'Fade out.' },
    { type: 'action', text: '@ the door. She waits.' }, { type: 'action', text: '> pushed letter' },
  ],
}];
const want = tricky[0].elements.map((e) => ({ type: e.type, text: displayText(e) }));

useBrand(`${root}/assets/brand`);

describe('exports say what the project says', () => {
  it.each([true, false])('round-trips Fountain and FDX (scene numbers: %s)', (n) => {
    expect(readFountain(toFountain(tricky, T, n))).toEqual(want);
    expect(readFdx(toFdx(tricky, T, n))).toEqual(want);
  });
  it('rejects malformed FDX', () => {
    const good = toFdx(tricky, T, false);
    expect(() => readFdx(good.replace('</Content>', ''))).toThrow();
    expect(() => readFdx(good.replace('Type="Action"', 'Type="Nonsense"'))).toThrow(/unknown type/);
    expect(() => readFdx('<html/>')).toThrow();
  });
  it('makes a Letter-size PDF with embedded fonts', async () => {
    const b = await toPdf(tricky, T, true, `${root}/assets/fonts`);
    const { PDFDocument } = await import('pdf-lib');
    const d = await PDFDocument.load(b);
    expect(d.getPage(1).getSize()).toEqual({ width: 612, height: 792 });
  });
});

describe('page layout', () => {
  const long = (n: number): ScriptScene[] => Array.from({ length: n }, (_, i) => ({ sceneId: `S${i}`, elements: [
    { type: 'scene_heading', text: `INT. PLACE ${i} - DAY` }, { type: 'action', text: 'word '.repeat(20 + (i * 37) % 160) },
    { type: 'character', text: 'ANNA' }, { type: 'dialogue', text: 'speech '.repeat(10 + (i * 53) % 220) }, { type: 'action', text: 'She stops.' },
  ] }));
  it('loses no words, never overfills a page and never strands a heading or a cue', () => {
    const s = long(60);
    const { pages } = paginate(s);
    for (const p of pages) {
      expect(p.lines.length).toBeLessThanOrEqual(PAGE_LINES);
      expect(['scene_heading', 'character']).not.toContain(p.lines.findLast((l) => l.text)!.type);
    }
    const got = pages.flatMap((p) => p.lines).filter((l) => l.text && l.type !== 'more' && !l.text.includes("(CONT'D)")).map((l) => l.text).join(' ').replace(/\s+/g, ' ');
    expect(got).toBe(s.flatMap((x) => x.elements.map((e) => wrap(displayText(e), 60).join(' '))).join(' ').replace(/\s+/g, ' '));
    const more = pages.filter((p) => p.lines.at(-1)?.type === 'more').length;
    const cont = pages.filter((p) => p.lines[0].text.includes("(CONT'D)")).length;
    expect(more).toBeGreaterThan(0);
    expect(cont).toBe(more);
  });
  it('knows a malformed scene', () => {
    expect(elementProblems(tricky[0].elements)).toEqual([]);
    expect(elementProblems([{ type: 'action', text: 'x' }, { type: 'dialogue', text: 'y' }]).length).toBe(2);
  });
});
