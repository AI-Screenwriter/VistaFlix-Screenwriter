import { useEffect, useMemo, useRef, useState } from 'react';
import { ELEMENT_LABEL, TREATMENT_LABEL } from '../../shared/labels';
import type { ElementType, Paragraph, PlanItem, SceneDraft, ScriptElement } from '../../shared/types';
import { now, ScriptDiff, ScriptPage } from '../script';
import { act, busyWhy, engine, go, launch, markUnsaved, mayLeave, question, set, use, useSnap } from '../store';
import { Btn, Empty, Head, plural, Row, Strip, Tabs, Tag, usePlace, when } from '../ui';
import { FilmSwitch, Wardrobe } from './guide';

const NEXT: Record<ElementType, ElementType> = { scene_heading: 'action', action: 'action', character: 'dialogue', parenthetical: 'dialogue', dialogue: 'character', transition: 'scene_heading' };
const TYPES = Object.keys(ELEMENT_LABEL) as ElementType[];
type Side = 'source' | 'plan' | 'wardrobe' | 'continuity' | 'shots' | 'versions';

export function ScriptView() {
  const s = useSnap();
  const focus = use((x) => x.focus);
  const film = s.approvedPlan?.scenes ?? [];
  const [mode, setMode] = useState<'scene' | 'whole'>(focus.whole ? 'whole' : 'scene');
  const [side, setSide] = useState<Side>((focus.tab as Side) ?? 'source');
  const [sel, setSel] = useState(focus.scene ?? film.find((x) => s.drafts.some((d) => d.sceneId === x.id))?.id ?? film[0]?.id ?? '');
  const busy = busyWhy(s);
  const st = s.status.stages.find((x) => x.key === 'draft')!;
  const approved = s.status.stages.find((x) => x.key === 'plan')!.state === 'done';
  const drafts = useMemo(() => new Map(s.drafts.map((d) => [d.sceneId, d])), [s.drafts]);
  const at = film.find((x) => x.id === sel);
  const draft = drafts.get(sel);
  const move = async (f: () => void) => { if (await mayLeave()) f(); };
  const write = <Btn kind="primary" testid="write" why={busy ?? (!approved ? 'The adaptation plan has to be approved first. Scenes are written only from an approved plan.' : st.state === 'done' ? 'Every scene is written and matches the plan.' : undefined)} onClick={() => launch('draft')}>{st.state === 'partial' ? 'Write the remaining scenes' : st.state === 'attention' ? 'Rewrite scenes behind the plan' : 'Write the screenplay'}</Btn>;
  if (!film.length) return <><Head title="Screenplay">{write}</Head><Empty title="Nothing is written yet" action={<Btn onClick={() => go('plan')}>Open the adaptation plan</Btn>}>Writing starts by itself once the adaptation plan is approved.</Empty></>;
  return (
    <>
      <Head title="Screenplay" note={`${st.detail}${s.stats ? `. ${s.stats.pages} ${s.stats.pages === 1 ? 'page' : 'pages'}, roughly ${s.stats.minutesLow} to ${s.stats.minutesHigh} minutes on screen` : ''}. ${s.consensus.revision ? `Revision ${s.consensus.revision}, ${s.consensus.approved ? s.consensus.label : `${s.consensus.label}, ${s.consensus.approvals.length} of 6 approve it`}` : 'Not reviewed in its present form'}`}>
        <FilmSwitch on="script" scene={sel} whole={mode === 'whole'} setWhole={(v) => void move(() => setMode(v ? 'whole' : 'scene'))} />
        {st.state !== 'done' && write}
      </Head>
      <Strip scenes={film.map((x) => ({ id: x.id, heading: x.heading, minutes: x.minutes, group: x.sequence, mark: !drafts.has(x.id) ? 'missing' as const : s.derived.behindPlan.includes(x.id) ? 'behind' as const : undefined }))} selected={sel} onSelect={(x) => void move(() => setSel(x))} />
      {mode === 'whole' ? <Whole film={film} drafts={drafts} at={sel} open={(x) => { setSel(x); setMode('scene'); }} /> : (
        <div className="panes script-panes">
          <div className="pane list narrow" role="navigation" aria-label="Scenes">
            {film.map((x, i) => {
              const d = drafts.get(x.id);
              const flag = s.flags.some((f) => f.target === x.id && !f.cleared);
              return <button key={x.id} type="button" className="item" aria-current={x.id === sel} data-testid={`scene-${x.id}`} onClick={() => move(() => setSel(x.id))}><strong>{i + 1}. {d ? now(d).elements[0]?.text ?? x.heading : x.heading}</strong><span className="row"><span className="hint">{x.id}</span>{!d && <Tag>Not written</Tag>}{s.derived.behindPlan.includes(x.id) && <Tag tone="amber">Behind the plan</Tag>}{flag && <Tag tone="amber">Check</Tag>}{d && now(d).by === 'user' && <Tag tone="blue">Edited</Tag>}</span></button>;
            })}
          </div>
          {at && (draft ? <Scene key={`${sel}:${draft.current}`} x={at} d={draft} no={film.indexOf(at) + 1} busy={busy} /> : <div className="pane desk"><Empty title="Not written yet">{at.whatHappens}</Empty></div>)}
          {at && (
            <div className="pane side-panel">
              <Tabs<Side> label="Beside the scene" value={side} onChange={setSide} tabs={[{ key: 'source', label: 'Book' }, { key: 'plan', label: 'Plan' }, { key: 'wardrobe', label: 'Wardrobe' }, { key: 'continuity', label: 'Continuity' }, { key: 'shots', label: 'Shots' }, { key: 'versions', label: 'Versions', count: draft && draft.versions.length > 1 ? draft.versions.length : 0 }]} />
              {side === 'source' ? <Source x={at} d={draft} /> : side === 'plan' ? <PlanSide x={at} d={draft} /> : side === 'wardrobe' ? <Wardrobe scene={at.id} /> : !draft ? <p className="muted">Available once the scene is written.</p> : side === 'continuity' ? <Continuity d={draft} busy={busy} /> : side === 'shots' ? <Shots d={draft} /> : <Versions d={draft} busy={busy} />}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function Whole({ film, drafts, at, open }: { film: PlanItem[]; drafts: Map<string, SceneDraft>; at: string; open(id: string): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector(`[data-scene="${at}"]`)?.scrollIntoView({ block: 'start' }); }, [at]);
  return (
    <div className="pane desk solo" ref={ref}>
      <div className="paper">
        {film.map((x, i) => { const d = drafts.get(x.id); return <section key={x.id} data-scene={x.id} className="whole" onDoubleClick={() => open(x.id)}>{d ? <ScriptPage elements={now(d).elements} no={i + 1} /> : <p className="gap">{x.id} {x.heading} is not written yet.</p>}<Btn small kind="quiet" onClick={() => open(x.id)}>Open scene</Btn></section>; })}
      </div>
    </div>
  );
}

function Scene({ x, d, no, busy }: { x: PlanItem; d: SceneDraft; no: number; busy?: string }) {
  const s = useSnap();
  const id = s.meta.id;
  const cur = now(d);
  const [edit, setEdit] = useState<ScriptElement[] | null>(null);
  const flags = s.flags.filter((f) => f.target === x.id && !f.cleared);
  const behind = s.derived.behindPlan.includes(x.id);
  const start = () => setEdit(structuredClone(cur.elements));
  const stop = () => { markUnsaved('scene', false); setEdit(null); };
  const save = async () => {
    const why = await question({ title: `Save a new version of ${x.id}`, body: 'The present version stays in the history.', input: { label: 'What changed (optional)' }, confirm: 'Save version' });
    if (why === null) return;
    if (await act(() => engine.saveScene(id, x.id, edit!, why), 'New version saved')) stop();
  };
  return (
    <div className="pane desk">
      <div className="desk-bar">
        {edit ? <><Btn small kind="primary" why={busy} testid="save-scene" onClick={save}>Save version</Btn><Btn small onClick={async () => { if (await mayLeave()) stop(); }}>Cancel</Btn><span className="hint">Enter starts the next line. Backspace in an empty line removes it.</span></> : (
          <>
            <Btn small why={busy} testid="edit-scene" onClick={start}>Edit scene</Btn>
            <Btn small why={busy} onClick={async () => { const t = await question({ title: `Ask for a revision of ${x.id}`, body: 'You see the proposed version beside this one before anything changes.', input: { label: 'What should change', required: true, long: true }, confirm: 'Continue' }); if (t) await launch('revise', { scenes: [x.id], instruction: t, fresh: true }, `Revise ${x.id}`); }}>Ask for a revision</Btn>
            <Btn small why={busy ?? (s.status.stages.find((y) => y.key === 'plan')!.state !== 'done' ? 'The plan changed and has to be approved again first.' : undefined)} onClick={() => launch('draft', { only: [x.id], fresh: true }, `Write ${x.id} again`)}>Write again</Btn>
          </>
        )}
      </div>
      {(flags.length > 0 || behind) && !edit && (
        <div className="callout amber">
          {behind && <p>The approved plan for this scene has changed since it was written.</p>}
          {flags.map((f) => <p key={f.id}>{f.reason}</p>)}
          <Btn small why={busy} onClick={async () => { const n = await question({ title: 'Does the scene still fit?', body: 'This records that you checked it. The text is not changed.', input: { label: 'Note (optional)' }, confirm: 'It still fits' }); if (n !== null) await act(() => engine.confirmScene(id, x.id, n), 'Marked as checked'); }}>I checked it, it still fits</Btn>
        </div>
      )}
      <div className="paper">{edit ? <Editor value={edit} onChange={(v) => { setEdit(v); markUnsaved('scene', true); }} /> : <ScriptPage elements={cur.elements} no={no} />}</div>
    </div>
  );
}

function Editor({ value, onChange }: { value: ScriptElement[]; onChange(v: ScriptElement[]): void }) {
  const box = useRef<HTMLDivElement>(null);
  const [focusAt, setFocusAt] = useState<number | null>(0);
  useEffect(() => { if (focusAt !== null) { const t = box.current?.querySelectorAll('textarea')[focusAt]; t?.focus(); setFocusAt(null); } }, [focusAt, value.length]);
  const put = (i: number, p: Partial<ScriptElement>) => onChange(value.map((e, j) => (j === i ? { ...e, ...p } : e)));
  return (
    <div className="script editing" ref={box}>
      {value.map((e, i) => (
        <div key={i} className="line">
          <select aria-label={`Kind of line ${i + 1}`} value={e.type} onChange={(ev) => put(i, { type: ev.target.value as ElementType })}>{TYPES.map((t) => <option key={t} value={t}>{ELEMENT_LABEL[t]}</option>)}</select>
          <textarea
            className={e.type} rows={1} spellCheck aria-label={`${ELEMENT_LABEL[e.type]}, line ${i + 1}`} value={e.text} onChange={(ev) => put(i, { text: ev.target.value.replace(/\n/g, ' ') })}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter') {
                ev.preventDefault();
                const c = ev.currentTarget.selectionStart;
                const rest = e.text.slice(c);
                onChange([...value.slice(0, i), { ...e, text: e.text.slice(0, c).trimEnd() }, { type: rest.trim() ? e.type : NEXT[e.type], text: rest.trimStart() }, ...value.slice(i + 1)]);
                setFocusAt(i + 1);
              } else if (ev.key === 'Backspace' && !e.text && value.length > 1) {
                ev.preventDefault();
                onChange(value.filter((_, j) => j !== i));
                setFocusAt(Math.max(0, i - 1));
              }
            }}
          />
        </div>
      ))}
    </div>
  );
}

function Source({ x, d }: { x: PlanItem; d?: SceneDraft }) {
  const s = useSnap();
  const place = usePlace();
  const [parts, setParts] = useState<{ id: string; title: string; ps: Paragraph[] }[]>([]);
  const key = x.bookScenes.join();
  useEffect(() => {
    let live = true;
    void act(() => Promise.all(x.bookScenes.map(async (b) => { const y = s.records.scenes.find((z) => z.id === b); return y ? { id: b, title: y.title, ps: await engine.paragraphs(s.meta.id, y.from, y.to) } : { id: b, title: 'No longer in the reading', ps: [] }; }))).then((r) => { if (live && r) setParts(r.value); });
    return () => { live = false; };
  }, [key, s.meta.id]);
  const how = new Map(d?.sourceUse.map((u) => [u.pid, u.how]));
  const shown = new Set(parts.flatMap((p) => p.ps.map((y) => y.id)));
  const extra = [...how].filter(([pid]) => !shown.has(pid));
  return (
    <div className="prose small">
      {x.treatment === 'new' && !x.bookScenes.length && <p className="muted">This scene is new for the film. It has no single passage behind it.</p>}
      {how.size > 0 && <p className="hint">A line in the margin marks paragraphs the scene draws on. Hold the pointer over one to see how.</p>}
      {parts.map((b) => <section key={b.id}><h3>{b.id} {b.title}</h3>{b.ps.map((p) => <p key={p.id} className={how.has(p.id) ? 'marked' : ''} title={how.get(p.id)}><button type="button" className="pid" onClick={() => go('reader', { pid: p.id })} title="Open in the source reader">{place(p.id).split('¶')[1]}</button>{p.text}</p>)}</section>)}
      {extra.length > 0 && <section><h3>Also draws on</h3><ul className="plain">{extra.map(([pid, h]) => <li key={pid}><button type="button" className="link" onClick={() => set({ peek: pid })}>{place(pid)}</button> {h}</li>)}</ul></section>}
    </div>
  );
}

function PlanSide({ x, d }: { x: PlanItem; d?: SceneDraft }) {
  const s = useSnap();
  return (
    <>
      <div className="row"><Tag>{TREATMENT_LABEL[x.treatment]}</Tag><Tag>{x.minutes} min</Tag><Btn small kind="quiet" onClick={() => go('plan', { item: x.id })}>Open in plan</Btn></div>
      <dl><Row k="What happens">{x.whatHappens}</Row><Row k="For the story">{x.dramaticPurpose}</Row><Row k="For the audience">{x.emotionalPurpose}</Row><Row k="Thought made visible">{x.innerToOuter}</Row><Row k="What is lost">{x.cost}</Row></dl>
      <h3>Carries</h3><div className="row">{x.serves.map((e) => <button key={e} type="button" className="link" onClick={() => go('bible', { entry: e })}>{s.bible?.entries.find((y) => y.id === e)?.title ?? e}</button>)}</div>
      <h3>Departures while writing</h3>{d?.departures.length ? <ul className="plain">{d.departures.map((q, i) => <li key={i}><strong>{q.what}</strong> {q.why}</li>)}</ul> : <p className="muted">None recorded.</p>}
    </>
  );
}

function Continuity({ d, busy }: { d: SceneDraft; busy?: string }) {
  const c = d.continuity;
  const list = (a: string[]) => (a.length ? <ul className="plain">{a.map((x, i) => <li key={i}>{x}</li>)}</ul> : null);
  return (
    <>
      {d.notesFromVersion !== d.current && <div className="callout amber"><p>These notes describe version {d.notesFromVersion}. The scene is now at version {d.current}.</p><Btn small why={busy} onClick={() => launch('continuity', { scenes: [d.sceneId], fresh: true })}>Update the notes</Btn></div>}
      <dl><Row k="Time since the last scene">{c.timeElapsed}</Row><Row k="Changes">{list(c.changes.map((x) => `${x.subject}: ${x.change}`))}</Row><Row k="Now known">{list(c.knowledge.map((x) => `${x.who}: ${x.knows}`))}</Row><Row k="Planted">{list(c.planted)}</Row><Row k="Paid off">{list(c.paidOff)}</Row></dl>
    </>
  );
}

function Shots({ d }: { d: SceneDraft }) {
  const c = d.companion;
  const all: [string, string[]][] = [['Shots', c.shots], ['Prompts for AI video', c.videoPrompts], ['Sound', c.sound], ['Props', c.props], ['Production notes', c.production]];
  return <><p className="hint">Kept apart from the screenplay. Exported as its own document.</p>{all.map(([t, a]) => a.length > 0 && <section key={t}><h3>{t}</h3><ul className="plain">{a.map((x, i) => <li key={i}>{x}</li>)}</ul></section>)}</>;
}

const BY = { model: 'Written by the AI model', user: 'Edited by you', revision: 'Accepted revision', restore: 'Restored' };
function Versions({ d, busy }: { d: SceneDraft; busy?: string }) {
  const s = useSnap();
  const [show, setShow] = useState<number | null>(null);
  const old = d.versions.find((v) => v.v === show);
  return (
    <>
      <p className="hint">{plural(d.versions.length, 'version')}. None is ever overwritten.</p>
      <ol className="history">{d.versions.slice().reverse().map((v) => (
        <li key={v.v} aria-current={v.v === d.current}>
          <strong>Version {v.v}</strong> <span className="hint">{when(v.at)}, {BY[v.by]}</span><p>{v.reason}</p>
          {v.v === d.current ? <Tag tone="green">In use</Tag> : <div className="row"><Btn small pressed={show === v.v} onClick={() => setShow(show === v.v ? null : v.v)}>{show === v.v ? 'Hide' : 'Compare'}</Btn><Btn small why={busy} onClick={() => act(() => engine.restoreVersion(s.meta.id, d.sceneId, v.v), `Version ${v.v} restored as a new version`)}>Restore</Btn></div>}
        </li>
      ))}</ol>
      {old && <><h3>From version {old.v} to the one in use</h3><div className="paper mini"><ScriptDiff before={old.elements} after={now(d).elements} /></div></>}
    </>
  );
}
