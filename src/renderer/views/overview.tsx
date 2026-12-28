import { useEffect, useState } from 'react';
import type { StageKey } from '../../shared/types';
import { REVIEWS } from '../../shared/labels';
import { act, busyWhy, engine, go, launch, openProject, question, shell, useSnap, type View } from '../store';
import { Btn, count, Head, money, plural, Tag, when } from '../ui';

const VIEW: Record<StageKey, View> = { source: 'import', reading: 'readings', study: 'agents', agents: 'agents', bible: 'bible', plan: 'plan', draft: 'script', review: 'review' };

/** The one thing to do next, taken from where the project really stands. */
export function useNext(): { text: string; action: string; run(): unknown } {
  const s = useSnap();
  const at = s.status.stages.find((x) => x.state !== 'done');
  if (!at) return { text: 'Every stage is finished. Export the screenplay and its reports.', action: 'Open export', run: () => go('export') };
  const see = (text: string, action: string) => ({ text, action, run: () => go(VIEW[at.key]) });
  switch (at.key) {
    case 'source': return s.book ? see('The book text has problems that have to be settled before it can be read.', 'See the problems') : see('Import the book you want to adapt.', 'Import a book');
    case 'reading': return at.state === 'attention' ? see('The reading left questions that only you can settle.', 'Answer the questions') : { text: s.records.units.some((u) => u.readAt) ? 'Carry on reading the book from where it stopped.' : 'Have the whole book read, in order, before anything is planned.', action: 'Read the book', run: () => launch('read') };
    case 'study': return at.state === 'attention' ? see('The agents disagree about a choice that is yours to make.', 'Decide') : { text: 'Have the five editorial agents study the book, each on its own.', action: 'Start first findings', run: () => launch('study') };
    case 'agents': return at.state === 'ready' ? { text: 'Have all five agents review the same revision, and correct what they object to.', action: 'Run the agents', run: () => launch('agents') } : see('The five agents do not yet agree on the present screenplay.', 'Open the agents');
    case 'bible': return at.state === 'attention' ? see('Read through the story bible, correct it, then confirm it.', 'Open the story bible') : { text: 'Turn the reading into a story bible you can correct.', action: 'Build the story bible', run: () => launch('bible') };
    case 'plan': return see(s.plan ? 'Go through the plan and approve it. No scene is written before you do.' : 'Set the adaptation brief, then have the plan made.', s.plan ? 'Open the plan' : 'Set the brief');
    case 'draft': return at.state === 'attention' ? see('Some scenes no longer match the approved plan.', 'See the scenes') : { text: at.state === 'partial' ? 'Carry on writing the scenes that are left.' : 'The plan is approved. Write the screenplay.', action: 'Write the screenplay', run: () => launch('draft') };
    case 'review': return at.state === 'ready' ? { text: 'The draft is whole. Put it through its ten reviews.', action: 'Review the screenplay', run: () => launch('review', { kinds: REVIEWS.map((r) => r.key), fresh: true }) }
      : s.review.runs.length === REVIEWS.length && !s.review.findings.some((f) => f.status === 'open' && ['blocker', 'major'].includes(f.severity)) ? { text: 'The screenplay changed after it was reviewed. Have the five agents judge what changed.', action: 'Run the agents', run: () => launch('agents') } : see('The review found work to do.', 'Open the findings');
  }
}

export function Overview() {
  const s = useSnap();
  const next = useNext();
  const [backups, setBackups] = useState<{ name: string; size: number; at: string }[]>([]);
  const id = s.meta.id;
  const load = () => act(() => engine.backups(id)).then((r) => r && setBackups(r.value));
  useEffect(() => { void load(); }, [id]);
  const busy = busyWhy(s);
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
          <div className="row between"><h2>Progress</h2><Btn small kind="quiet" onClick={() => go('recovery')}>Every step and checkpoint</Btn></div>
          <ol className="stage-list">
            {s.status.stages.map((x) => (
              <li key={x.key}>
                <button type="button" onClick={() => go(VIEW[x.key])}>
                  <i className={`dot ${x.state}`} /><strong>{x.label}</strong><span>{x.detail}</span>
                </button>
                {x.blockers.length > 0 && x.state !== 'locked' && <ul>{x.blockers.slice(0, 5).map((b) => <li key={b}>{b}</li>)}{x.blockers.length > 5 && <li>{plural(x.blockers.length - 5, 'more')}</li>}</ul>}
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h2>Status</h2>
          <p><Tag tone={s.status.complete ? 'green' : 'ink'}>{s.status.headline}</Tag></p>
          <p className="hint">{s.status.complete ? 'Every stage is finished, no serious finding is open, and all five editorial agents approve the same present revision. That is a check of the work, not a verdict on its quality.' : 'The app calls a screenplay complete only when the whole book was read, you approved the plan, every scene is written, the ten reviews leave no serious finding open, and all five editorial agents approve the same present revision.'}</p>
          {s.status.partOnly && <p className="hint">{s.status.partOnly}</p>}
          <h2>AI use</h2>
          <dl>
            <div className="kv"><dt>Cost</dt><dd>{money(s.usage.cost)}{s.usage.unknownCost ? ' plus requests with no price set' : ''}{s.usage.estimated > 0 ? `, ${money(s.usage.estimated)} of it an estimate for interrupted requests` : ''}</dd></div>
            <div className="kv"><dt>Requests</dt><dd>{count(s.usage.calls)}</dd></div>
            <div className="kv"><dt>Tokens</dt><dd>{count(s.usage.input)} in, {count(s.usage.output)} out</dd></div>
            <div className="kv"><dt>Limit</dt><dd>{s.meta.spendLimit > 0 ? money(s.meta.spendLimit) : 'None'} <Btn small kind="quiet" onClick={async () => { const v = await question({ title: 'Spending limit for this project', body: 'AI work stops when recorded costs reach this amount. Enter 0 for no limit.', input: { label: 'US dollars', value: String(s.meta.spendLimit), required: true }, confirm: 'Set limit' }); if (v !== null) await act(() => engine.setSpendLimit(id, Number(v))); }}>Change</Btn></dd></div>
          </dl>
          <h2>Backups</h2>
          <p className="hint">A backup is also made each time you approve a changed plan. Restoring makes a separate copy, so nothing here is overwritten.</p>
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
