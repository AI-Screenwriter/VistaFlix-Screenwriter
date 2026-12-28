import { useEffect, useState } from 'react';
import type { StageKey } from '../../shared/types';
import { act, busyWhy, canResume, engine, go, launch, openProject, question, resume, shell, useSnap, type View } from '../store';
import { Btn, count, Head, money, plural, Tag, when } from '../ui';

const VIEW: Record<StageKey, View> = { source: 'import', reading: 'readings', study: 'agents', agents: 'agents', bible: 'bible', plan: 'plan', design: 'design', draft: 'script', review: 'review', guide: 'guide' };

export interface Next { text: string; action: string; run(): unknown; testid?: string }
/** The one thing to do next, taken from where the project really stands. */
export function useNext(): Next {
  const s = useSnap();
  if (!s.book) return { text: 'Import the book you want to adapt.', action: 'Import a book', run: () => go('import') };
  if (s.status.stages.find((x) => x.key === 'source')!.state !== 'done') return { text: 'The book text has problems that have to be settled before it can be read.', action: 'See the problems', run: () => go('import') };
  const asks = s.agents.questions.filter((q) => !q.answer);
  if (asks.length) return { text: `${asks.length === 1 ? 'One choice is' : `${asks.length} choices are`} yours to make. The agents cannot settle ${asks.length === 1 ? 'it' : 'them'} from the book.`, action: 'Decide', run: () => go('agents', { tab: 'decisions' }) };
  if (s.review.proposals.some((p) => p.agent && p.status === 'proposed')) return { text: 'A correction would change something you approved. Compare it with the present scene.', action: 'Compare', run: () => go('agents', { tab: 'changes' }) };
  if (s.status.complete) return { text: 'The screenplay and its Editor Guide are finished. Read them yourself, then export.', action: 'Open export', run: () => go('export') };
  if (canResume(s)) return { text: `"${s.job!.title}" ${s.job!.status === 'failed' ? 'was stopped by a problem' : s.job!.status === 'interrupted' ? 'was interrupted' : `is ${s.job!.status}`}. Finished steps are not repeated.`, action: 'Resume', run: () => resume() };
  const held = s.derived.behindPlan.filter((id) => { const d = s.drafts.find((x) => x.sceneId === id); return d?.versions.find((v) => v.v === d.current)?.by === 'user'; });
  if (held.length && s.councils.plan.approved) return { text: `You changed ${held.join(', ')} by hand, and the approved plan for ${held.length === 1 ? 'it' : 'them'} has changed since. Say whether ${held.length === 1 ? 'it still fits' : 'they still fit'}, or have ${held.length === 1 ? 'it' : 'them'} written again.`, action: 'Open the scene', run: () => go('script', { scene: held[0] }) };
  const o = s.job?.kind === 'prepare' && s.job.status === 'done' ? s.job.outcome : undefined;
  const begun = s.records.units.some((u) => u.readAt);
  return {
    text: o ? `${o.text} ${o.next}` : begun ? 'Continue from here to the finished screenplay and its Editor Guide. What is done is kept and not paid for again.' : 'The six agents read the book and agree on what it means. Then each makes one part of the film from what the one before handed on: the mandate, the outline, the beat sheet, the visual treatment, the screenplay and the designs. The Editor Guide comes last.',
    action: begun ? 'Continue' : 'Start', run: () => launch('prepare'),
  };
}

