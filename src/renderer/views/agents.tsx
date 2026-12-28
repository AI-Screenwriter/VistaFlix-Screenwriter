import { useEffect, useState } from 'react';
import { AGENTS, agentName, agentShort, areaLabel, DECISION_LABEL, ENTRY_LABEL, GROUND_LABEL, ISSUE_STATUS_LABEL, PROPOSAL_LABEL, raisedBy, SEVERITY_LABEL, unsettled } from '../../shared/agents';
import { ARTIFACT_LABEL, CHECKS, TREATMENT_LABEL } from '../../shared/labels';
import { affirms } from '../../shared/approval';
import type { AgentIssue, AgentKey, AgentLimits, AgentQuestion, AgentReview, ArtifactKey, ArtifactReview, ProjectSnapshot } from '../../shared/types';
import { Matrix } from '../council';
import { ScriptPage, now } from '../script';
import { act, busyWhy, engine, go, isBusy, launch, markUnsaved, question, runLocal, use, useSnap } from '../store';
import { BasisTag, Btn, Check, count, Empty, Head, money, Pick, plural, Refs, Row, Tabs, Tag, Text, when } from '../ui';
import { Proposal, SceneLinks } from './review';

type Tab = 'panel' | 'meetings' | 'issues' | 'decisions' | 'changes' | 'findings' | 'limits';
type Tone = 'ink' | 'blue' | 'amber' | 'red' | 'green';
const SEV: Record<AgentIssue['severity'], Tone> = { critical: 'red', major: 'red', minor: 'amber', note: 'ink' };
const DEC: Record<string, Tone> = { approved: 'green', acceptable: 'green', supports: 'green', revision: 'red', 'needs-input': 'amber' };
const STAT: Record<AgentIssue['status'], Tone> = { open: 'red', revised: 'blue', resolved: 'green', withdrawn: 'ink', waiting: 'amber', decided: 'blue', 'set-aside': 'ink', later: 'ink', reserved: 'ink' };
const PANEL_JOBS = ['prepare', 'council', 'plan', 'bible', 'design', 'guide', 'rework', 'read', 'crosscheck', 'research', 'draft', 'study', 'agents', 'agentReview', 'agentRevise'];
const PARTS = ['reading', 'bible', 'plan', 'design', 'guide'] as ArtifactKey[];
const about = (k?: ArtifactKey) => (k ? ARTIFACT_LABEL[k] : 'Screenplay');

/** Opens the thing an agent spoke about, on the page where it lives. */
function openItem(s: ProjectSnapshot, k: ArtifactKey, id: string) {
  if (k === 'reading') return go('readings', { interpretation: id });
  if (k === 'bible') return go('bible', { entry: id });
  if (k === 'plan') return go('plan', { item: id });
  if (k === 'guide') return go('guide', { scene: id.replace(/^EG-/, '') });
  const look = s.design?.looks.find((l) => l.id === id);
  return go('design', look ? { tab: 'scenes', scene: look.scene } : s.design?.outfits.some((o) => o.id === id) ? { outfit: id } : { character: id });
}
const Items = ({ k, ids }: { k: ArtifactKey; ids: string[] }) => { const s = useSnap(); return <span className="row">{ids.map((x) => <button key={x} type="button" className="link" onClick={() => openItem(s, k, x)}>{x}</button>)}</span>; };

const openDecisions = (s: ProjectSnapshot) => s.agents.questions.filter((q) => !q.answer);
const waitingChanges = (s: ProjectSnapshot) => s.review.proposals.filter((p) => p.agent && p.status === 'proposed');
const stage = (s: ProjectSnapshot, k: string) => s.status.stages.find((x) => x.key === k)!;

/** Why the agents cannot review the screenplay yet, in the user's terms. */
function reviewWhy(s: ProjectSnapshot) {
  if (stage(s, 'agents').state !== 'locked') return undefined;
  return s.derived.behindPlan.length ? 'Some scenes no longer match the approved plan. Write them again or confirm that they fit.' : stage(s, 'plan').state !== 'done' && s.drafts.length ? 'The plan changed and has to be approved first.' : 'Every scene has to be written before the agents can review the screenplay.';
}

export function AgentsView() {
  const s = useSnap();
  const focus = use((x) => x.focus);
  const decisions = openDecisions(s).length;
  const changes = waitingChanges(s).length;
  const issues = s.agents.issues.filter(unsettled).length;
  const [tab, setTab] = useState<Tab>((focus.tab as Tab) ?? (decisions ? 'decisions' : 'panel'));
  const running = isBusy(s) && PANEL_JOBS.includes(s.job!.kind);
  const early = !s.agents.studiedAt;
  const run = s.agents.runs.at(-1);
  const c = s.consensus;
  const studyWhy = busyWhy(s) ?? (stage(s, 'study').state === 'locked' ? 'The whole text has to be read and cross-checked first.' : undefined);
  const waits = openDecisions(s).filter((q) => q.stage === 'review').length + changes;
  const why = busyWhy(s) ?? reviewWhy(s) ?? (c.approved ? `${c.label}, ${c.revision}. They review again when the screenplay or a decision changes.` : waits ? `${plural(waits, 'decision')} for you first. The agents cannot go on without ${waits === 1 ? 'it' : 'them'}.` : undefined);
  return (
    <>
      <Head title="Editorial council" note="Six separate roles review each part of the work. It goes on when at least four approve the same revision and no proven serious defect is open.">
        <Btn why={busyWhy(s) ?? (!s.agents.studies.length ? 'The agents have not worked on this project yet.' : undefined)} testid="export-agents" onClick={async () => { await go('export'); await runLocal('export', { script: s.drafts.length ? ['pdf', 'fdx'] : [], reports: ['agents', 'decisions', 'issues'], sourceMap: false, sceneNumbers: false, writer: '', contact: '' }); }}>Export draft and reports</Btn>
        {early && !s.bible
          ? <Btn kind="primary" testid="run-study" why={studyWhy} onClick={() => launch('study')}>{s.agents.studies.length ? 'Finish first findings' : 'Start first findings'}</Btn>
          : <Btn kind="primary" testid="run-agents" why={why} onClick={() => launch('agents')}>{run?.status === 'running' ? 'Carry on' : s.agents.reviews.length ? 'Review the screenplay again' : 'Review the screenplay'}</Btn>}
      </Head>
      <Tabs<Tab> label="Editorial council" value={tab} onChange={setTab} tabs={[
        { key: 'panel', label: 'Agreement' }, { key: 'meetings', label: 'Meetings' }, { key: 'issues', label: 'Review ledger', count: issues }, { key: 'decisions', label: 'Decisions', count: decisions }, { key: 'changes', label: 'Scene changes', count: changes }, { key: 'findings', label: 'First findings' }, { key: 'limits', label: 'Limits and cost' },
      ]} />
      {tab === 'panel' ? <Panel running={running} show={setTab} /> : tab === 'meetings' ? <Meetings first={focus.item} /> : tab === 'issues' ? <Issues /> : tab === 'decisions' ? <Decisions /> : tab === 'changes' ? <Changes /> : tab === 'findings' ? <Findings why={studyWhy} /> : <Limits key={JSON.stringify(s.agents.limits)} />}
    </>
  );
}

