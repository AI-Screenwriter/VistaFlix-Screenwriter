import type { ScriptElement } from '../../shared/types';
import type { ScriptScene } from './script';

export const HEADING = /^(INT|EXT|INT\.?\/EXT|EXT\.?\/INT|I\/E)[.\s]\s*\S/i;

/** Rules that make a scene well formed. Used on model output, on hand edits and in the format review. */
export function elementProblems(els: ScriptElement[]): string[] {
  const bad: string[] = [];
  if (!els.length) return ['The scene is empty.'];
  if (els[0].type !== 'scene_heading') bad.push('The scene does not begin with a scene heading.');
  els.forEach((e, i) => {
    const prev = els[i - 1]?.type;
    const next = els[i + 1]?.type;
    const t = e.text.trim();
    const at = `"${t.slice(0, 40)}"`;
    if (!t) bad.push(`Element ${i + 1} is empty.`);
    if (e.type === 'scene_heading' && !HEADING.test(t)) bad.push(`The heading ${at} should start with INT. or EXT.`);
    if (e.type === 'character' && next !== 'dialogue' && next !== 'parenthetical') bad.push(`The character cue ${at} has no dialogue after it.`);
    if (e.type === 'dialogue' && !['character', 'parenthetical'].includes(prev ?? '')) bad.push(`The dialogue ${at} has no character cue.`);
    if (e.type === 'parenthetical' && !['character', 'dialogue'].includes(prev ?? '')) bad.push(`The parenthetical ${at} is not inside a speech.`);
    if (e.type === 'character' && t.length > 38) bad.push(`The character cue ${at} is too long.`);
  });
  return bad;
}

/** Strips the extensions from a cue: "MARA (V.O.)" -> "MARA". */
export const cueName = (t: string) => t.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim().toUpperCase();

export function scriptProblems(scenes: ScriptScene[]): { sceneId: string; problem: string; quote: string; severity: 'major' | 'minor' }[] {
  const out: { sceneId: string; problem: string; quote: string; severity: 'major' | 'minor' }[] = [];
  const action = scenes.flatMap((s) => s.elements.filter((e) => e.type === 'action').map((e) => e.text)).join('\n');
  const introduced = new Set<string>();
  for (const s of scenes) {
    for (const p of elementProblems(s.elements)) out.push({ sceneId: s.sceneId, problem: p, quote: '', severity: 'major' });
    for (const e of s.elements) {
      if (e.type === 'action' && e.text.length > 420) out.push({ sceneId: s.sceneId, problem: 'An action paragraph runs longer than about seven lines, which is hard to read on the page.', quote: e.text.slice(0, 60), severity: 'minor' });
      if (e.type !== 'character') continue;
      const n = cueName(e.text);
      if (introduced.has(n)) continue;
      introduced.add(n);
      // People heard but never seen need no introduction.
      const unseen = /\((V\.?O\.?|O\.?S\.?|O\.?C\.?|FILTERED)/i.test(e.text);
      if (!unseen && !action.includes(n)) out.push({ sceneId: s.sceneId, problem: `${n} speaks but is never introduced in capitals in an action line.`, quote: e.text, severity: 'minor' });
    }
  }
  return out;
}
