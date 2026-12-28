import { useState } from 'react';
import { agentName } from '../../shared/agents';
import { BASIS_LABEL, KIND_LABEL } from '../../shared/labels';
import type { Basis, Interpretation } from '../../shared/types';
import { CouncilBar, ItemButtons, Verdicts } from '../council';
import { act, busyWhy, engine, go, launch, markUnsaved, notify, use, useSnap } from '../store';
import { BasisTag, Btn, Empty, Head, Pick, plural, Refs, Row, Tabs, Tag, Text, when } from '../ui';

const TYPE: Record<Interpretation['type'], string> = {
  idiom: 'Idiom', figurative: 'Figurative language', sarcasm: 'Sarcasm', irony: 'Irony', humor: 'Humor', anecdote: 'Anecdote', subtext: 'Subtext', 'unreliable-narration': 'Unreliable narration', foreshadowing: 'Foreshadowing',
  symbol: 'Symbol', context: 'Historical or cultural context', contradiction: 'Contradiction', 'concealed-intention': 'Concealed intention', 'say-know-do': 'Says, knows and does', theme: 'Theme',
};
type Tab = 'weighty' | 'all' | 'scenes' | 'notes' | 'threads';

export function Readings() {
  const s = useSnap();
  const focus = use((x) => x.focus);
  const all = s.records.interpretations;
  const weighty = all.filter((i) => i.question || i.consequential || i.toSettle || i.basis === 'conflicting');
  const [tab, setTab] = useState<Tab>((focus.tab as Tab) ?? (focus.interpretation || !weighty.length ? 'all' : 'weighty'));
  const [type, setType] = useState('');
  const [basis, setBasis] = useState('');
  const [sel, setSel] = useState(focus.interpretation ?? (weighty[0] ?? all[0])?.id ?? '');
  const list = (tab === 'weighty' ? weighty : all).filter((i) => (!type || i.type === type) && (!basis || i.basis === basis));
  const at = list.find((i) => i.id === sel) ?? list[0];
  const st = s.status.stages.find((x) => x.key === 'reading')!;
  const read = <Btn kind="primary" why={busyWhy(s) ?? (st.state === 'locked' ? 'The source has problems to settle first. See Book import.' : undefined)} onClick={() => launch('read')}>{s.records.units.some((u) => u.readAt) ? 'Carry on reading' : 'Read the book'}</Btn>;
  return (
    <>
      <Head title="Interpretation" note={`${st.detail}. These are readings, each tied to the passage it rests on. The six agents settle them. You can overrule any of them.`}>{['ready', 'partial', 'locked'].includes(st.state) && read}</Head>
      {!s.records.units.some((u) => u.readAt) ? <Empty title="The book has not been read yet">The whole book is read in order. Idiom, irony, subtext, secrets and what each character knows are noted with the words they rest on, then tested against the rest of the book.</Empty> : (
        <>
          <CouncilBar k="reading" />
          <Tabs<Tab> label="Reading records" value={tab} onChange={setTab} tabs={[{ key: 'weighty', label: 'What matters most', count: weighty.length }, { key: 'all', label: 'All interpretations', count: all.length }, { key: 'scenes', label: 'Scenes in the book', count: s.records.scenes.length }, { key: 'notes', label: 'Characters and knowledge', count: s.records.notes.length + s.records.knowledge.length }, { key: 'threads', label: 'Threads and facts', count: s.records.threads.length + s.records.facts.length }]} />
          {tab === 'scenes' ? <BookScenes /> : tab === 'notes' ? <Notes /> : tab === 'threads' ? <Threads /> : !at && tab === 'weighty' ? <Empty title="Nothing to weigh">Readings that could change the film are listed here, with how the agents settled them.</Empty> : (
            <div className="panes two">
              <div className="pane list">
                <div className="filters">
                  <select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{[...new Set(all.map((i) => i.type))].map((t) => <option key={t} value={t}>{TYPE[t]}</option>)}</select>
                  <select aria-label="Standing" value={basis} onChange={(e) => setBasis(e.target.value)}><option value="">Any standing</option>{[...new Set(all.map((i) => i.basis))].map((t) => <option key={t} value={t}>{BASIS_LABEL[t]}</option>)}</select>
                </div>
                {list.map((i) => <button key={i.id} type="button" className="item" aria-current={i.id === at?.id} onClick={() => setSel(i.id)}><span className="row between"><strong>{TYPE[i.type]}</strong><BasisTag basis={i.basis} /></span><span>{i.question ?? i.reading}</span></button>)}
                {!list.length && <p className="muted">Nothing matches these filters.</p>}
              </div>
              <div className="pane detail">{at && <One key={at.id + at.history.length} i={at} />}</div>
            </div>
          )}
        </>
      )}
    </>
  );
}

