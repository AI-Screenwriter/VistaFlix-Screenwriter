import type { GuideLine, GuideSection } from './types';

export const sceneClock = (s: number) => (s < 60 ? `about ${Math.max(5, Math.round(s / 5) * 5)} seconds` : `about ${Math.floor(s / 60)} min${s % 60 >= 15 ? ` ${Math.round((s % 60) / 15) * 15} sec` : ''}`.replace(' 60 sec', ' 45 sec'));

/** Actions and spoken lines as they follow each other on screen. */
export function flow(s: GuideSection): ({ kind: 'action'; text: string; n: number } | { kind: 'line'; line: GuideLine })[] {
  const out: ReturnType<typeof flow> = [];
  let k = 0;
  for (let n = 0; n <= s.lines.length; n++) {
    if (n) out.push({ kind: 'line', line: s.lines[n - 1] });
    for (const a of s.actions.filter((x) => x.after === n)) out.push({ kind: 'action', text: a.text, n: ++k });
  }
  return out;
}
export const SOUND_LABEL = { effect: 'Sound effect', background: 'Background sound', music: 'Music' } as const;
/** Said wherever a part of a scene needs nothing special. */
export const NONE_NEEDED = 'None required';
