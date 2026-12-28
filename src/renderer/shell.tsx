import { Fragment, useEffect, useState } from 'react';
import type { Estimate } from '../engine/estimate';
import { agentShort } from '../shared/agents';
import type { Paragraph, StageKey } from '../shared/types';
import { act, busyWhy, engine, get, go, resume, set, use, useSnap, type View } from './store';
import { Btn, Check, clock, count, Dialog, money, Notices, QuestionDialog, usePlace } from './ui';
import { AgentsView } from './views/agents';
import { BibleView } from './views/bible';
import { DesignView } from './views/design';
import { ExportView } from './views/export';
import { GuideView } from './views/guide';
import { ImportView } from './views/import';
import { Library } from './views/library';
import { Overview, StopAt } from './views/overview';
import { PlanView } from './views/plan';
import { Reader } from './views/reader';
import { RecoveryView } from './views/recovery';
import { Readings } from './views/readings';
import { ResearchView } from './views/research';
import { ReviewView } from './views/review';
import { ScriptView } from './views/script';
import { SettingsView } from './views/settings';

const VIEWS: Record<View, () => React.ReactNode> = {
  library: Library, settings: SettingsView, overview: Overview, recovery: RecoveryView, import: ImportView, reader: Reader, readings: Readings, bible: BibleView, plan: PlanView, design: DesignView, script: ScriptView, guide: GuideView, review: ReviewView, agents: AgentsView, research: ResearchView, export: ExportView,
};
const NAV: { key: View; label: string; stage?: StageKey; group?: string }[] = [
  { key: 'overview', label: 'Overview' }, { key: 'recovery', label: 'Progress and recovery' },
  { key: 'import', label: 'Book import', stage: 'source', group: 'Book' }, { key: 'reader', label: 'Source reader' },
  { key: 'readings', label: 'Interpretation', stage: 'reading', group: 'Preparation' }, { key: 'bible', label: 'Story bible', stage: 'bible' }, { key: 'design', label: 'Characters, wardrobe', stage: 'design' }, { key: 'plan', label: 'Adaptation plan', stage: 'plan' },
  { key: 'script', label: 'Screenplay', stage: 'draft', group: 'Film' }, { key: 'guide', label: 'Editor Guide', stage: 'guide' }, { key: 'review', label: 'Continuity and review', stage: 'review' }, { key: 'export', label: 'Export' },
  { key: 'agents', label: 'Editorial council', stage: 'agents', group: 'Agents' }, { key: 'research', label: 'Research and skills' },
];
const STATE = { locked: 'not available yet', ready: 'ready to start', partial: 'partly done', attention: 'needs you', done: 'done' } as const;

export function AppShell() {
  const view = use((s) => s.view);
  const snap = use((s) => s.snap);
  const peek = use((s) => s.peek);
  const focus = use((s) => s.focus);
  const inProject = snap && view !== 'library';
  const Current = VIEWS[view];
  return (
    <div className="app">
      <nav className="side" aria-label="Workspaces">
        <div className="brand">VistaFlix Studio <span>Screenwriter</span></div>
        <NavItem v="library" label="Project library" />
        {snap && (
          <div className="project">
            <p className="project-name" title={snap.meta.name}>{snap.meta.name}</p>
            {NAV.map((n) => <Fragment key={n.key}>{n.group && <p className="nav-group">{n.group}</p>}<NavItem v={n.key} label={n.label} state={(n.key === 'agents' && snap.status.stages.find((s) => s.key === 'study' && !['done', 'locked'].includes(s.state)) || snap.status.stages.find((s) => s.key === n.stage))?.state} /></Fragment>)}
          </div>
        )}
        <div className="foot"><NavItem v="settings" label="Settings" /></div>
      </nav>
      <main>
        {inProject && snap.meta.notice && view === 'overview' && <p className="banner">{snap.meta.notice}</p>}
        <div className="view" key={`${view}:${snap?.meta.id ?? ''}:${JSON.stringify(focus)}`}><Current /></div>
        {snap?.job && <JobBar />}
      </main>
      {snap && peek && <Peek key={peek} pid={peek} />}
      <LaunchDialog />
      <QuestionDialog />
      <Notices />
    </div>
  );
}

function NavItem({ v, label, state }: { v: View; label: string; state?: keyof typeof STATE }) {
  const on = use((s) => s.view) === v;
  return (
    <button type="button" className="nav" aria-current={on ? 'page' : undefined} data-testid={`nav-${v}`} onClick={() => void go(v)}>
      {label}{state && <i className={`dot ${state}`} title={STATE[state]} role="img" aria-label={STATE[state]} />}
    </button>
  );
}

// ---------- Running job ----------

