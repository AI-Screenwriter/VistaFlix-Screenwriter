import { useState } from 'react';
import { REVIEWS } from '../../shared/labels';
import { agentName } from '../../shared/agents';
import type { Finding, ReviewKind, RevisionProposal } from '../../shared/types';
import { now, ScriptPage, SideBySide } from '../script';
import { act, busyWhy, engine, go, launch, question, use, useSnap } from '../store';
import { Btn, Check, Empty, Head, Row, Tabs, Tag, when } from '../ui';

type Tab = 'findings' | 'reviews' | 'revisions' | 'checks' | 'ledger';
const SEV = { blocker: ['red', 'Blocker'], major: ['red', 'Serious'], minor: ['amber', 'Minor'], note: ['ink', 'Note'] } as const;
const ORDER = { blocker: 0, major: 1, minor: 2, note: 3 };
const label = (k: ReviewKind) => REVIEWS.find((r) => r.key === k)!.label;

export function ReviewView() {
  const s = useSnap();
  const focus = use((x) => x.focus);
  const proposed = s.review.proposals.filter((p) => p.status === 'proposed' && !p.agent);
  const flags = s.flags.filter((f) => !f.cleared && s.drafts.some((d) => d.sceneId === f.target));
  const open = s.review.findings.filter((f) => f.status === 'open');
  const [tab, setTab] = useState<Tab>((focus.tab as Tab) ?? (proposed.length ? 'revisions' : s.review.runs.length ? 'findings' : 'reviews'));
  const st = s.status.stages.find((x) => x.key === 'review')!;
  return (
    <>
      <Head title="Continuity and review" note={st.state === 'locked' ? 'Every scene has to be written before the screenplay can be reviewed as a whole.' : `${st.detail}. ${s.derived.currentReviews.length} of ${REVIEWS.length} reviews cover the present version.`} />
      <Tabs<Tab> label="Review" value={tab} onChange={setTab} tabs={[{ key: 'findings', label: 'Findings', count: open.length }, { key: 'revisions', label: 'Proposed revisions', count: proposed.length }, { key: 'checks', label: 'Scenes to check', count: flags.length }, { key: 'reviews', label: 'All reviews' }, { key: 'ledger', label: 'Continuity record' }]} />
      {tab === 'findings' ? <Findings /> : tab === 'reviews' ? <Runs /> : tab === 'revisions' ? <Revisions /> : tab === 'ledger' ? <Ledger /> : (
        <div className="pad scroll">
          {!flags.length && <Empty title="No scene is waiting for a check">When something changes in the source, the bible, the plan or another scene, the scenes it touches are listed here.</Empty>}
          <ul className="issues">{flags.map((f) => <li key={f.id}><div><button type="button" className="link" onClick={() => go('script', { scene: f.target })}>{f.target}</button> {f.reason}<p className="hint">{when(f.at)}</p></div><Btn small why={busyWhy(s)} onClick={() => act(() => engine.confirmScene(s.meta.id, f.target, ''), `${f.target} marked as checked`)}>It still fits</Btn></li>)}</ul>
        </div>
      )}
    </>
  );
}

function Runs() {
  const s = useSnap();
  const stale = REVIEWS.filter((r) => !s.derived.currentReviews.includes(r.key)).map((r) => r.key);
  const [on, setOn] = useState<ReviewKind[]>(stale.length ? stale : REVIEWS.map((r) => r.key));
  const why = busyWhy(s) ?? (s.status.stages.find((x) => x.key === 'review')!.state === 'locked' ? 'Every scene has to be written first.' : !on.length ? 'Choose at least one review.' : undefined);
  return (
    <div className="pad scroll">
      <div className="row between"><p className="muted">Each review reads the whole screenplay with one concern. A review that is out of date has not seen the latest changes.</p><Btn kind="primary" testid="run-reviews" why={why} onClick={() => launch('review', { kinds: REVIEWS.map((r) => r.key).filter((k) => on.includes(k)), fresh: true }, on.length === 1 ? `Review: ${label(on[0])}` : `Run ${on.length} reviews`)}>Run {on.length === REVIEWS.length ? `all ${REVIEWS.length}` : on.length || ''} {on.length === 1 ? 'review' : 'reviews'}</Btn></div>
      <ul className="runs">{REVIEWS.map((r) => {
        const run = s.review.runs.filter((x) => x.review === r.key).at(-1);
        const cur = s.derived.currentReviews.includes(r.key);
        return <li key={r.key}><Check checked={on.includes(r.key)} onChange={(v) => setOn(v ? [...on, r.key] : on.filter((x) => x !== r.key))}><strong>{r.label}</strong> <span className="muted">{r.about}</span></Check><div><Tag tone={cur ? 'green' : run ? 'amber' : 'ink'}>{cur ? 'Up to date' : run ? 'Out of date' : 'Not run'}</Tag>{run && <><span className="hint"> {when(run.at)}</span><p>{run.summary}</p></>}</div></li>;
      })}</ul>
    </div>
  );
}

