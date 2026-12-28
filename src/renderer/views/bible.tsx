import { useMemo, useState } from 'react';
import { BASIS_LABEL, BIBLE_SECTIONS } from '../../shared/labels';
import type { Basis, BibleEntry, BibleSection } from '../../shared/types';
import { act, busyWhy, engine, go, launch, markUnsaved, mayLeave, notify, question, use, useSnap } from '../store';
import { BasisTag, Btn, Check, Empty, Head, Pick, Refs, Row, Tag, Text } from '../ui';

const blank = (section: BibleSection): BibleEntry => ({ id: '', section, title: '', summary: '', details: BIBLE_SECTIONS.find((s) => s.key === section)!.details.map((label) => ({ label, value: '' })), basis: 'interpretation', refs: [], importance: 'important', mustPreserve: false, origin: 'user', editedByUser: true });

export function BibleView() {
  const s = useSnap();
  const focus = use((x) => x.focus.entry);
  const [section, setSection] = useState<BibleSection>(s.bible?.entries.find((e) => e.id === focus)?.section ?? 'engine');
  const [sel, setSel] = useState(focus ?? '');
  const [editing, setEditing] = useState<BibleEntry | null>(null);
  const id = s.meta.id;
  const busy = busyWhy(s);
  const st = s.status.stages.find((x) => x.key === 'bible')!;
  const build = <Btn kind={s.bible ? 'plain' : 'primary'} why={busy ?? (s.status.stages.find((x) => x.key === 'reading')!.state !== 'done' && !s.records.crossCheckedAt ? 'The whole book has to be read and cross-checked first.' : undefined)} onClick={async () => {
    if (s.bible && (await question({ title: 'Build the story bible again?', body: 'Entries you wrote or edited, and everything marked must preserve, are kept. Other entries are replaced.', confirm: 'Continue' })) === null) return;
    await launch('bible', s.bible ? { fresh: true } : {});
  }}>{s.bible ? 'Build again' : 'Build the story bible'}</Btn>;
  if (!s.bible) return <><Head title="Story bible">{build}</Head><Empty title="No story bible yet">{st.detail}. The bible gathers premise, themes, characters, chronology, secrets, places and what each character knows, with the passages behind every entry.</Empty></>;
  const list = s.bible.entries.filter((e) => e.section === section);
  const at = list.find((e) => e.id === sel) ?? list[0];
  const move = async (f: () => void) => { if (await mayLeave()) { setEditing(null); f(); } };
  return (
    <>
      <Head title="Story bible" note={s.bible.confirmedAt ? 'Confirmed. The plan is built from these entries.' : 'Read through the entries and correct them. The plan waits until you confirm.'}>
        {build}
        <Btn kind={s.bible.confirmedAt ? 'plain' : 'primary'} testid="confirm-bible" why={busy ?? (s.bible.confirmedAt ? 'Already confirmed. You can still edit any entry.' : undefined)} onClick={() => act(() => engine.confirmBible(id), 'Story bible confirmed')}>{s.bible.confirmedAt ? 'Confirmed' : 'Confirm the bible'}</Btn>
      </Head>
      <div className="panes three">
        <div className="pane list narrow" role="navigation" aria-label="Sections of the bible">
          {BIBLE_SECTIONS.map((x) => <button key={x.key} type="button" className="item" title={x.about} aria-current={x.key === section} onClick={() => move(() => { setSection(x.key); setSel(''); })}><span className="row between"><strong>{x.label}</strong><span className="hint">{s.bible!.entries.filter((e) => e.section === x.key).length}</span></span></button>)}
        </div>
        <div className="pane list">
          <p className="hint">{BIBLE_SECTIONS.find((x) => x.key === section)!.about}</p>
          {list.map((e) => <button key={e.id} type="button" className="item" aria-current={!editing && e.id === at?.id} onClick={() => move(() => setSel(e.id))}><strong>{e.title}</strong><span>{e.summary}</span><span className="row">{e.mustPreserve && <Tag tone="blue">Must preserve</Tag>}{e.filmChange?.approved && <Tag tone="green">Film differs</Tag>}{e.basis !== 'explicit' && <BasisTag basis={e.basis} />}</span></button>)}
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
        <Btn small kind="quiet" why={busy} onClick={async () => { if ((await question({ title: `Delete "${e.title}"?`, body: serves.length ? `The plan relies on it in ${serves.map((x) => x.id).join(', ')}. Those are marked for checking.` : 'This cannot be undone, except from a backup.', confirm: 'Delete', danger: true })) !== null) await act(() => engine.deleteEntry(id, e.id)); }}>Delete</Btn>
      </div></div>
      <div className="row"><BasisTag basis={e.basis} /><Tag>{e.importance}</Tag>{e.origin === 'user' ? <Tag tone="blue">Added by you</Tag> : e.editedByUser && <Tag tone="blue">Edited by you</Tag>}<span className="hint">{e.id}</span></div>
      <p className="lead">{e.summary}</p>
      <dl>{e.details.map((d, i) => <Row key={i} k={d.label}>{d.value}</Row>)}</dl>
      <Check checked={e.mustPreserve} why={busy} testid="must-preserve" onChange={(v) => save({ ...e, mustPreserve: v }, v ? 'Marked must preserve' : 'No longer marked')}>Must preserve. The plan cannot be approved until a scene carries it.</Check>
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
    </>
  );
}

function Editor({ from, done }: { from: BibleEntry; done(id?: string): void }) {
  const s = useSnap();
  const [e, set] = useState(from);
  const [refs, setRefs] = useState(from.refs.map((r) => `${r.pid} | ${r.quote}`).join('\n'));
  const up = (p: Partial<BibleEntry>) => { set({ ...e, ...p }); markUnsaved('entry', true); };
  const parsed = useMemo(() => refs.split('\n').filter((l) => l.trim()).map((l) => { const [pid, ...q] = l.split('|'); return { pid: pid.trim(), quote: q.join('|').trim(), verified: false }; }), [refs]);
  const bad = parsed.find((r) => !/^c\d+\.p\d+$/.test(r.pid) || !r.quote);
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
      <Text label="Passages from the book" long value={refs} onChange={(v) => { setRefs(v); markUnsaved('entry', true); }} hint="One per line: the paragraph id shown in the source reader, a bar, then the exact words. For example c03.p0012 | the exact words. The app checks each quotation." />
      <div className="row">
        <Btn kind="primary" testid="save-entry" why={busyWhy(s) ?? (!e.title.trim() ? 'Give the entry a title.' : bad ? 'A passage line is not in the form "c03.p0012 | the exact words".' : undefined)} onClick={async () => { const r = await act(() => engine.saveEntry(s.meta.id, { ...e, refs: parsed })); if (r) { affected(r.value, 'Entry saved'); close(e.id); } }}>Save entry</Btn>
        <Btn onClick={() => close()}>Cancel</Btn>
      </div>
    </>
  );
}
