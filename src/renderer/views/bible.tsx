import { useState } from 'react';
import { BASIS_LABEL, BIBLE_GROUPS, BIBLE_SECTIONS, KIND_LABEL } from '../../shared/labels';
import type { Basis, BibleEntry, BibleSection } from '../../shared/types';
import { BuildAgain, by, CouncilBar, ItemButtons, Verdicts } from '../council';
import { act, busyWhy, engine, go, launch, markUnsaved, mayLeave, notify, question, use, useSnap } from '../store';
import { BasisTag, Btn, Check, Empty, Head, parseRefs, Pick, refLines, refProblem, Refs, RefsInput, Row, Tag, Text, when } from '../ui';

const blank = (section: BibleSection): BibleEntry => ({ id: '', section, title: '', summary: '', details: BIBLE_SECTIONS.find((s) => s.key === section)!.details.map((label) => ({ label, value: '' })), basis: 'interpretation', refs: [], importance: 'important', mustPreserve: false, origin: 'user', editedByUser: true });

export function BibleView() {
  const s = useSnap();
  const focus = use((x) => x.focus.entry);
  const [section, setSection] = useState<BibleSection>(s.bible?.entries.find((e) => e.id === focus)?.section ?? 'engine');
  const [sel, setSel] = useState(focus ?? '');
  const [editing, setEditing] = useState<BibleEntry | null>(null);
  const busy = busyWhy(s);
  const st = s.status.stages.find((x) => x.key === 'bible')!;
  const at0 = BIBLE_GROUPS.find((g) => g.sections.includes(section))!;
  const stale = s.derived.staleEntries.length;
  const build = s.bible ? (
    <BuildAgain what="story bible" options={[
      { label: 'Only what is out of date', what: stale ? `${stale === 1 ? '1 entry rests' : `${stale} entries rest`} on readings that have changed. Only ${stale === 1 ? 'that is' : 'those are'} brought into line, then the six agents review what changed.` : '', why: stale ? undefined : 'Nothing in the bible is out of date.', kind: 'council', args: { artifact: 'bible' }, title: 'Bring the story bible up to date' },
      { label: `The part "${at0.label}"`, what: 'This part is made again with new requests. The other four parts are not touched.', kind: 'bible', args: { groups: [at0.key], fresh: true }, title: `Build again: ${at0.label}` },
      { label: 'The whole story bible', what: 'All five parts are made again with new requests. The plan, the designs and the scenes that rest on changed entries are marked for checking.', full: true, kind: 'bible', args: { groups: BIBLE_GROUPS.map((g) => g.key), fresh: true }, title: 'Build the whole story bible again' },
    ]} />
  ) : <Btn kind="primary" why={busy ?? (!s.councils.reading.approved && !s.councils.reading.byUser ? 'The interpretation has to be approved first.' : !s.agents.studiedAt ? 'The agents make their first findings before the bible is built. Use Start on the Overview, or Editorial council.' : undefined)} onClick={() => launch('bible')}>Build the story bible</Btn>;
  if (!s.bible) return <><Head title="Story bible">{build}</Head><Empty title="No story bible yet">{st.detail}. The bible gathers premise, themes, characters, chronology, secrets, places and what each character knows, with the passages behind every entry.</Empty></>;
  const list = s.bible.entries.filter((e) => e.section === section);
  const at = list.find((e) => e.id === sel) ?? list[0];
  const move = async (f: () => void) => { if (await mayLeave()) { setEditing(null); f(); } };
  return (
    <>
      <Head title="Story bible" note="What the book establishes, what is only believed or implied, and what a film must not lose. The six agents approve it. You can change or lock any entry.">{build}</Head>
      <CouncilBar k="bible" />
      <div className="panes three">
        <div className="pane list narrow" role="navigation" aria-label="Sections of the bible">
          {BIBLE_SECTIONS.map((x) => <button key={x.key} type="button" className="item" title={x.about} aria-current={x.key === section} onClick={() => move(() => { setSection(x.key); setSel(''); })}><span className="row between"><strong>{x.label}</strong><span className="hint">{s.bible!.entries.filter((e) => e.section === x.key).length}</span></span></button>)}
        </div>
        <div className="pane list">
          <p className="hint">{BIBLE_SECTIONS.find((x) => x.key === section)!.about}</p>
          {list.map((e) => <button key={e.id} type="button" className="item" aria-current={!editing && e.id === at?.id} onClick={() => move(() => setSel(e.id))}><strong>{e.title}</strong><span>{e.summary}</span><span className="row">{e.mustPreserve && <Tag tone="blue">Must preserve</Tag>}{e.filmChange?.approved && <Tag tone="green">Film differs</Tag>}{e.locked && <Tag tone="blue">Locked</Tag>}{s.derived.staleEntries.includes(e.id) && <Tag tone="amber">Out of date</Tag>}{e.kind && e.kind !== 'fact' ? <Tag tone={e.kind === 'not-established' ? 'amber' : 'blue'}>{KIND_LABEL[e.kind]}</Tag> : e.basis !== 'explicit' && <BasisTag basis={e.basis} />}</span></button>)}
          <Btn small why={busy} onClick={() => move(() => setEditing(blank(section)))}>Add an entry</Btn>
        </div>
        <div className="pane detail">
          {editing ? <Editor key={editing.id || 'new'} from={editing} done={(x) => { setEditing(null); if (x) setSel(x); }} /> : at ? <Entry e={at} edit={() => setEditing(structuredClone(at))} /> : <p className="muted">Nothing in this section yet.</p>}
        </div>
      </div>
    </>
  );
}