const STOPS = { '': 'Go through to the Editor Guide', bible: 'Stop once the story bible is approved', plan: 'Stop once the plan is approved', screenplay: 'Stop once the screenplay is approved' } as const;
/** Where the automatic work waits for the user to look first. */
export function StopAt() {
  const s = useSnap();
  return (
    <select aria-label="Where the work should stop" data-testid="stop-after" value={s.meta.stopAfter ?? ''} onChange={(e) => act(() => engine.setStopAfter(s.meta.id, (e.target.value || null) as never))}>
      {Object.entries(STOPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}

export function Overview() {
  const s = useSnap();
  const next = useNext();
  const [backups, setBackups] = useState<{ name: string; size: number; at: string }[]>([]);
  const id = s.meta.id;
  const load = () => act(() => engine.backups(id)).then((r) => r && setBackups(r.value));
  useEffect(() => { void load(); }, [id]);
  const busy = busyWhy(s);
  const read = Object.values(s.derived.readChapters);
  const story = s.book?.chapters.filter((c) => !c.excluded) ?? [];
  const l = s.agents.limits;
  const answered = s.research.filter((r) => r.status === 'answered').length;
  return (
    <>
      <Head title={s.meta.name} note={s.book ? `${s.book.title}${s.book.author ? ` by ${s.book.author}` : ''}, ${count(s.book.words)} words` : 'No book imported yet'}>
        <Btn why={busy} onClick={async () => { const n = await question({ title: 'Rename project', input: { label: 'Project name', value: s.meta.name, required: true }, confirm: 'Rename' }); if (n !== null) await act(() => engine.renameProject(id, n)); }}>Rename</Btn>
        <Btn onClick={() => act(() => shell.openFolder(id, 'project'))}>Show folder</Btn>
      </Head>
      <div className="pad cols">
        <div>
          <section className="next">
            <p>{next.text}</p>
            <Btn kind="primary" why={busy} testid="next" onClick={next.run}>{next.action}</Btn>
          </section>
          {s.book && !s.status.complete && <div className="row runline"><StopAt /><span className="hint">You can stop, look and change anything at any time.</span></div>}
          <div className="row between"><h2>Progress</h2><Btn small kind="quiet" onClick={() => go('recovery')}>Every step and checkpoint</Btn></div>
          <ol className="stage-list">
            {s.status.stages.map((x) => (
              <li key={x.key}>
                <button type="button" onClick={() => go(VIEW[x.key])}>
                  <i className={`dot ${x.state}`} /><strong>{x.label}</strong><span>{x.detail}</span>
                </button>
                {x.blockers.length > 0 && x.state !== 'locked' && <ul>{x.blockers.slice(0, 4).map((b) => <li key={b}>{b}</li>)}{x.blockers.length > 4 && <li>{plural(x.blockers.length - 4, 'more', 'more')}</li>}</ul>}
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h2>Status</h2>
          <p><Tag tone={s.status.complete ? 'green' : 'ink'}>{s.status.headline}</Tag></p>
          <p className="hint">{s.status.complete ? 'Every stage is finished, no serious finding is open, and the approvals below belong to the present revisions. That is a check of the work, not a verdict on its quality.' : 'The app calls the work complete only when the whole chosen text was read, every stage is approved in its present form, at least four of the six agents approve the same screenplay revision after all six have reviewed it, no proven serious defect is open, and the Editor Guide explains that revision.'}</p>
          <dl>
            <div className="kv"><dt>Source used</dt><dd>{s.status.partOnly ?? (s.book ? `The whole book, ${plural(story.length, 'chapter')}` : 'None')}{read.length > 0 && `. ${read.filter((x) => x === 1).length} of ${plural(story.length, 'chapter')} read in full`}</dd></div>
            <div className="kv"><dt>Screenplay</dt><dd>{s.consensus.revision ? `Revision ${s.consensus.revision}, ${s.consensus.approved ? s.consensus.label : `${s.consensus.label}, ${s.consensus.approvals.length} of 6 approve it`}` : s.drafts.length ? 'Not reviewed in its present form' : 'Not written'}</dd></div>
            <div className="kv"><dt>Looked up</dt><dd>{s.research.length ? <button type="button" className="link" onClick={() => go('research')}>{plural(answered, 'question')} answered of {count(s.research.length)}</button> : 'Nothing'}{s.skills.length > 0 && <>, <button type="button" className="link" onClick={() => go('research', { tab: 'methods' })}>{plural(s.skills.length, 'method')} in use</button></>}</dd></div>
          </dl>
          <h2>AI use</h2>
          <dl>
            <div className="kv"><dt>Cost</dt><dd>{money(s.usage.cost)}{s.usage.unknownCost ? ' plus requests with no price set' : ''}{s.usage.estimated > 0 ? `, ${money(s.usage.estimated)} of it an estimate for interrupted requests` : ''}</dd></div>
            <div className="kv"><dt>Requests</dt><dd>{count(s.usage.calls)}{s.usage.searches > 0 && `, with ${plural(s.usage.searches, 'web search', 'web searches')}`}</dd></div>
            <div className="kv"><dt>Tokens</dt><dd>{count(s.usage.input)} in, {count(s.usage.output)} out</dd></div>
            <div className="kv"><dt>Project limit</dt><dd>{s.meta.spendLimit > 0 ? money(s.meta.spendLimit) : 'None'} <Btn small kind="quiet" onClick={async () => { const v = await question({ title: 'Spending limit for this project', body: 'AI work stops when recorded costs reach this amount. Enter 0 for no limit.', input: { label: 'US dollars', value: String(s.meta.spendLimit), required: true }, confirm: 'Set limit' }); if (v !== null) await act(() => engine.setSpendLimit(id, Number(v))); }}>Change</Btn></dd></div>
            <div className="kv"><dt>Each review</dt><dd>Up to {plural(l.maxRounds, 'round')}{l.spend ? `, ${money(l.spend)}` : ''}{l.requests ? `, ${plural(l.requests, 'request')}` : ''}{l.minutes ? `, ${plural(l.minutes, 'minute')}` : ''} <Btn small kind="quiet" onClick={() => go('agents', { tab: 'limits' })}>Change</Btn></dd></div>
          </dl>
          <h2>Backups</h2>
          <p className="hint">Restoring makes a separate copy, so nothing here is overwritten.</p>
          <div className="row"><Btn small why={busy} onClick={async () => { await act(() => engine.backup(id), 'Backup saved'); await load(); }}>Back up now</Btn><Btn small kind="quiet" onClick={() => act(() => shell.openFolder(id, 'backups'))}>Show backups folder</Btn></div>
          <ul className="plain">
            {backups.map((b) => (
              <li key={b.name} className="row between"><span>{when(b.at)}, {Math.max(1, Math.round(b.size / 1024))} KB</span>
                <Btn small kind="quiet" onClick={async () => { const r = await act(() => engine.restoreBackup(id, b.name), 'Restored as a separate project'); if (r) await openProject(r.value); }}>Restore as copy</Btn>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