// ---------- Agreement ----------

function status(s: ProjectSnapshot, k: AgentKey, running: boolean): { text: string; tone: Tone; busy?: boolean } {
  const j = s.job;
  if (running && j!.agent === k) {
    const o = j!.operation;
    return { text: o.startsWith('Independent first') ? 'Studying the book' : o.startsWith('Correcting') ? o : /review/i.test(o) ? 'Reviewing' : o || 'Working', tone: 'blue', busy: true };
  }
  if (j?.status === 'failed' && j.agent === k && PANEL_JOBS.includes(j.kind)) return { text: 'Stopped by a problem', tone: 'red' };
  const all = s.agents.reviews.filter((r) => r.agent === k);
  const cur = s.consensus.revision && all.find((r) => r.revision === s.consensus.revision && !r.superseded);
  if (cur) return { text: DECISION_LABEL[cur.decision], tone: DEC[cur.decision] };
  if (running && (['agents', 'prepare', 'council'].includes(j!.kind) || (j!.kind === 'study' && !s.agents.studies.some((x) => x.agent === k)))) return { text: 'Waiting its turn', tone: 'ink' };
  if (all.length) return { text: `Last read ${all.at(-1)!.revision}, out of date`, tone: 'amber' };
  if (s.agents.studies.some((x) => x.agent === k)) return { text: s.drafts.length ? 'Has not reviewed the screenplay' : 'First findings are in', tone: 'ink' };
  return { text: 'Not started', tone: 'ink' };
}

/** The steps of the whole work, each with where it really stands. */
function steps(s: ProjectSnapshot) {
  const st = (k: string) => stage(s, k).state;
  const a = s.agents;
  const team = (k: ArtifactKey, t: string) => { const x = s.councils[k]; return { t, d: x.approved || x.byUser ? `${x.label}${x.revision ? `, ${x.revision}` : ''}` : x.revision ? `${x.approvals.length} of 6 approve ${x.revision}` : 'Not reviewed yet', s: ['source', 'user', 'limit'].includes(x.state) ? 'attention' : done(x.approved || x.purpose === 'final', !!x.reviewed.length) }; };
  const done = (x: boolean, part = false) => (x ? 'done' : part ? 'partial' : 'ready');
  const seen = a.reviews.length > 0;
  const fixes = s.review.proposals.filter((p) => p.agent && p.status === 'accepted').length;
  const rounds = new Set(a.reviews.map((r) => r.revision)).size;
  return [
    { t: 'Text and records checked', d: stage(s, 'reading').detail, s: done(st('source') === 'done' && ['done', 'attention'].includes(st('reading'))) },
    { t: 'Six separate studies', d: `${a.studies.length} of 6`, s: done(a.studies.length === 6, a.studies.length > 0) },
    team('reading', 'Interpretation agreed'), team('bible', 'Story bible agreed'), ...(s.handoffs.mandate ? [team('mandate', 'Creative mandate agreed'), team('outline', 'Story outline agreed'), team('beats', 'Beat sheet agreed'), team('treatment', 'Visual treatment agreed')] : []), team('plan', 'Adaptation plan agreed'),
    { t: 'Scenes written from the approved plan', d: stage(s, 'draft').detail, s: done(st('draft') === 'done', s.drafts.length > 0) },
    { t: 'All six review the same screenplay', d: s.consensus.revision ? `${s.consensus.reviewed.length} of 6 on ${s.consensus.revision}` : seen ? 'Has to be done again' : 'Not yet', s: done(s.consensus.reviewed.length === 6, seen) },
    { t: 'Corrections and new reviews', d: `${plural(fixes, 'correction')}, ${plural(rounds, 'revision')} reviewed`, s: s.consensus.approved ? 'done' : openDecisions(s).length || waitingChanges(s).length ? 'attention' : done(false, seen) },
    { t: 'Agreement on one screenplay', d: s.consensus.approved ? `${s.consensus.label}, ${s.consensus.revision}` : 'Not reached', s: done(s.consensus.approved) },
    team('design', 'Characters, wardrobe and lookbook agreed'), team('guide', 'Editor Guide agreed'),
  ] as { t: string; d: string; s: string }[];
}

