import { diffArrays, diffWordsWithSpace } from 'diff';
import type { ScriptElement, SceneDraft } from '../shared/types';

export const now = (d: SceneDraft) => d.versions.find((v) => v.v === d.current)!;

export function ScriptPage({ elements, no, mark }: { elements: ScriptElement[]; no?: number; mark?: string }) {
  const q = mark && mark.replace(/\s+/g, ' ').trim().toLowerCase();
  return (
    <div className="script">
      {elements.map((e, i) => (
        <p key={i} className={`${e.type}${q && (e.text.toLowerCase().includes(q) || (q.length > 12 && q.includes(e.text.toLowerCase()))) ? ' hit' : ''}`}>
          {e.type === 'scene_heading' && no !== undefined && <span className="no">{no}</span>}
          {e.text}
        </p>
      ))}
    </div>
  );
}

/** Shows what a new version changes, word by word where a line was reworded. */
export function ScriptDiff({ before, after }: { before: ScriptElement[]; after: ScriptElement[] }) {
  const parts = diffArrays(before, after, { comparator: (a, b) => a.type === b.type && a.text === b.text });
  const rows: { type: string; how?: 'ins' | 'del'; words?: [string, 'ins' | 'del' | null][]; text: string }[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p.added && !p.removed) { rows.push(...p.value.map((e) => ({ type: e.type, text: e.text }))); continue; }
    const next = parts[i + 1];
    if (next && p.removed && next.added) {
      const a = [...p.value];
      for (const e of next.value) {
        const at = a.findIndex((o) => o.type === e.type);
        const words = at >= 0 ? diffWordsWithSpace(a[at].text, e.text) : [];
        const same = words.filter((w) => !w.added && !w.removed).reduce((n, w) => n + w.value.length, 0);
        if (at >= 0 && same > e.text.length * 0.35) {
          for (const gone of a.splice(0, at + 1).slice(0, -1)) rows.push({ type: gone.type, text: gone.text, how: 'del' });
          rows.push({ type: e.type, text: e.text, words: words.map((w) => [w.value, w.added ? 'ins' : w.removed ? 'del' : null]) });
        } else rows.push({ type: e.type, text: e.text, how: 'ins' });
      }
      rows.push(...a.map((e) => ({ type: e.type, text: e.text, how: 'del' as const })));
      i++;
    } else rows.push(...p.value.map((e) => ({ type: e.type, text: e.text, how: p.added ? 'ins' as const : 'del' as const })));
  }
  return (
    <div className="script diff">
      {rows.map((r, i) => (
        <p key={i} className={r.type}>
          {r.words ? r.words.map(([t, how], j) => (how === 'ins' ? <ins key={j}>{t}</ins> : how === 'del' ? <del key={j}>{t}</del> : <span key={j}>{t}</span>))
            : r.how === 'ins' ? <ins>{r.text}</ins> : r.how === 'del' ? <del>{r.text}</del> : r.text}
        </p>
      ))}
    </div>
  );
}
