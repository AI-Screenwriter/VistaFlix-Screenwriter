import { Fragment, useState } from 'react';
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

type DiffRow = { type: string; how?: 'ins' | 'del'; words?: [string, 'ins' | 'del' | null][]; text: string };

/** What a new version changes, word by word where a line was reworded. */
function diffRows(before: ScriptElement[], after: ScriptElement[]): DiffRow[] {
  const parts = diffArrays(before, after, { comparator: (a, b) => a.type === b.type && a.text === b.text });
  const rows: DiffRow[] = [];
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
  return rows;
}

export function ScriptDiff({ before, after }: { before: ScriptElement[]; after: ScriptElement[] }) {
  const rows = diffRows(before, after);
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

/** The scene before and after, line against line. Long stretches that did not change are folded away. */
export function SideBySide({ before, after, names }: { before: ScriptElement[]; after: ScriptElement[]; names: [string, string] }) {
  const [all, setAll] = useState(false);
  const rows = diffRows(before, after);
  // A removed line and the new line that takes its place share a row.
  const pairs: { l?: DiffRow; r?: DiffRow; same: boolean }[] = [];
  let k = 0;
  while (k < rows.length) {
    const x = rows[k];
    if (!x.how) { pairs.push({ l: x, r: x, same: !x.words }); k++; continue; }
    const dels: DiffRow[] = [];
    const adds: DiffRow[] = [];
    for (; k < rows.length && rows[k].how; k++) (rows[k].how === 'del' ? dels : adds).push(rows[k]);
    for (let i = 0; i < Math.max(dels.length, adds.length); i++) pairs.push({ l: dels[i], r: adds[i], same: false });
  }
  const near = (i: number) => pairs.slice(Math.max(0, i - 2), i + 3).some((p) => !p.same);
  const cell = (r: DiffRow | undefined, side: 'ins' | 'del') => r && (
    <p className={r.type}>{r.words ? r.words.filter(([, h]) => !h || h === side).map(([t, h], j) => (h === 'ins' ? <ins key={j}>{t}</ins> : h === 'del' ? <del key={j}>{t}</del> : <span key={j}>{t}</span>)) : r.how === 'ins' ? <ins>{r.text}</ins> : r.how === 'del' ? <del>{r.text}</del> : r.text}</p>
  );
  let hidden = 0;
  const out = pairs.map((p, i) => {
    if (!all && p.same && !near(i)) { hidden++; return null; }
    const gap = hidden;
    hidden = 0;
    return <Fragment key={i}>{gap > 0 && <p className="fold">{gap} unchanged {gap === 1 ? 'line' : 'lines'}</p>}<div className="script diff">{cell(p.l, 'del')}</div><div className="script diff right">{cell(p.r, 'ins')}</div></Fragment>;
  });
  const folded = pairs.filter((p, i) => p.same && !near(i)).length;
  return (
    <div className="sides">
      <h4>{names[0]}</h4><h4>{names[1]}</h4>
      {out}
      {hidden > 0 && <p className="fold">{hidden} unchanged {hidden === 1 ? 'line' : 'lines'}</p>}
      {folded > 0 && <p className="fold"><button type="button" className="link" onClick={() => setAll(!all)}>{all ? 'Show only what changed' : 'Show the whole scene'}</button></p>}
    </div>
  );
}