function Panel({ running, show }: { running: boolean; show(t: Tab): void }) {
  const s = useSnap();
  const c = s.consensus;
  const run = s.agents.runs.at(-1);
  const [open, setOpen] = useState<AgentKey | null>(null);
  const busy = busyWhy(s);
  const locked = reviewWhy(s);
  const left = s.agents.issues.filter((i) => i.status === 'open' || i.status === 'later').length;
  return (
    <div className="pad scroll">
      <section className={`verdict ${c.approved ? 'yes' : ''}`} aria-live="polite" data-testid="consensus" data-approved={c.approved}>
        <div>
          <h2>{c.approved ? `Screenplay revision ${c.revision}: ${c.label}` : running ? 'The agents are at work' : c.revision ? `${c.approvals.length} of 6 approve screenplay revision ${c.revision}` : s.agents.reviews.length ? 'No agreement on the present screenplay' : 'The screenplay has not been reviewed'}</h2>
          {c.approved ? <p>No critical or major issue is open and your decisions were respected. That is an editorial check, not proof that the screenplay is perfect.{left > 0 && ` ${plural(left, 'smaller point')} stay${left === 1 ? 's' : ''} on record.`}</p> : <ul>{c.why.map((w) => <li key={w}>{w}</li>)}</ul>}
          {!running && !c.approved && run?.outcome && <p><strong>{run.outcome.text}</strong> {run.outcome.next}</p>}
        </div>
        <div className="row">
          {!c.approved && left > 0 && <Btn small onClick={() => show('issues')}>See the issues</Btn>}
          {openDecisions(s).length > 0 && <Btn small kind="primary" onClick={() => show('decisions')}>Decide</Btn>}
          {waitingChanges(s).length > 0 && <Btn small kind="primary" onClick={() => show('changes')}>Compare the changes</Btn>}
          {c.approved && <Btn small onClick={() => go('export')}>Export {c.revision}</Btn>}
        </div>
      </section>
      <h2>Who approves what</h2>
      <Matrix />
      <p className="hint">Each mark comes from a recorded review of the revision named above it. Choose a heading to read the meetings.</p>
      <h2>The six agents</h2>
      <ul className="agents">
        {AGENTS.map((a) => {
          const st = status(s, a.key, running);
          const cur = c.revision ? s.agents.reviews.find((r) => r.agent === a.key && r.revision === c.revision && !r.superseded) : undefined;
          const mine = s.agents.issues.filter((i) => raisedBy(i).includes(a.key));
          const use = s.agentUse[a.key];
          return (
            <li key={a.key} className={st.busy ? 'busy' : ''} data-testid={`agent-${a.key}`} data-status={st.text}>
              <button type="button" className="agent" aria-expanded={open === a.key} onClick={() => setOpen(open === a.key ? null : a.key)}>
                <strong>{a.name}</strong>
                <span className="muted">{a.about}</span>
              </button>
              <div className="agent-foot">
                <span><Tag tone={st.tone}>{st.text}</Tag>{cur && <span className="hint"> {cur.revision}</span>}</span>
                <span className="hint">{plural(mine.filter((i) => unsettled(i)).length, 'open issue')}{use ? `, ${s.usage.unknownCost ? plural(use.calls, 'request') : money(use.cost)}` : ''}</span>
              </div>
            </li>
          );
        })}
      </ul>
      {open && <Reviews agent={open} why={busy ?? locked} />}
      {!open && <p className="hint">Choose an agent to read its latest review.</p>}
      <h2>The shared workflow</h2>
      <ol className="flow">{steps(s).map((x) => <li key={x.t}><i className={`dot ${x.s}`} role="img" aria-label={{ done: 'done', partial: 'partly done', ready: 'not done yet', attention: 'needs you' }[x.s]} /><span>{x.t}</span><span className="muted">{x.d}</span></li>)}</ol>
    </div>
  );
}

function Reviews({ agent, why }: { agent: AgentKey; why?: string }) {
  const s = useSnap();
  const all = s.agents.reviews.filter((r) => r.agent === agent).slice().reverse();
  const [at, setAt] = useState(0);
  const r = all[at];
  const seen = s.consensus.reviewed.includes(agent);
  return (
    <section className="agent-review">
      <div className="row between">
        <h2>{agentName(agent)}</h2>
        <div className="row">
          {all.length > 1 && <select aria-label="Revision" value={at} onChange={(e) => setAt(Number(e.target.value))}>{all.map((x, i) => <option key={i} value={i}>{x.revision}, {DECISION_LABEL[x.decision]}</option>)}</select>}
          <Btn small testid="run-one" why={why ?? (seen ? `It has already reviewed ${s.consensus.revision}. It reviews again when the screenplay or a decision changes. To ask it again about the same text, use Progress and recovery.` : undefined)} onClick={() => launch('agentReview', { agent }, `Review by ${agentShort(agent)} alone`)}>Review with this agent only</Btn>
        </div>
      </div>
      {!r ? <p className="muted">It has not reviewed the screenplay.</p> : (
        <>
          <p className="row"><Tag tone={DEC[r.decision]}>{DECISION_LABEL[r.decision]}</Tag><span className="hint">{r.revision}, {when(r.at)}</span></p>
          {r.overruled && <p className="callout amber">{r.overruled}</p>}
          {r.superseded && <p className="callout amber">No longer counted. {r.superseded}</p>}
          {r.dissent && <p className="callout">{r.dissent}</p>}
          <p className="lead">{r.summary}</p>
          {r.checked && <p><strong>Checked against its own field:</strong> {r.checked}</p>}
          {r.scope && <p className="callout">It read the whole of {r.revision} and judged {r.scope.scenes.join(', ')} again. Its judgment of {r.scope.kept.join(', ')} was kept from {r.scope.base}, because nothing in or behind {r.scope.kept.length === 1 ? 'that scene' : 'those scenes'} had changed. What had changed: {r.scope.why.join(' ')}</p>}
          <table className="areas"><tbody>{r.areas.map((x) => <tr key={x.area}><td>{areaLabel(x.area)}</td><td><Tag tone={x.works ? 'green' : 'amber'}>{x.works ? 'Works' : 'Not yet'}</Tag></td><td>{x.note}{x.from && <span className="hint"> Kept from {x.from}.</span>}</td></tr>)}</tbody></table>
          {r.issues.length > 0 && <ul className="plain">{r.issues.map((x) => { const i = s.agents.issues.find((y) => y.id === x)!; return <li key={x}><button type="button" className="link" onClick={() => go('agents', { tab: 'issues', finding: x })}>{x} {i.title}</button> <span className="hint">{ISSUE_STATUS_LABEL[i.status]}</span></li>; })}</ul>}
        </>
      )}
    </section>
  );
}