function One({ i }: { i: Interpretation }) {
  const s = useSnap();
  const [reading, setReading] = useState(i.reading);
  const [basis, setBasis] = useState<Basis>(i.basis === 'uncertain' || i.basis === 'conflicting' ? 'interpretation' : i.basis);
  const [note, setNote] = useState('');
  const change = (f: () => void) => { f(); markUnsaved('reading', true); };
  const linked = (s.plan?.scenes ?? []).filter((x) => x.refs.some((r) => i.refs.some((q) => q.pid === r.pid)));
  return (
    <>
      <div className="row"><Tag>{TYPE[i.type]}</Tag>{!(i.kind && ['explicit', 'interpretation'].includes(i.basis)) && <BasisTag basis={i.basis} />}{i.kind && <Tag tone={i.kind === 'fact' ? 'ink' : 'blue'}>{KIND_LABEL[i.kind]}</Tag>}{i.userDecision ? <Tag tone="blue">Settled by you</Tag> : (i.consequential || i.toSettle) && <Tag>Could change the film</Tag>}<span className="hint">{i.id}</span></div>
      {i.question && !i.userDecision && <p className={`callout ${i.resolvedAt ? '' : 'amber'}`}><strong>{i.question}</strong>{i.resolvedAt ? ' The agents settled it as follows.' : ' The agents settle this next.'}</p>}
      <p className="lead">{i.reading}</p>
      <Refs refs={i.refs} />
      <dl><Row k="Said or believed by">{i.holder}</Row><Row k="Why the text supports it">{i.justification}</Row><Row k="Not certain">{i.uncertainty}</Row><Row k="Why it matters">{i.whyItMatters}</Row><Row k="Could also mean">{i.alternatives}</Row><Row k="What the film does with it">{i.treatment}</Row><Row k="Led by">{i.owner && agentName(i.owner)}</Row><Row k="Looked up">{!!i.research?.length && i.research.map((x) => <button key={x} type="button" className="link" onClick={() => go('research', { item: x })}>{x}</button>)}</Row><Row k="Methods used">{i.skills?.map((x) => `${x.name}, version ${x.version}`).join('; ')}</Row><Row k="Film scenes on these passages">{linked.length ? linked.map((x) => <button key={x.id} type="button" className="link" onClick={() => go('plan', { item: x.id })}>{x.id}</button>) : s.plan ? 'None' : 'None yet'}</Row></dl>
      <div className="row decide"><ItemButtons k="reading" id={i.id} name={`reading ${i.id}`} /></div>
      <Verdicts k="reading" id={i.id} />
      <h3>Use a different reading</h3>
      <Text long label="The reading to use" value={reading} onChange={(v) => change(() => setReading(v))} />
      <Pick<Basis> label="Standing" value={basis} onChange={(v) => change(() => setBasis(v))} options={(['explicit', 'interpretation', 'uncertain', 'conflicting'] as const).map((v) => ({ value: v, label: BASIS_LABEL[v] }))} />
      <Text label="Reason (optional)" value={note} onChange={(v) => change(() => setNote(v))} />
      <Btn
        kind="primary" why={busyWhy(s)}
        onClick={async () => {
          const r = await act(() => engine.decideInterpretation(s.meta.id, i.id, { reading, basis, note }));
          if (!r) return;
          markUnsaved('reading', false);
          const hit = r.value;
          notify('ok', 'Reading saved', hit.length ? `These film scenes rest on it and are marked for checking: ${hit.join(', ')}.` : undefined);
        }}
      >Use this reading</Btn>
      {i.history.length > 0 && (
        <details><summary>How this reading changed ({i.history.length})</summary>
          <ol className="history">{i.history.map((h, n) => <li key={n}><span className="hint">{when(h.at)}, {h.by === 'user' ? 'you' : h.by === 'app' ? 'the app' : 'the agents'}</span> <BasisTag basis={h.basis} /><p>{h.reading}</p>{h.reason && <p className="hint">{h.reason}</p>}</li>)}</ol>
        </details>
      )}
    </>
  );
}