export function affected(hit: string[], done: string) {
  notify('ok', done, hit.length ? `These parts of the plan rest on it and are marked for checking: ${hit.join(', ')}.` : undefined);
}

function Entry({ e, edit }: { e: BibleEntry; edit(): void }) {
  const s = useSnap();
  const id = s.meta.id;
  const busy = busyWhy(s);
  const serves = [...(s.plan?.scenes ?? []), ...(s.plan?.omissions ?? [])].filter((x) => x.serves.includes(e.id));
  const save = async (x: BibleEntry, done: string) => { const r = await act(() => engine.saveEntry(id, x)); if (r) affected(r.value, done); };
  return (
    <>
      <div className="row between"><h2>{e.title}</h2><div className="row">
        <Btn small why={busy} testid="edit-entry" onClick={edit}>Edit</Btn>
        <ItemButtons k="bible" id={e.id} name={`"${e.title}"`} locked={e.locked} lock={(on) => engine.lockEntry(id, e.id, on)} />
        <Btn small kind="quiet" why={busy} onClick={async () => { if ((await question({ title: `Delete "${e.title}"?`, body: serves.length ? `The plan relies on it in ${serves.map((x) => x.id).join(', ')}. Those are marked for checking.` : 'This cannot be undone, except from a backup.', confirm: 'Delete', danger: true })) !== null) await act(() => engine.deleteEntry(id, e.id)); }}>Delete</Btn>
      </div></div>
      <div className="row">{e.kind && <Tag tone={e.kind === 'fact' ? 'ink' : 'blue'}>{KIND_LABEL[e.kind]}</Tag>}{!(e.kind && ['explicit', 'interpretation'].includes(e.basis)) && <BasisTag basis={e.basis} />}<Tag>{e.importance}</Tag>{e.origin === 'user' ? <Tag tone="blue">Added by you</Tag> : e.editedByUser && <Tag tone="blue">Edited by you</Tag>}<span className="hint">{e.id}</span></div>
      {s.derived.staleEntries.includes(e.id) && <p className="callout amber">A reading behind this entry has changed. The agents bring it into line when the work continues.</p>}
      <p className="lead">{e.summary}</p>
      <dl>{e.details.map((d, i) => <Row key={i} k={d.label}>{d.value}</Row>)}<Row k="Not certain">{e.uncertainty}</Row><Row k="Why it matters">{e.matters}</Row><Row k="On screen">{e.risk}</Row><Row k="Belongs with">{!!e.related?.length && <span className="row">{e.related.map((x) => { const y = s.bible?.entries.find((z) => z.id === x); return y ? <button key={x} type="button" className="link" onClick={() => go('bible', { entry: x })}>{y.title}</button> : <span key={x}>{x}</span>; })}</span>}</Row></dl>
      {e.preserve?.what && <div className="callout"><strong>What has to survive in the film</strong><p>{e.preserve.what}</p><dl><Row k="Why">{e.preserve.why}</Row><Row k="If it is cut">{e.preserve.loss}</Row><Row k="Other ways to keep it">{e.preserve.alternatives}</Row></dl><p className="hint">Recommended by {by(e.preserve.by)}.</p></div>}
      <Check checked={e.mustPreserve} why={busy} testid="must-preserve" onChange={(v) => save({ ...e, mustPreserve: v }, v ? 'Marked must preserve' : 'No longer marked')}>I want this preserved. The plan cannot be approved until a scene carries it.</Check>
      <h3>From the book</h3>
      <Refs refs={e.refs} />
      <h3>Different in the film</h3>
      {e.filmChange ? (
        <div className="callout green">
          <p>{e.filmChange.text}</p>
          <div className="row">
            {!e.filmChange.approved && <Btn small kind="primary" why={busy} onClick={() => save({ ...e, filmChange: { ...e.filmChange!, approved: true, at: new Date().toISOString() } }, 'Film change approved')}>Approve this change</Btn>}
            <Btn small why={busy} onClick={() => { const { filmChange: _, ...rest } = e; return save(rest, 'Film change removed'); }}>Remove</Btn>
            <span className="hint">{e.filmChange.approved ? 'Approved' : 'A suggestion. It has no effect until you approve it.'}</span>
          </div>
        </div>
      ) : (
        <div className="row"><span className="muted">The film follows the book here.</span><Btn small why={busy} onClick={async () => { const t = await question({ title: 'Record a film change', body: 'The entry keeps what the book says. The change is stored beside it.', input: { label: 'What is different in the film', required: true, long: true }, confirm: 'Approve change' }); if (t) await save({ ...e, filmChange: { text: t, approved: true, at: new Date().toISOString() } }, 'Film change recorded'); }}>Record a change</Btn></div>
      )}
      <h3>In the plan</h3>
      {serves.length ? <div className="row">{serves.map((x) => <button key={x.id} type="button" className="link" onClick={() => go('plan', { item: x.id })}>{x.id} {x.heading}</button>)}</div> : <p className="muted">{s.plan ? 'No part of the plan names this entry.' : 'No plan yet.'}</p>}
      <Verdicts k="bible" id={e.id} />
      {!!e.history?.length && <details><summary>How it changed ({e.history.length})</summary><ol className="history">{e.history.map((h, i) => <li key={i}><span className="hint">{when(h.at)}, {by(h.by)}</span><p>{h.note}{h.issues?.length ? ` (${h.issues.join(', ')})` : ''}</p>{h.before && <details><summary className="hint">What it said before</summary><p>{h.before.summary}</p></details>}</li>)}</ol></details>}
      {!!(e.skills?.length || e.research?.length) && <p className="hint">{e.skills?.length ? `Methods used: ${e.skills.map((x) => `${x.name}, version ${x.version}`).join('; ')}. ` : ''}{e.research?.length ? `Looked up: ${e.research.join(', ')}.` : ''}</p>}
    </>
  );
}