// ---------- Meetings ----------

/** What was said each time the council looked at one part of the work. Only recorded reviews are shown. */
function Meetings({ first }: { first?: string }) {
  const s = useSnap();
  const [part, setPart] = useState<ArtifactKey | 'script'>((first as ArtifactKey) ?? 'script');
  const a = s.agents;
  const script = part === 'script';
  const revs = (script ? a.revisions : a.artifactRevisions.filter((r) => r.artifact === part)).slice().reverse();
  const reviews: (AgentReview | ArtifactReview)[] = script ? a.reviews : a.artifactReviews.filter((r) => r.artifact === part);
  const met = revs.filter((r) => reviews.some((x) => x.revision === r.id));
  const [sel, setSel] = useState('');
  const at = met.find((r) => r.id === sel) ?? met[0];
  const present = script ? s.consensus.revision : s.councils[part].revision;
  const all = [...PARTS.slice(0, 4), 'script', 'guide'] as (ArtifactKey | 'script')[];
  const n = (id: string) => { const x = reviews.filter((r) => r.revision === id && !r.superseded); return `${x.filter((r) => affirms(r.decision)).length} of 6 approve`; };
  return (
    <div className="panes two">
      <div className="pane list">
        <div className="filters"><select aria-label="Part of the work" data-testid="meeting-part" value={part} onChange={(e) => { setPart(e.target.value as ArtifactKey); setSel(''); }}>{all.map((k) => <option key={k} value={k}>{about(k === 'script' ? undefined : k)}</option>)}</select></div>
        {met.map((r) => <button key={r.id} type="button" className="item" aria-current={r.id === at?.id} data-testid={`meeting-${r.id}`} onClick={() => setSel(r.id)}><strong>Revision {r.id}</strong><span>{n(r.id)}{r.id === present ? ', the present one' : ''}</span><span className="hint">{when(r.at)}</span></button>)}
        {!met.length && <p className="muted">No review of this part has been recorded.</p>}
      </div>
      <div className="pane detail" data-testid="meeting">
        {!at ? <p className="muted">When the agents review the {about(script ? undefined : part).toLowerCase()}, what each of them said is kept here.</p> : (
          <>
            <h2>{about(script ? undefined : part)}, revision {at.id}</h2>
            <p className="hint">{when(at.at)}. {at.why}</p>
            {AGENTS.map((g) => reviews.filter((r) => r.agent === g.key && r.revision === at.id).slice().reverse().map((r, i) => <Said key={g.key + i} r={r} />))}
          </>
        )}
      </div>
    </div>
  );
}

function Said({ r }: { r: AgentReview | ArtifactReview }) {
  const s = useSnap();
  const art = 'artifact' in r ? r : null;
  const scr = 'artifact' in r ? null : r;
  const no = art?.verdicts.filter((v) => !v.agrees) ?? [];
  return (
    <section className="said">
      <div className="row"><strong>{agentName(r.agent)}</strong><Tag tone={DEC[r.decision]}>{DECISION_LABEL[r.decision]}</Tag><span className="hint">{when(r.at)}</span></div>
      {r.overruled && <p className="callout amber">{r.overruled}</p>}
      {r.superseded && <p className="callout amber">No longer counted. {r.superseded}</p>}
      {r.dissent && <p className="callout">{r.dissent}</p>}
      <p>{r.summary}</p>
      {r.checked && <p><strong>Checked against its own field:</strong> {r.checked}</p>}
      {no.map((v) => <p key={v.item} className="callout amber"><strong>Objects to <Items k={art!.artifact} ids={[v.item]} /></strong> {v.note}</p>)}
      {r.issues.length > 0 && <ul className="plain">{r.issues.map((x) => { const i = s.agents.issues.find((y) => y.id === x); return i && <li key={x}><button type="button" className="link" onClick={() => go('agents', { tab: 'issues', finding: x })}>{x} {i.title}</button> <span className="hint">{ISSUE_STATUS_LABEL[i.status]}</span></li>; })}</ul>}
      <details><summary>What it checked</summary>
        {art?.scope && <p className="hint">It judged {plural(art.scope.items.length, 'changed item')} again. The rest was kept from {art.scope.base}, because nothing in or behind it had changed.</p>}
        <table className="areas"><tbody>
          {art?.checks.map((c) => <tr key={c.check}><td>{CHECKS[art.artifact].find((x) => x.key === c.check)?.label ?? c.check}</td><td><Tag tone={c.holds ? 'green' : 'amber'}>{c.holds ? 'Holds' : 'Not yet'}</Tag></td><td>{c.note}{c.from && <span className="hint"> Kept from {c.from}.</span>}</td></tr>)}
          {scr?.areas.map((x) => <tr key={x.area}><td>{areaLabel(x.area)}</td><td><Tag tone={x.works ? 'green' : 'amber'}>{x.works ? 'Works' : 'Not yet'}</Tag></td><td>{x.note}{x.from && <span className="hint"> Kept from {x.from}.</span>}</td></tr>)}
        </tbody></table>
        {art && art.verdicts.length > 0 && <table className="areas"><tbody>{art.verdicts.map((v) => <tr key={v.item}><td><Items k={art.artifact} ids={[v.item]} /></td><td><Tag tone={v.agrees ? 'green' : 'red'}>{v.agrees ? 'Agrees' : 'Objects'}</Tag></td><td>{v.note}{v.from && <span className="hint"> Kept from {v.from}.</span>}</td></tr>)}</tbody></table>}
      </details>
    </section>
  );
}

