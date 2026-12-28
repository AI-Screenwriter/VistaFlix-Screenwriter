import type { ScriptElement, ScriptStats, SceneDraft } from '../../shared/types';
import type { Project } from '../project';
import { sha, stable, words } from '../util';

/** The screenplay as it now stands: current versions, in film order. */
export interface ScriptScene { sceneId: string; elements: ScriptElement[] }

export const currentVersion = (d: SceneDraft) => d.versions.find((v) => v.v === d.current)!;

export function currentScript(p: Project): ScriptScene[] {
  const order = (p.approvedPlan ?? p.plan)?.scenes.map((s) => s.id) ?? [];
  return order.flatMap((id) => {
    const d = p.drafts.find((x) => x.sceneId === id);
    return d ? [{ sceneId: id, elements: currentVersion(d).elements }] : [];
  });
}

export const scriptHash = (s: ScriptScene[]) => sha(stable(s), 24);

// ---------- Page layout: US Letter, 12 pt Courier, 10 characters per inch, 6 lines per inch ----------

export const PAGE_LINES = 54;
/** Left offset from the page edge, in characters, and the width of the column. */
export const COLUMNS: Record<ScriptElement['type'], { left: number; width: number; before: number }> = {
  scene_heading: { left: 15, width: 60, before: 2 },
  action: { left: 15, width: 60, before: 1 },
  character: { left: 37, width: 33, before: 1 },
  parenthetical: { left: 31, width: 24, before: 0 },
  dialogue: { left: 25, width: 35, before: 0 },
  transition: { left: 15, width: 60, before: 1 },
};

export interface Line { text: string; type: ScriptElement['type'] | 'more' | 'blank'; left: number; sceneNo?: number }
export interface Page { lines: Line[] }

export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (let w of para.trim().split(/\s+/)) {
      while (w.length > width) {
        if (line) out.push(line);
        out.push(w.slice(0, width));
        w = w.slice(width);
        line = '';
      }
      if (!line) line = w;
      else if (line.length + 1 + w.length <= width) line += ` ${w}`;
      else {
        out.push(line);
        line = w;
      }
    }
    out.push(line);
  }
  return out;
}

export function displayText(e: ScriptElement): string {
  const t = e.text.trim();
  switch (e.type) {
    case 'scene_heading': case 'character': case 'transition': return t.toUpperCase();
    case 'parenthetical': return `(${t.replace(/^\(|\)$/g, '')})`;
    default: return t;
  }
}