function Editor({ from, done }: { from: BibleEntry; done(id?: string): void }) {
  const s = useSnap();
  const [e, set] = useState(from);
  const [refs, setRefs] = useState(refLines(from.refs));
  const up = (p: Partial<BibleEntry>) => { set({ ...e, ...p }); markUnsaved('entry', true); };
  const parsed = parseRefs(refs);
  const close = (x?: string) => { markUnsaved('entry', false); done(x); };
  return (
    <>
      <h2>{e.id ? 'Edit entry' : 'New entry'}</h2>
      <Text label="Title" testid="entry-title" value={e.title} onChange={(title) => up({ title })} />
      <Text label="Summary" testid="entry-summary" long value={e.summary} onChange={(summary) => up({ summary })} />
      {e.details.map((d, i) => <Text key={i} label={d.label} long value={d.value} onChange={(value) => up({ details: e.details.map((x, j) => (j === i ? { ...x, value } : x)) })} />)}
      <div className="grid2">
        <Pick<BibleSection> label="Section" value={e.section} onChange={(section) => up({ section })} options={BIBLE_SECTIONS.map((x) => ({ value: x.key, label: x.label }))} />
        <Pick<BibleEntry['importance']> label="Importance" value={e.importance} onChange={(importance) => up({ importance })} options={[{ value: 'essential', label: 'Essential' }, { value: 'important', label: 'Important' }, { value: 'supporting', label: 'Supporting' }]} />
        <Pick<Basis> label="Standing" value={e.basis} onChange={(basis) => up({ basis })} options={(Object.keys(BASIS_LABEL) as Basis[]).map((b) => ({ value: b, label: BASIS_LABEL[b] }))} />
      </div>
      <RefsInput value={refs} onChange={(v) => { setRefs(v); markUnsaved('entry', true); }} />
      <div className="row">
        <Btn kind="primary" testid="save-entry" why={busyWhy(s) ?? (!e.title.trim() ? 'Give the entry a title.' : refProblem(parsed))} onClick={async () => { const r = await act(() => engine.saveEntry(s.meta.id, { ...e, refs: parsed })); if (r) { affected(r.value, 'Entry saved'); close(e.id); } }}>Save entry</Btn>
        <Btn onClick={() => close()}>Cancel</Btn>
      </div>
    </>
  );
}