// ---------- Issues ----------

const RANK = { critical: 0, major: 1, minor: 2, note: 3 };
function Issues() {
  const s = useSnap();
  const focus = use((x) => x.focus.finding);
  const [show, setShow] = useState<'open' | 'later' | 'done' | 'all'>(focus ? 'all' : 'open');
  const [who, setWho] = useState('');
  const [part, setPart] = useState('');
  const want = (i: AgentIssue) => show === 'all' || (show === 'open' ? unsettled(i) : show === 'later' ? i.status === 'later' : !unsettled(i) && i.status !== 'later');
  const list = s.agents.issues.filter((i) => want(i) && (!part || (i.artifact ?? 'script') === part) && (!who || raisedBy(i).includes(who as AgentKey))).sort((a, b) => RANK[a.severity] - RANK[b.severity]);
  const [sel, setSel] = useState(focus ?? '');
  const at = list.find((i) => i.id === sel) ?? list[0];
  if (!s.agents.issues.length) return <Empty title={s.agents.reviews.length ? 'No agent has raised an issue' : 'No review yet'}>{s.agents.reviews.length ? 'That is not proof that nothing is wrong. Read the screenplay yourself as well.' : 'What the agents object to is listed here, with the scene and the passage.'}</Empty>;
  return (
    <div className="panes two">
      <div className="pane list">
        <div className="filters">
          <select aria-label="Status" value={show} onChange={(e) => setShow(e.target.value as typeof show)}><option value="open">Not settled</option><option value="later">Needs later source</option><option value="done">Settled</option><option value="all">All</option></select>
          <select aria-label="Agent" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Every agent</option>{AGENTS.map((a) => <option key={a.key} value={a.key}>{a.short}</option>)}</select>
          <select aria-label="Part of the work" value={part} onChange={(e) => setPart(e.target.value)}><option value="">Every part</option><option value="script">Screenplay</option>{PARTS.map((k) => <option key={k} value={k}>{ARTIFACT_LABEL[k]}</option>)}</select>
        </div>
        {list.map((i) => <button key={i.id} type="button" className="item" aria-current={i.id === at?.id} onClick={() => setSel(i.id)}><strong>{i.title}</strong><span className="row"><Tag tone={SEV[i.severity]}>{SEVERITY_LABEL[i.severity]}</Tag><span className="hint">{i.id}, {raisedBy(i).map(agentShort).join(' and ')}, {i.artifact ? ARTIFACT_LABEL[i.artifact].toLowerCase() : i.scenes.join(', ') || 'no scene'}</span></span></button>)}
        {!list.length && <p className="muted">None here.</p>}
      </div>
      <div className="pane detail">{at && <Issue key={at.id} i={at} />}</div>
    </div>
  );
}