function JobBar() {
  const { job, meta } = useSnap();
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  const live = job?.activeSince != null;
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [live]);
  if (!job) return null;
  const id = meta.id;
  const end = job.status === 'done' ? job.outcome : undefined;
  const on = job.status === 'running' || job.status === 'pausing';
  const elapsed = job.elapsedMs + (job.activeSince ? Date.now() - job.activeSince : 0);
  const label = { running: job.operation, pausing: 'Pausing after this step', paused: 'Paused', stopped: 'Stopped', failed: 'Stopped by a problem', interrupted: 'Interrupted', done: 'Finished' }[job.status];
  return (
    <section className={`job ${job.status}`} aria-label="Current job" data-testid="job" data-status={job.status}>
      {on && (job.total ? <progress value={job.done} max={job.total} aria-label={job.title} /> : <progress aria-label={job.title} />)}
      <div className="job-row">
        <div className="job-text" role="status">
          <strong>{job.title}</strong>
          <span>{end ? job.operation : label}{on && job.item ? `: ${job.item}` : ''}{on && job.agent ? `, led by ${agentShort(job.agent)}` : ''}</span>
        </div>
        <div className="job-nums">
          {job.total ? <span>{count(job.done)} of {count(job.total)} steps</span> : on ? <span title="The number of steps is not known yet">Length not known yet</span> : null}
          {on && job.received > 0 && <span>{count(job.received)} characters received</span>}
          {(job.sent ?? 0) + (job.reused ?? 0) > 0 && <span title="Answers already saved are used again and cost nothing">{count(job.sent ?? 0)} sent, {count(job.reused ?? 0)} reused</span>}
          <span>{clock(elapsed)}</span>
        </div>
        <div className="row">
          {on && <Btn small why={job.status === 'pausing' ? 'It pauses once the request in progress has finished and been saved. An AI answer cannot be held halfway.' : undefined} title="Finishes the request in progress, saves it, then waits" onClick={() => act(() => engine.pauseJob(id))}>Pause</Btn>}
          {on && <Btn small title="Stops now. The request in progress is dropped and may still be billed. Finished steps are kept." onClick={() => act(() => engine.stopJob(id))}>Stop now</Btn>}
          {['paused', 'stopped', 'failed', 'interrupted'].includes(job.status) && <Btn small kind="primary" testid="resume" onClick={() => resume()}>Resume</Btn>}
          <Btn small kind="quiet" pressed={open} onClick={() => setOpen(!open)}>Messages{job.log.length ? ` (${job.log.length})` : ''}</Btn>
          {!on && <Btn small kind="quiet" onClick={() => act(() => engine.dismissJob(id))}>Close</Btn>}
        </div>
      </div>
      {job.status === 'pausing' && <p className="hint">The request in progress has to finish first, because an AI answer cannot be held halfway.</p>}
      {job.error && <p className="job-error"><strong>{job.error.message}</strong> {job.error.help}</p>}
      {end && <p className="job-error" data-testid="outcome"><strong>{end.text}</strong> {end.next}</p>}
      {open && (
        <ol className="log">
          {job.log.length ? job.log.slice().reverse().map((l, i) => <li key={i} className={l.level}><time>{new Date(l.at).toLocaleTimeString()}</time>{l.text}</li>) : <li>No messages yet.</li>}
        </ol>
      )}
    </section>
  );
}

// ---------- Before anything is sent ----------