const contd = (name: string) => (/\(CONT[\u2019']D\)/i.test(name) ? name : `${name} (CONT'D)`);

/** Breaks the script into pages, keeping headings with action and splitting speeches with (MORE). */
export function paginate(scenes: ScriptScene[]): { pages: Page[]; starts: { sceneId: string; page: number; line: number }[]; end: { page: number; line: number } } {
  const pages: Page[] = [{ lines: [] }];
  const starts: { sceneId: string; page: number; line: number }[] = [];
  const cur = () => pages.at(-1)!.lines;
  const room = () => PAGE_LINES - cur().length;
  const newPage = () => pages.push({ lines: [] });
  const gap = (n: number) => {
    if (cur().length) for (let i = 0; i < n && room() > 0; i++) cur().push({ text: '', type: 'blank', left: 0 });
  };
  const put = (e: ScriptElement['type'], lines: string[], sceneNo?: number) => {
    for (const [i, t] of lines.entries()) {
      cur().push({ text: t, type: e, left: e === 'transition' ? 75 - t.length : COLUMNS[e].left, ...(sceneNo && !i ? { sceneNo } : {}) });
    }
  };
  scenes.forEach((s, si) => {
    const els = s.elements;
    for (let i = 0; i < els.length; i++) {
      const e = els[i];
      const c = COLUMNS[e.type];
      const lines = wrap(displayText(e), c.width);
      if (e.type === 'scene_heading') {
        const next = els[i + 1];
        const need = c.before + lines.length + 1 + Math.min(2, next ? wrap(displayText(next), COLUMNS[next.type].width).length : 0);
        if (cur().length && room() < need) newPage();
        gap(c.before);
        if (i === 0) starts.push({ sceneId: s.sceneId, page: pages.length, line: cur().length });
        put(e.type, lines, i === 0 ? si + 1 : undefined);
        continue;
      }
      if (i === 0) starts.push({ sceneId: s.sceneId, page: pages.length, line: cur().length });
      if (e.type === 'character') {
        // A speech is the cue plus everything up to the next non-speech element.
        const speech: { type: ScriptElement['type']; text: string }[] = [];
        let j = i + 1;
        for (; j < els.length && (els[j].type === 'dialogue' || els[j].type === 'parenthetical'); j++) {
          for (const t of wrap(displayText(els[j]), COLUMNS[els[j].type].width)) speech.push({ type: els[j].type, text: t });
        }
        i = j - 1;
        const total = lines.length + speech.length;
        if (room() < c.before + Math.min(total, lines.length + 2)) newPage();
        gap(c.before);
        put('character', lines);
        let k = 0;
        while (k < speech.length) {
          const left = speech.length - k;
          if (left <= room()) {
            for (; k < speech.length; k++) put(speech[k].type, [speech[k].text]);
            break;
          }
          const fit = Math.max(1, room() - 1);
          for (let n = 0; n < fit && k < speech.length - 1; n++, k++) put(speech[k].type, [speech[k].text]);
          if (room() > 0) cur().push({ text: '(MORE)', type: 'more', left: COLUMNS.character.left });
          newPage();
          put('character', [contd(lines[0])]);
        }
        continue;
      }
      if (e.type === 'action' && lines.length > 3 && room() < c.before + lines.length && room() >= c.before + 2) {
        gap(c.before);
        let k = 0;
        while (k < lines.length) {
          let n = Math.min(room(), lines.length - k);
          if (lines.length - k - n === 1 && n > 2) n--;
          put('action', lines.slice(k, k + n));
          k += n;
          if (k < lines.length) newPage();
        }
        continue;
      }
      if (room() < c.before + Math.min(lines.length, PAGE_LINES - c.before)) newPage();
      gap(c.before);
      for (const t of lines) {
        if (!room()) newPage();
        put(e.type, [t]);
      }
    }
  });
  return { pages, starts, end: { page: pages.length, line: pages.at(-1)!.lines.length } };
}

export function scriptStats(scenes: ScriptScene[]): ScriptStats {
  const { starts, end } = paginate(scenes);
  const pos = (p: { page: number; line: number }) => (p.page - 1) * PAGE_LINES + p.line;
  const pages = pos(end) / PAGE_LINES;
  const all = scenes.flatMap((s) => s.elements);
  const spoken = all.filter((e) => e.type === 'dialogue').reduce((n, e) => n + words(e.text), 0);
  const total = all.reduce((n, e) => n + words(e.text), 0);
  return {
    pages: Math.round(pages * 10) / 10,
    // A page is about a minute only on average, so the estimate is a range.
    minutesLow: Math.max(1, Math.round(pages * 0.85)), minutesHigh: Math.max(1, Math.round(pages * 1.15)),
    scenes: scenes.length, words: total, dialogueShare: total ? spoken / total : 0,
    scenePages: starts.map((s, i) => ({
      sceneId: s.sceneId, startPage: s.page, eighths: Math.max(1, Math.round(((pos(starts[i + 1] ?? end) - pos(s)) / PAGE_LINES) * 8)),
    })),
  };
}

/** Plain text of a scene as the model and the diff view see it. */
export const sceneText = (elements: ScriptElement[]) => elements.map((e) => `${{ scene_heading: '#', action: '', character: '@', parenthetical: '(', dialogue: '"', transition: '>' }[e.type]}${e.text}`).join('\n');