function Issue({ i }: { i: AgentIssue }) {
  const s = useSnap();
  const busy = busyWhy(s);
  const closed = ['resolved', 'withdrawn', 'set-aside', 'later'].includes(i.status);
  const by = (h: AgentIssue['history'][number]) => (h.by === 'user' ? 'You' : h.by === 'app' ? 'App' : agentShort(h.by));
  return (
    <>
      <h2>{i.title}</h2>
      <div className="row"><Tag tone={SEV[i.severity]}>{SEVERITY_LABEL[i.severity]}</Tag><Tag tone={STAT[i.status]}>{ISSUE_STATUS_LABEL[i.status]}</Tag><Tag>{i.artifact ? ARTIFACT_LABEL[i.artifact] : areaLabel(i.area)}</Tag><span className="hint">{i.id}, raised by {agentName(i.agent)} on {i.revision}</span></div>
      {i.also && <p className="hint">{i.also.map(agentName).join(' and ')} raised the same concern separately. It counts as solved only when each of them confirms it.</p>}
      {i.resolution && <p className="callout green" data-testid="resolution"><strong>Settled on {i.resolution.revision} by {i.resolution.by === 'user' ? 'you' : i.resolution.by === 'app' ? 'the app' : agentShort(i.resolution.by)}.</strong> {i.resolution.text} It is not raised again without new evidence.</p>}
      {i.reopened?.map((r) => <p key={r.at} className="callout amber"><strong>Reopened on {r.revision} by {agentShort(r.by)}: {GROUND_LABEL[r.ground].toLowerCase()}.</strong> {r.changed}</p>)}
      <p className="lead">{i.problem}</p>
      <dl><Row k="Effect">{i.effect}</Row><Row k="Suggested correction">{i.correction}</Row><Row k="About">{i.artifact && !!i.entries?.length && <Items k={i.artifact} ids={i.entries} />}</Row><Row k="Found in">{i.scenes.length > 0 && <SceneLinks ids={i.scenes} />}</Row><Row k="A correction also touches">{i.affected.length > 0 && <SceneLinks ids={i.affected} />}</Row></dl>
      <div className="row decide">
        {i.artifact ? <Btn kind="primary" testid="ask-fix" why={busy ?? (i.status === 'waiting' ? 'This is waiting for your decision.' : closed ? 'This is settled.' : undefined)} onClick={async () => { const t = await question({ title: 'Ask for a correction', body: `The agent that answers for the ${ARTIFACT_LABEL[i.artifact!].toLowerCase()} corrects only what this touches. Then the six review what changed.`, input: { label: 'Instruction', value: i.correction, long: true, required: true }, confirm: 'Continue' }); if (!t) return; if (i.entries?.length && !(await act(() => engine.reconsider(s.meta.id, i.artifact!, i.entries![0], `${i.id}: ${t}`)))) return; await launch('council', { artifact: i.artifact }, `${ARTIFACT_LABEL[i.artifact!]}: correct ${i.id}`); }}>Ask for a correction</Btn> : <Btn kind="primary" testid="ask-fix" why={busy ?? (i.status === 'waiting' ? 'This is waiting for your decision.' : closed ? 'This is settled.' : !i.scenes.length ? 'It is not tied to a scene.' : undefined)} onClick={async () => { const t = await question({ title: 'Ask for a targeted revision', body: `Only ${i.scenes.join(', ')} and scenes the correction truly touches may change. You compare the result before accepting it.`, input: { label: 'Instruction', value: i.correction, long: true, required: true }, confirm: 'Continue' }); if (t) await launch('agentRevise', { issueId: i.id, scenes: i.scenes, instruction: t, fresh: true }, `Revise for ${i.id}`); }}>Ask for a revision</Btn>}
        {!i.artifact && i.scenes[0] && <Btn onClick={() => go('script', { scene: i.scenes[0] })}>Correct by hand</Btn>}
        {i.artifact && i.entries?.[0] && <Btn onClick={() => openItem(s, i.artifact!, i.entries![0])}>Open {i.entries[0]}</Btn>}
        <Btn testid="leave" why={busy ?? (closed ? 'This is settled.' : i.status === 'waiting' ? 'This is waiting for your decision.' : undefined)} onClick={async () => { const n = await question({ title: 'Leave this as it is?', body: 'Your reason goes to all six agents and into the report. They review again with it in mind.', input: { label: 'Why it can stay', required: true, long: true }, confirm: 'Leave it as it is' }); if (n !== null) await act(() => engine.setIssueAside(s.meta.id, i.id, n)); }}>Leave it as it is</Btn>
        {i.status === 'waiting' && <Btn onClick={() => go('agents', { tab: s.review.proposals.some((p) => p.status === 'proposed' && p.issues?.includes(i.id)) ? 'changes' : 'decisions' })}>Go to the decision</Btn>}
      </div>
      {i.refs.length > 0 && <><h3>In the book</h3><Refs refs={i.refs} /></>}
      {i.evidence.length > 0 && <h3>On the page</h3>}
      {i.evidence.map((e, n) => { const d = s.drafts.find((x) => x.sceneId === e.sceneId); const text = d && now(d).elements; const there = text?.some((x) => x.text.toLowerCase().includes(e.quote.toLowerCase().replace(/^["'.\s]+|["'.\s]+$/g, ''))); return <section key={n}><p className="row"><strong>{e.sceneId}</strong>{!e.verified && <Tag tone="amber">Quotation not found</Tag>}{e.verified && !there && <span className="hint">The scene has changed since. It said: “{e.quote}”</span>}</p>{text && <div className="paper mini"><ScriptPage elements={text} mark={e.quote} /></div>}</section>; })}
      <h3>Where each agent stands</h3>
      <table className="areas"><tbody>{AGENTS.map((a) => <Stand key={a.key} i={i} agent={a.key} />)}</tbody></table>
      <h3>What was said and done</h3>
      <ol className="history">{i.history.map((h, n) => <li key={n}><strong>{by(h)}</strong> {h.kind && <Tag tone={h.kind === 'solved' ? 'green' : ['stands', 'reopened', 'escalated'].includes(h.kind) ? 'amber' : 'ink'}>{ENTRY_LABEL[h.kind]}</Tag>} {h.text}<p className="hint">{h.revision ? `${h.revision}, ` : ''}{when(h.at)}</p></li>)}</ol>
    </>
  );
}

/** What this agent has said about the issue, and about the last revision it read. */
function Stand({ i, agent }: { i: AgentIssue; agent: AgentKey }) {
  const s = useSnap();
  const r: AgentReview | ArtifactReview | undefined = i.artifact ? s.agents.artifactReviews.filter((x) => x.artifact === i.artifact && x.agent === agent && !x.superseded).at(-1) : s.agents.reviews.filter((x) => x.agent === agent && !x.superseded).at(-1);
  const present = i.artifact ? s.councils[i.artifact].revision : s.consensus.revision;
  const raised = raisedBy(i).includes(agent);
  const said = !raised ? 'Did not raise it' : i.status === 'resolved' || i.confirmed?.includes(agent) ? 'Raised it, confirms it is solved' : ['withdrawn', 'set-aside', 'later'].includes(i.status) ? 'Raised it, now settled' : i.status === 'revised' ? 'Raised it, has yet to check the correction' : 'Raised it, not satisfied';
  return <tr><td>{agentShort(agent)}</td><td><Tag tone={r ? DEC[r.decision] : 'ink'}>{r ? DECISION_LABEL[r.decision] : 'No review'}</Tag></td><td>{said}{r && <span className="hint"> Last read {r.revision}{r.revision === present ? ', the present one' : ', which has changed since'}.</span>}</td></tr>;
}

// ---------- Decisions ----------

function Decisions() {
  const s = useSnap();
  const open = openDecisions(s);
  const done = s.agents.questions.filter((q) => q.answer).slice().reverse();
  const plan = (s.approvedPlan ? [...s.approvedPlan.scenes, ...s.approvedPlan.omissions] : []).filter((x) => x.major);
  const film = (s.bible?.entries ?? []).filter((e) => e.filmChange?.approved);
  return (
    <div className="pad scroll">
      {open.map((q) => <Question key={q.id} q={q} />)}
      {!open.length && <Empty title="Nothing is waiting for you">When the agents cannot settle something from the book, or a choice trades one good thing for another, it is put to you here. They do not vote on it.</Empty>}
      {done.length > 0 && <h2>What you decided</h2>}
      {done.map((q) => <Decided key={q.id} q={q} />)}
      {(plan.length > 0 || film.length > 0) && <h2>Major changes to the book in this film</h2>}
      <ul className="plain">
        {film.map((e) => <li key={e.id}><button type="button" className="link" onClick={() => go('bible', { entry: e.id })}>{e.title}</button> {e.filmChange!.text}</li>)}
        {plan.map((x) => <li key={x.id}><button type="button" className="link" onClick={() => go('plan', { item: x.id })}>{x.id} {x.heading}</button> <span className="muted">{TREATMENT_LABEL[x.treatment]}.</span> {x.explanation}</li>)}
      </ul>
    </div>
  );
}

function Question({ q }: { q: AgentQuestion }) {
  const s = useSnap();
  const busy = busyWhy(s);
  const [pick, setPick] = useState<number | null>(null);
  const [own, setOwn] = useState('');
  const [note, setNote] = useState('');
  const text = pick === -1 ? own.trim() : pick === null ? '' : q.options[pick]?.label ?? '';
  return (
    <article className="proposal" data-testid="question">
      <h2>{q.question}</h2>
      <p className="hint">{q.id}, raised by {q.raisedBy.map(agentShort).join(' and ')}{q.stage !== 'review' && q.stage !== 'study' ? `, on the ${ARTIFACT_LABEL[q.stage].toLowerCase()}` : ''}{q.scenes.length || q.entries?.length ? `, about ${[...q.scenes, ...(q.entries ?? [])].join(', ')}` : ''}. {q.kind === 'fact' ? 'The passages were checked and allow both readings.' : 'This is a matter of judgment, so it is yours.'}</p>
      <p>{q.why}</p>
      <fieldset className="options">
        <legend className="sr">Options</legend>
        {q.options.map((o, i) => <label key={i} className="check"><input type="radio" name={q.id} checked={pick === i} data-testid={`option-${i}`} onChange={() => setPick(i)} /><span><strong>{o.label}</strong> {i === q.recommended && <Tag tone="blue">Suggested by {agentShort(q.raisedBy[0])}</Tag>}<br /><span className="muted">{o.consequence}</span></span></label>)}
        <label className="check"><input type="radio" name={q.id} checked={pick === -1} onChange={() => setPick(-1)} /><span><strong>Something else</strong></span></label>
      </fieldset>
      {pick === -1 && <Text label="What the film should do" value={own} onChange={setOwn} long />}
      <Text label="Note for the agents (optional)" value={note} onChange={setNote} />
      {q.refs.length > 0 && <Refs refs={q.refs} />}
      <Btn kind="primary" testid="decide" why={busy ?? (!text ? 'Choose an option first.' : undefined)} onClick={() => act(() => engine.answerQuestion(s.meta.id, q.id, text, note), 'Decided. It binds all six agents.')}>Decide</Btn>
    </article>
  );
}

function Decided({ q }: { q: AgentQuestion }) {
  const s = useSnap();
  const again = async () => {
    const t = await question({ title: 'Change this decision?', body: `${q.question} The approvals given so far stop counting, because they rested on the earlier choice.`, input: { label: 'What the film should do', value: q.answer!.text, long: true, required: true }, confirm: 'Change it', danger: true });
    if (t) await act(() => engine.answerQuestion(s.meta.id, q.id, t));
  };
  return (
    <div className="note">
      <div className="row between"><strong>{q.question}</strong>{q.kind !== 'change' && <Btn small kind="quiet" why={busyWhy(s)} onClick={again}>Change</Btn>}</div>
      <p>{q.answer!.text} {q.answer!.note}</p>
      <p className="hint">{q.id}, {when(q.answer!.at)}{q.earlier.length ? `. Before that: ${q.earlier.map((e) => e.text).join('; ')}` : ''}</p>
    </div>
  );
}

// ---------- Scene changes ----------

function Changes() {
  const s = useSnap();
  const [all, setAll] = useState(!waitingChanges(s).length);
  const list = s.review.proposals.filter((p) => p.agent && (all || p.status === 'proposed')).slice().reverse();
  return (
    <div className="pad scroll">
      <Check checked={all} onChange={setAll}>Show changes already settled</Check>
      {!list.length && <Empty title="The agents have changed no scene">Each correction is shown here beside the scene it replaces. Earlier versions are always kept.</Empty>}
      {list.map((p) => <Proposal key={p.id} p={p} />)}
    </div>
  );
}

// ---------- First findings ----------

function Findings({ why }: { why?: string }) {
  const s = useSnap();
  const a = s.agents;
  const [who, setWho] = useState<AgentKey>(a.studies[0]?.agent ?? 'story');
  if (!a.studies.length) return <Empty title="The agents have not studied the book" action={<Btn kind="primary" why={why} onClick={() => launch('study')}>Start first findings</Btn>}>Each one reads the book alone, from its own specialty. Only when all six have answered does each see what the others propose.</Empty>;
  const st = a.studies.find((x) => x.agent === who);
  return (
    <div className="panes two">
      <div className="pane list">
        {AGENTS.map((x) => <button key={x.key} type="button" className="item" aria-current={x.key === who} onClick={() => setWho(x.key)}><strong>{x.name}</strong><span>{a.studies.some((y) => y.agent === x.key) ? `${plural(a.proposals.filter((y) => y.agent === x.key).length, 'proposal')}` : 'Not finished'}</span></button>)}
        <p className="hint">{a.studies.some((x) => x.saw === 'passages') ? 'The book was too long for one request, so they worked from the reading records and selected passages.' : 'Each had the whole chosen text and the reading records.'}</p>
        <Btn small why={why} onClick={async () => { if ((await question({ title: 'Study the book again?', body: 'The present findings and proposals are replaced. Your decisions are kept.', confirm: 'Study again', danger: true })) !== null) await launch('study', { fresh: true }); }}>Study the book again</Btn>
      </div>
      <div className="pane detail">
        {!st ? <p className="muted">This agent has not finished.</p> : (
          <>
            <h2>{agentName(who)}</h2>
            <p className="lead">{st.summary}</p>
            <h3>What it found in the book</h3>
            {st.findings.map((f, i) => <div key={i} className="note"><p><BasisTag basis={f.basis} /> {f.point}</p><p className="muted">{f.matters}</p><Refs refs={f.refs} /></div>)}
            <h3>What it proposes for the film</h3>
            {a.proposals.filter((x) => x.agent === who).map((x) => (
              <div key={x.id} className="note">
                <div className="row between"><strong>{x.topic}</strong><Tag tone={x.status === 'agreed' || x.status === 'upheld' ? 'green' : x.status === 'withdrawn' ? 'ink' : 'amber'}>{PROPOSAL_LABEL[x.status]}</Tag></div>
                <p>{x.choice}</p>
                <dl><Row k="Why">{x.reason}</Row><Row k="Gained">{x.gained}</Row><Row k="Lost">{x.lost}</Row><Row k="Kept alive by">{x.preservedBy}</Row><Row k="Outcome">{x.outcome}</Row></dl>
                {x.replies.filter((r) => r.stance !== 'agree').map((r, i) => <p key={i} className={`callout ${r.stance === 'object' ? 'amber' : ''}`}><strong>{agentShort(r.agent)} {r.stance === 'object' ? 'objects' : 'has a concern'}.</strong> {r.reason} {r.alternative}</p>)}
                {x.alternatives.map((y, i) => <p key={i} className="muted">Alternative, {y.title}: {y.approach} Gain: {y.gain} Loss: {y.loss}</p>)}
                <Refs refs={x.refs} />
              </div>
            ))}
            {st.questions.length > 0 && <h3>What it leaves open</h3>}
            {st.questions.map((q, i) => <div key={i} className="note"><p>{q.later && <Tag tone="amber">Needs later source material</Tag>} {q.question}</p><p className="muted">{q.why}</p></div>)}
          </>
        )}
      </div>
    </div>
  );
}

// ---------- Limits ----------

function Limits() {
  const s = useSnap();
  const [l, setL] = useState<AgentLimits>(s.agents.limits);
  const changed = JSON.stringify(l) !== JSON.stringify(s.agents.limits);
  useEffect(() => { markUnsaved('limits', changed); return () => markUnsaved('limits', false); }, [changed]);
  const model = use((x) => x.settings?.settings.provider.model);
  const use2 = s.agentUse;
  return (
    <div className="pad cols scroll">
      <div>
        <h2>Limits for one run</h2>
        <div className="grid2">
          <Text label="Review rounds" type="number" testid="max-rounds" value={String(l.maxRounds)} onChange={(v) => setL({ ...l, maxRounds: Number(v) })} hint="Between 1 and 10. A round is up to six reviews." />
          <Text label="Budget in US dollars" type="number" value={String(l.spend)} onChange={(v) => setL({ ...l, spend: Number(v) })} hint="0 means only the project's own limit applies." />
          <Text label="Requests" type="number" value={String(l.requests)} onChange={(v) => setL({ ...l, requests: Number(v) })} hint="Works even when prices are unknown. 0 means no limit." />
          <Text label="Minutes" type="number" testid="max-minutes" value={String(l.minutes)} onChange={(v) => setL({ ...l, minutes: Number(v) })} hint="Working time for one run. 0 means no limit." />
          <Text label="Web research questions" type="number" testid="max-research" value={String(l.research)} onChange={(v) => setL({ ...l, research: Number(v) })} hint="For the whole project. 0 turns web research off." />
          <Pick<AgentLimits['revisions']> label="Corrections inside the approved plan" value={l.revisions} onChange={(revisions) => setL({ ...l, revisions })} options={[{ value: 'automatic', label: 'Apply them, and keep every version' }, { value: 'ask', label: 'Show me each one first' }]} hint="A correction that would change something you approved is always shown to you first." />
        </div>
        <Btn kind="primary" testid="save-limits" why={busyWhy(s) ?? (changed ? undefined : 'Nothing has changed.')} onClick={async () => { if (await act(() => engine.setAgentLimits(s.meta.id, l), 'Limits saved')) markUnsaved('limits', false); }}>Save limits</Btn>
        <p className="hint">When a limit is reached without agreement, the run stops. It lists what is open and what to decide next. It never turns into an approval.</p>
      </div>
      <div>
        <h2>What it costs</h2>
        <p>The six agents are six separate roles, not six subscriptions. All of them use the one model in Settings{model ? `, now ${model},` : ''} through your one API key. The service bills by the amount of text. A chat subscription does not cover that.</p>
        <table>
          <thead><tr><th>Agent</th><th className="num">Requests</th><th className="num">Tokens in</th><th className="num">Out</th><th className="num">Cost</th></tr></thead>
          <tbody>{AGENTS.map((a) => { const u = use2[a.key]; return <tr key={a.key}><td>{a.short}</td><td className="num">{count(u?.calls ?? 0)}</td><td className="num">{count(u?.input ?? 0)}</td><td className="num">{count(u?.output ?? 0)}</td><td className="num">{money(u?.cost ?? 0)}</td></tr>; })}</tbody>
        </table>
        <p className="hint">Counted from the service's own reports for this project. Scenes an agent wrote are included.</p>
      </div>
    </div>
  );
}
