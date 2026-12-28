import { useEffect, useMemo, useRef, useState } from 'react';
import type { Paragraph } from '../../shared/types';
import { act, busyWhy, engine, go, markUnsaved, use, useSnap } from '../store';
import { BasisTag, Btn, count, Empty, Head, usePlace } from '../ui';

export function Reader() {
  const s = useSnap();
  const start = use((x) => x.focus.pid);
  const place = usePlace();
  const [pid, setPid] = useState(start ?? '');
  const [ch, setCh] = useState(start?.split('.p')[0] ?? s.book?.chapters.find((c) => !c.excluded)?.id ?? '');
  const [ps, setPs] = useState<Paragraph[]>([]);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Paragraph[] | null>(null);
  const [edit, setEdit] = useState<string | null>(null);
  const pane = useRef<HTMLDivElement>(null);
  const id = s.meta.id;
  const busy = busyWhy(s);
  const load = () => act(() => engine.chapter(id, ch)).then((r) => r && setPs(r.value));
  useEffect(() => { if (ch) void load(); }, [ch, s.meta.updatedAt]);
  useEffect(() => { pane.current?.querySelector(`[data-pid="${pid}"]`)?.scrollIntoView({ block: 'center' }); }, [pid, ps.length, ch]);
  const p = ps.find((x) => x.id === pid);
  const original = p?.text ?? '';
  useEffect(() => { markUnsaved('paragraph', edit !== null && edit !== original); return () => markUnsaved('paragraph', false); }, [edit, original]);

  const order = useMemo(() => new Map(ps.map((x, i) => [x.id, i])), [ps]);
  const inRange = (from: string, to: string) => {
    const [c, n] = pid.split('.p');
    const at = (x: string) => { const [cc, nn] = x.split('.p'); return (s.book?.chapters.findIndex((k) => k.id === cc) ?? 0) * 1e6 + Number(nn); };
    const here = (s.book?.chapters.findIndex((k) => k.id === c) ?? 0) * 1e6 + Number(n);
    return here >= at(from) && here <= at(to);
  };
  const marks = useMemo(() => {
    const m = new Set<string>();
    for (const i of s.records.interpretations) for (const r of i.refs) if (order.has(r.pid)) m.add(r.pid);
    return m;
  }, [s.records.interpretations, order]);

  if (!s.book) return <><Head title="Source reader" /><Empty title="No book yet" action={<Btn kind="primary" onClick={() => go('import')}>Import a book</Btn>} /></>;
  const book = pid ? s.records.scenes.find((x) => inRange(x.from, x.to)) : undefined;
  const readings = s.records.interpretations.filter((i) => i.refs.some((r) => r.pid === pid));
  const film = book ? [...(s.plan?.scenes ?? []), ...(s.plan?.omissions ?? [])].filter((x) => x.bookScenes.includes(book.id)) : [];
  const choose = (x: string) => { if (x !== pid) { setEdit(null); setPid(x); } };
  return (
    <>
      <Head title="Source reader" note="The book as extracted. Select a paragraph to see what was made of it.">
        <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) void act(() => engine.search(id, q)).then((r) => r && setHits(r.value)); else setHits(null); }}>
          <input type="search" aria-label="Search the book" placeholder="Search the book" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) setHits(null); }} />
        </form>
      </Head>
      <div className="panes reader">
        <div className="pane list" role="navigation" aria-label="Sections">
          {hits ? (
            <>
              <p className="hint">{hits.length ? `${hits.length} closest passages` : 'Nothing in the story text matches those words.'}</p>
              {hits.map((h) => <button key={h.id} type="button" className="item" aria-current={h.id === pid} onClick={() => { setCh(h.id.split('.p')[0]); choose(h.id); }}><strong>{place(h.id)}</strong><span>{h.text.slice(0, 120)}</span></button>)}
            </>
          ) : s.book.chapters.map((c) => <button key={c.id} type="button" className={`item${c.excluded ? ' out' : ''}`} aria-current={c.id === ch} onClick={() => { setCh(c.id); setEdit(null); setPid(''); }}><strong>{c.title}</strong><span>{c.excluded ? c.excludeReason : `${count(c.words)} words`}</span></button>)}
        </div>
        <div className="pane prose book" ref={pane}>
          {ps.map((x) => (x.kind === 'break' ? <p key={x.id} className="break">* * *</p> : (
            <p
              key={x.id} data-pid={x.id} tabIndex={0} role="button" aria-pressed={x.id === pid}
              className={`${x.kind === 'heading' ? 'heading ' : ''}${x.id === pid ? 'on ' : ''}${x.excluded ? 'out ' : ''}${marks.has(x.id) ? 'marked' : ''}`}
              onClick={() => choose(x.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(x.id); } }}
            ><Uncertain p={x} /></p>
          )))}
        </div>
        <div className="pane side-panel">
          {!p ? <p className="muted">Select a paragraph. A line in the margin marks one that carries an interpretation.</p> : (
            <>
              <h2>{place(p.id)}</h2>
              <p className="hint">{p.id}{p.page ? `, page ${p.page}` : ''}{p.ocr ? `, recognized at ${Math.round(p.ocr.confidence)}% confidence` : ''}</p>
              {edit === null ? (
                <div className="row">
                  <Btn small why={busy} onClick={() => setEdit(p.text)}>Correct text</Btn>
                  <Btn small why={busy} onClick={() => act(() => engine.setIncluded(id, p.id, !!p.excluded))}>{p.excluded ? 'Include in the story' : 'Leave out'}</Btn>
                </div>
              ) : (
                <div className="field">
                  <label htmlFor="fix">Corrected text</label>
                  <textarea id="fix" value={edit} onChange={(e) => setEdit(e.target.value)} />
                  <div className="row"><Btn small kind="primary" why={busy ?? (edit === p.text ? 'Nothing has changed.' : undefined)} onClick={async () => { if (await act(() => engine.editParagraph(id, p.id, edit), 'Text corrected')) setEdit(null); }}>Save correction</Btn><Btn small onClick={() => setEdit(null)}>Cancel</Btn></div>
                </div>
              )}
              {p.original !== undefined && p.original !== p.text && <details><summary>Text before correction</summary><p>{p.original}</p></details>}
              {!!p.ocr?.uncertain.length && <p className="hint">Uncertain words: {p.ocr.uncertain.join(', ')}</p>}
              <h3>Interpretations</h3>
              {readings.length ? readings.map((r) => <button key={r.id} type="button" className="item" onClick={() => go('readings', { interpretation: r.id })}><BasisTag basis={r.basis} /><span>{r.reading}</span></button>) : <p className="muted">None attached to this paragraph.</p>}
              <h3>Scene in the book</h3>
              {book ? <p><strong>{book.id}</strong> {book.title}. {book.whatHappens}</p> : <p className="muted">{s.records.scenes.length ? 'Not part of a recorded scene.' : 'Recorded when the book is read.'}</p>}
              <h3>In the film</h3>
              {film.length ? film.map((f) => <button key={f.id} type="button" className="item" onClick={() => (f.treatment !== 'omitted' && s.drafts.some((d) => d.sceneId === f.id) ? go('script', { scene: f.id }) : go('plan', { item: f.id }))}><strong>{f.id}</strong><span>{f.treatment === 'omitted' ? 'Left out: ' : ''}{f.heading}</span></button>) : <p className="muted">{s.plan ? 'No film scene uses this passage.' : 'Decided in the adaptation plan.'}</p>}
            </>
          )}
        </div>
      </div>
    </>
  );
}

function Uncertain({ p }: { p: Paragraph }) {
  if (!p.ocr?.uncertain.length) return <>{p.text}</>;
  const set = new Set(p.ocr.uncertain);
  return <>{p.text.split(/(\s+)/).map((w, i) => (set.has(w) || set.has(w.replace(/^\W+|\W+$/g, '')) ? <mark key={i} title="Recognized with low confidence">{w}</mark> : w))}</>;
}