function LaunchDialog() {
  const l = use((s) => s.launch);
  return l ? <Launching key={JSON.stringify(l)} /> : null;
}
function Launching() {
  const l = get().launch!;
  const snap = useSnap();
  const settings = use((s) => s.settings)!;
  const [est, setEst] = useState<Estimate | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [web, setWeb] = useState(!!snap.meta.consent?.web);
  const p = settings.settings.provider;
  const host = (() => { try { return new URL(p.baseUrl).host; } catch { return p.baseUrl; } })();
  const local = /^(localhost|127\.0\.0\.1|\[::1\])/.test(host);
  const needsConsent = !local && snap.meta.consent?.host !== host;
  const noKey = !settings.hasKey && !local;
  const aiFree = l.kind === 'review' && (l.args.kinds as string[])?.every((k) => k === 'formatting');
  // Only the service itself can search the web, and only some steps may ask it to.
  const mayWeb = p.kind === 'anthropic' && ['prepare', 'council', 'agents', 'research'].includes(l.kind) && snap.agents.limits.research > 0;
  const lookUp = l.kind === 'research';
  const close = () => set({ launch: null });
  useEffect(() => { void act(() => engine.estimate(snap.meta.id, l.kind, l.args)).then((r) => r && setEst(r.value)); }, []);
  const why = busyWhy(snap) ?? (aiFree ? undefined : noKey ? 'Add an API key in Settings first.' : needsConsent && !agreed ? 'Tick the box to agree that this material may be sent.' : lookUp && !web ? 'Tick the box to allow web research for this project.' : undefined);
  return (
    <Dialog title={l.title} onClose={close}>
      {aiFree ? <p>The app checks this itself. Nothing is sent anywhere.</p> : (
        <>
          <dl>
            <div className="kv"><dt>{local ? 'Stays on this computer' : 'What is sent'}</dt><dd>{l.sends}</dd></div>
            <div className="kv"><dt>{local ? 'Model' : 'Sent to'}</dt><dd>{local ? '' : <><strong>{host}</strong>, </>}model {p.model}{local ? ` at ${host}` : ''}</dd></div>
            <div className="kv"><dt>Likely size</dt><dd>{est ? `${count(est.calls)} ${est.calls === 1 ? 'request' : 'requests'}, about ${count(Math.round(est.input / 1000))} thousand tokens in and ${count(Math.round(est.output / 1000))} thousand out` : 'Working it out'}</dd></div>
            <div className="kv"><dt>Likely cost</dt><dd>{local ? 'No service charge' : !est ? '' : est.costLow === null ? 'Not known. Add prices in Settings to see an estimate.' : `${money(est.costLow)} to ${money(est.costHigh!)}, a rough forecast`}</dd></div>
            <div className="kv"><dt>Spent so far</dt><dd>{money(snap.usage.cost)}{snap.meta.spendLimit > 0 ? ` of this project's ${money(snap.meta.spendLimit)} limit` : ', no limit set'}</dd></div>
          </dl>
          {est?.note && <p className="hint">{est.note}</p>}
          {noKey && <p className="callout amber">No API key is saved. The app needs one to use {host}.</p>}
          {!local && !noKey && needsConsent && <Check checked={agreed} onChange={setAgreed} testid="consent">I have the right to use this book, and I agree to send this material to {host} for this project.</Check>}
          {mayWeb && !noKey && <Check checked={web} onChange={setWeb} testid="web">The agents may also look up facts on the public web, up to {snap.agents.limits.research} questions for this project. Questions about usage, history or craft are sent, never text from the book. Searches cost about $0.01 each.</Check>}
          {l.kind === 'prepare' && <div className="row stop"><span>How far</span><StopAt /></div>}
          {l.kind === 'prepare' && <p className="hint">All six agents review each step before the next one begins. At least four have to approve, and no proven serious defect may be open. A limit that is reached never counts as approval.</p>}
        </>
      )}
      <div className="row end">
        <Btn onClick={close}>Cancel</Btn>
        {noKey && !aiFree && <Btn onClick={() => { close(); void go('settings'); }}>Open Settings</Btn>}
        <Btn
          kind="primary" testid="launch" why={why}
          onClick={async () => {
            const ok = await act(async () => {
              if (needsConsent && !aiFree) await engine.consent(snap.meta.id, web);
              else if (mayWeb && snap.meta.consent && web !== !!snap.meta.consent.web) await engine.allowWeb(snap.meta.id, web);
              await engine.startJob(snap.meta.id, l.kind, l.args);
            });
            if (ok) close();
          }}
        >Start</Btn>
      </div>
    </Dialog>
  );
}

// ---------- A passage of the book, beside whatever you are looking at ----------

function Peek({ pid }: { pid: string }) {
  const snap = useSnap();
  const place = usePlace();
  const [ps, setPs] = useState<Paragraph[]>([]);
  useEffect(() => {
    void act(() => engine.chapter(snap.meta.id, pid.split('.p')[0])).then((r) => {
      if (!r) return;
      const at = r.value.findIndex((p) => p.id === pid);
      setPs(at < 0 ? [] : r.value.slice(Math.max(0, at - 4), at + 6));
    });
  }, [pid]);
  return (
    <aside className="peek" aria-label="Passage from the book" onKeyDown={(e) => e.key === 'Escape' && set({ peek: null })}>
      <div className="row between"><h2>{place(pid)}</h2><button type="button" className="x" autoFocus aria-label="Close passage" onClick={() => set({ peek: null })}>×</button></div>
      <div className="prose">
        {ps.length ? ps.map((p) => <Fragment key={p.id}><p className={`${p.id === pid ? 'hit' : ''} ${p.excluded ? 'out' : ''}`}>{p.text}</p></Fragment>) : <p>This passage is no longer in the source.</p>}
      </div>
      <Btn onClick={() => go('reader', { pid })}>Open in source reader</Btn>
    </aside>
  );
}