function BookScenes() {
  const s = useSnap();
  const used = new Map<string, string[]>();
  for (const x of [...(s.plan?.scenes ?? []), ...(s.plan?.omissions ?? [])]) for (const b of x.bookScenes) used.set(b, [...(used.get(b) ?? []), x.id]);
  return (
    <div className="pad scroll">
      <table>
        <thead><tr><th>Scene</th><th>What happens</th><th>When and where</th><th>Function</th><th>In the plan</th></tr></thead>
        <tbody>{s.records.scenes.map((b) => (
          <tr key={b.id}>
            <td><button type="button" className="link" onClick={() => go('reader', { pid: b.from })}>{b.id}</button><br />{b.title}</td><td>{b.whatHappens}</td>
            <td>{b.storyTime}{b.mode !== 'present' && <> <Tag tone="blue">{b.mode}</Tag></>}<br /><span className="muted">{b.place}</span></td><td>{b.dramaticFunction}</td>
            <td>{used.get(b.id)?.map((x) => <button key={x} type="button" className="link" onClick={() => go('plan', { item: x })}>{x}</button>) ?? <span className="muted">{s.plan ? 'Not accounted for' : ''}</span>}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
const STATE = { learns: 'learns', suspects: 'suspects', 'is-misled': 'is misled', 'already-knows': 'already knows', 'does-not-know': 'does not know' };
function Notes() {
  const s = useSnap();
  const names = [...new Set([...s.records.characters.map((c) => c.name), ...s.records.notes.map((n) => n.character), ...s.records.knowledge.map((k) => k.who)])];
  const [who, setWho] = useState(names[0] ?? '');
  const c = s.records.characters.find((x) => x.name === who);
  return (
    <div className="panes two">
      <div className="pane list">{names.map((n) => <button key={n} type="button" className="item" aria-current={n === who} onClick={() => setWho(n)}><strong>{n}</strong><span>{plural(s.records.notes.filter((x) => x.character === n).length, 'note')}</span></button>)}</div>
      <div className="pane detail">
        <h2>{who}</h2>{c && <p>{c.description}{c.aliases.length > 0 && <span className="muted"> Also called {c.aliases.join(', ')}.</span>}</p>}
        {s.records.notes.filter((n) => n.character === who).map((n) => <div key={n.id} className="note"><Tag>{n.aspect}</Tag> {n.note}<Refs refs={n.refs} /></div>)}
        <h3>What {who || 'this character'} knows, in book order</h3>
        {s.records.knowledge.filter((k) => k.who === who).map((k) => <div key={k.id} className="note"><Tag tone="blue">{STATE[k.state]}</Tag> {k.what}<Refs refs={k.refs} /></div>)}
      </div>
    </div>
  );
}
function Threads() {
  const s = useSnap();
  return (
    <div className="pad cols scroll">
      <div><h2>Setups, secrets and payoffs</h2>{s.records.threads.map((t) => <div key={t.id} className="note"><Tag tone="blue">{t.kind}</Tag> <strong>{t.label}</strong> <span className="hint">{t.id}{t.linkedTo.length ? `, linked to ${t.linkedTo.join(', ')}` : ''}</span><p>{t.note}</p><Refs refs={t.refs} /></div>)}</div>
      <div><h2>Facts of the world</h2>{s.records.facts.map((t) => <div key={t.id} className="note"><Tag>{t.kind.replace('-', ' ')}</Tag> {t.note}<Refs refs={t.refs} /></div>)}
        {s.records.unclear.length > 0 && <><h2>Passages that could not be read clearly</h2>{s.records.unclear.map((u) => <div key={u.pid} className="note"><button type="button" className="link" onClick={() => go('reader', { pid: u.pid })}>{u.pid}</button> {u.problem}</div>)}</>}
      </div>
    </div>
  );
}