function Findings() {
  const s = useSnap();
  const focus = use((x) => x.focus.finding);
  const [show, setShow] = useState<'open' | 'revised' | 'dismissed' | 'all'>(focus ? 'all' : 'open');
  const [kind, setKind] = useState('');
  const list = s.review.findings.filter((f) => (show === 'all' || f.status === show) && (!kind || f.review === kind)).sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  const [sel, setSel] = useState(focus ?? '');
  const at = list.find((f) => f.id === sel) ?? list[0];
  if (!s.review.findings.length) return <Empty title={s.review.runs.length ? 'The reviews found nothing to report' : 'No review has been run'}>{s.review.runs.length ? 'That is not proof that nothing is wrong. Read it through yourself as well.' : 'Run the reviews once every scene is written.'}</Empty>;
  return (
    <div className="panes two">
      <div className="pane list">
        <div className="filters">
          <select aria-label="Status" value={show} onChange={(e) => setShow(e.target.value as typeof show)}><option value="open">Open</option><option value="revised">Revised</option><option value="dismissed">Set aside</option><option value="all">All</option></select>
          <select aria-label="Review" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Every review</option>{REVIEWS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select>
        </div>
        {list.map((f) => <button key={f.id} type="button" className="item" aria-current={f.id === at?.id} onClick={() => setSel(f.id)}><strong>{f.title}</strong><span className="row"><Tag tone={SEV[f.severity][0]}>{SEV[f.severity][1]}</Tag><span className="hint">{label(f.review)}, {f.scenes.join(', ')}</span></span></button>)}
        {!list.length && <p className="muted">No findings here.</p>}
      </div>
      <div className="pane detail">{at && <One key={at.id} f={at} />}</div>
    </div>
  );
}

export function SceneLinks({ ids }: { ids: string[] }) {
  return <span className="row">{ids.map((x) => <button key={x} type="button" className="link" onClick={() => go('script', { scene: x })}>{x}</button>)}</span>;
}

function One({ f }: { f: Finding }) {
  const s = useSnap();
  const busy = busyWhy(s);
  const id = s.meta.id;
  const prop = s.review.proposals.find((p) => p.findingId === f.id && p.status === 'proposed');
  const cited = [...new Set(f.evidence.map((e) => e.sceneId))].map((x) => ({ x, d: s.drafts.find((d) => d.sceneId === x), q: f.evidence.find((e) => e.sceneId === x)! })).filter((c) => c.d);
  return (
    <>
      <h2>{f.title}</h2>
      <div className="row"><Tag tone={SEV[f.severity][0]}>{SEV[f.severity][1]}</Tag><Tag>{label(f.review)}</Tag>{f.status === 'revised' && <Tag tone="blue">Revised</Tag>}{f.status === 'dismissed' && <Tag>Set aside</Tag>}<span className="hint">{f.id}</span></div>
      <p className="lead">{f.problem}</p>
      <dl><Row k="Why it matters">{f.impact}</Row><Row k="Suggested correction">{f.correction}</Row><Row k="Found in"><SceneLinks ids={f.scenes} /></Row><Row k="A correction also touches">{f.affected.length > 0 && <SceneLinks ids={f.affected} />}</Row><Row k="Note">{f.statusNote}</Row></dl>
      <div className="row decide">
        {f.status !== 'dismissed' && (prop ? <p className="muted">A correction is waiting under Proposed revisions.</p> : <Btn kind="primary" why={busy ?? (!f.scenes.length ? 'This finding is not tied to a scene. Correct it by hand.' : undefined)} onClick={async () => { const t = await question({ title: 'Propose a correction', body: `Only ${f.scenes.join(', ')} ${f.scenes.length === 1 ? 'is' : 'are'} rewritten. You compare the result before accepting it.`, input: { label: 'Instruction', value: f.correction, long: true, required: true }, confirm: 'Continue' }); if (t) await launch('revise', { findingId: f.id, scenes: f.scenes, instruction: t, fresh: true }, `Correct ${f.id}`); }}>Propose a correction</Btn>)}
        {f.scenes[0] && <Btn onClick={() => go('script', { scene: f.scenes[0] })}>Correct by hand</Btn>}
        {f.status === 'open' ? <Btn why={busy} onClick={async () => { const strict = f.severity === 'blocker' || f.severity === 'major'; const n = await question({ title: 'Set this finding aside?', body: 'It is listed with your reason in the report of outstanding issues.', input: { label: strict ? 'Why it can stand' : 'Reason (optional)', required: strict, long: true }, confirm: 'Set aside' }); if (n !== null) await act(() => engine.setFinding(id, f.id, 'dismissed', n)); }}>Set aside</Btn> : <Btn why={busy} onClick={() => act(() => engine.setFinding(id, f.id, 'open', ''))}>Reopen</Btn>}
      </div>
      {cited.length > 0 && <h3>On the page</h3>}
      {cited.map(({ x, d, q }) => <section key={x}><p className="row"><strong>{x}</strong>{!q.verified && <Tag tone="amber" title="The app could not find these words in the scene.">Quotation not found</Tag>}</p><div className="paper mini"><ScriptPage elements={now(d!).elements} mark={q.quote} /></div></section>)}
    </>
  );
}

function Revisions() {
  const s = useSnap();
  const [all, setAll] = useState(false);
  const list = s.review.proposals.filter((p) => !p.agent && (all || p.status === 'proposed')).slice().reverse();
  return (
    <div className="pad scroll">
      <Check checked={all} onChange={setAll}>Show earlier decisions too</Check>
      {!list.length && <Empty title="No revision is waiting">Ask for one from a finding, or from a scene in the screenplay.</Empty>}
      {list.map((p) => <Proposal key={p.id} p={p} />)}
    </div>
  );
}
const PSTATE = { proposed: 'Waiting for you', accepted: 'Accepted', rejected: 'Turned down', stale: 'Out of date' };
export function Proposal({ p }: { p: RevisionProposal }) {
  const s = useSnap();
  const busy = busyWhy(s);
  const id = s.meta.id;
  return (
    <article className="proposal">
      <div className="row between"><h2>{p.findingId ? `${p.findingId}: ${s.review.findings.find((f) => f.id === p.findingId)?.title ?? ''}` : p.issues?.length ? p.issues.map((i) => s.agents.issues.find((x) => x.id === i)?.title ?? i).join('; ') : 'Revision you asked for'}</h2><Tag tone={p.status === 'accepted' ? 'green' : p.status === 'proposed' ? 'blue' : 'ink'}>{PSTATE[p.status]}</Tag></div>
      {p.agent && <p className="hint">{p.id} by the {agentName(p.agent)}, from {p.revision}{p.automatic ? '. Applied inside the approved plan' : ''}</p>}
      {!p.automatic && <p className="muted">{p.instruction}</p>}
      {!!p.changesApproved?.length && <div className="callout amber"><strong>This would change something you approved.</strong><ul>{p.changesApproved.map((c) => <li key={c.what}>{c.what} {c.why}</li>)}</ul></div>}
      {p.affected.length > 0 && <p>Also check after this change: <SceneLinks ids={p.affected} /></p>}
      {p.scenes.map((x) => { const base = s.drafts.find((d) => d.sceneId === x.sceneId)?.versions.find((v) => v.v === x.baseVersion); return <section key={x.sceneId}><h3>{x.sceneId}</h3><p>{x.changeNote}</p><SideBySide before={base?.elements ?? []} after={x.elements} names={[`Before, version ${x.baseVersion}`, p.status === 'accepted' ? 'After' : 'Proposed']} /></section>; })}
      {p.status === 'proposed' && <div className="row"><Btn kind="primary" why={busy} testid="accept" onClick={() => act(() => engine.acceptRevision(id, p.id), 'Accepted as a new version')}>Accept</Btn><Btn why={busy} testid="reject" onClick={async () => { const n = p.agent && p.issues?.length ? await question({ title: 'Turn this change down?', body: 'The scene stays as it is. The agents are told your reason.', input: { label: 'Why', long: true, required: true }, confirm: 'Turn down' }) : ''; if (n !== null) await act(() => engine.rejectRevision(id, p.id, n)); }}>Turn down</Btn></div>}
    </article>
  );
}

function Ledger() {
  const s = useSnap();
  const rows = (s.approvedPlan?.scenes ?? []).flatMap((x) => { const d = s.drafts.find((y) => y.sceneId === x.id); return d ? [{ x, d }] : []; });
  if (!rows.length) return <Empty title="Nothing recorded yet">Each scene records time passing, injuries, possessions, places, relationships and who learns what. Later scenes are written from that record.</Empty>;
  const out = rows.filter((r) => r.d.notesFromVersion !== r.d.current).map((r) => r.x.id);
  return (
    <div className="pad scroll">
      {out.length > 0 && <div className="callout amber row between"><p>{out.join(', ')} changed after these notes were made.</p><Btn small why={busyWhy(s)} onClick={() => launch('continuity', { scenes: out, fresh: true })}>Update the notes</Btn></div>}
      <table>
        <thead><tr><th>Scene</th><th>Time</th><th>What changes</th><th>Who learns what</th><th>Planted</th><th>Paid off</th></tr></thead>
        <tbody>{rows.map(({ x, d }) => <tr key={x.id}><td><button type="button" className="link" onClick={() => go('script', { scene: x.id, tab: 'continuity' })}>{x.id}</button><br /><span className="muted">{now(d).elements[0]?.text}</span></td><td>{d.continuity.timeElapsed}</td><td>{d.continuity.changes.map((c, i) => <p key={i}><strong>{c.subject}</strong> {c.change}</p>)}</td><td>{d.continuity.knowledge.map((c, i) => <p key={i}><strong>{c.who}</strong> {c.knows}</p>)}</td><td>{d.continuity.planted.map((c, i) => <p key={i}>{c}</p>)}</td><td>{d.continuity.paidOff.map((c, i) => <p key={i}>{c}</p>)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
