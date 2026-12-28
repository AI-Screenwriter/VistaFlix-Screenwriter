import { useState } from 'react';
import { agentShort, DECISION_LABEL, unsettled } from '../../shared/agents';
import type { AiRequest, StageKey, Step } from '../../shared/types';
import { act, askAgain, busyWhy, canResume, engine, go, isBusy, launch, question, resume, uncertainText, useSnap } from '../store';
import { Btn, count, Dialog, Head, money, plural, Tag, when } from '../ui';
import { useNext } from './overview';

type Tone = 'ink' | 'blue' | 'amber' | 'red' | 'green';
const STATE: Record<Step['state'], [string, Tone]> = {
  done: ['Done', 'green'], running: ['Working', 'blue'], interrupted: ['Interrupted', 'amber'], failed: ['Failed', 'red'], outdated: ['Outdated', 'amber'], next: ['Next', 'blue'], todo: ['Not started', 'ink'],
};
const STAGE: Partial<Record<StageKey, string>> = { reading: 'Reading the book', study: 'First findings by the six agents', bible: 'Story bible', plan: 'Brief and plan', design: 'Characters and wardrobe', draft: 'Screenplay', review: 'The separate reviews', agents: 'The six agents on the screenplay', guide: 'Editor Guide' };
const name = (x: Step) => (x.agent && x.stage !== 'draft' ? `${agentShort(x.agent)}: ${x.label[0].toLowerCase()}${x.label.slice(1)}` : x.label);

/** Where every step of the work stands, what is safe on disk, and what comes next. */
export function RecoveryView() {
  const s = useSnap();
  const next = useNext();
  const [all, setAll] = useState(false);
  const { steps, uncertain } = s.recovery;
  const busy = busyWhy(s);
  const n = (k: Step['state']) => steps.filter((x) => x.state === k).length;
  const held = steps.filter((x) => ['interrupted', 'failed', 'outdated'].includes(x.state));
  const c = s.consensus;
  const open = s.agents.issues.filter(unsettled).length;
  const settled = s.agents.issues.length - open;
  const asks = s.agents.questions.filter((q) => !q.answer).length + s.review.proposals.filter((p) => p.agent && p.status === 'proposed').length;
  const groups = [...new Set(steps.map((x) => x.stage))].map((k) => ({ k, list: steps.filter((x) => x.stage === k) }));
  const live = steps.find((x) => x.state === 'running');
  const resumable = canResume(s);
  return (
    <>
      <Head title="Progress and recovery" note="Every finished step is saved as it happens. After an interruption the app carries on from here and uses what is saved." />
      <div className="pad scroll">
        {uncertain.length > 0 && <Uncertain list={uncertain} />}
        {!uncertain.length && (
          <section className="next" data-testid="next-step">
            <p>{isBusy(s) ? `Working on it now${live ? `: ${name(live)}` : ''}.` : resumable ? `"${s.job!.title}" ${s.job!.status === 'failed' ? 'was stopped by a problem' : s.job!.status === 'interrupted' ? 'was interrupted' : `is ${s.job!.status}`}. Finished steps are not repeated.` : next.text}</p>
            {resumable ? <Btn kind="primary" testid="recovery-resume" onClick={() => resume()}>Resume</Btn> : <Btn kind="primary" why={busy} testid="recovery-next" onClick={next.run}>{next.action}</Btn>}
          </section>
        )}
        <div className="facts" data-testid="recovery-counts">
          <div><strong>{count(n('done'))} of {count(steps.length)}</strong><span>steps saved and valid</span></div>
          <div><strong>{count(held.length)}</strong><span>need a look</span></div>
          <div><strong>{c.approved ? 'All six' : `${c.approvals.length} of 6`}</strong><span>{c.revision ? `agents approve ${c.revision}` : 'agents approve the present text'}</span></div>
          <div><strong>{count(open)}</strong><span>{open === 1 ? 'issue' : 'issues'} open, {count(settled)} settled</span></div>
          <div><strong>{count(asks)}</strong><span>{asks === 1 ? 'decision waits' : 'decisions wait'} for you</span></div>
          <div><strong>{money(s.usage.cost)}</strong><span>{s.usage.estimated > 0 ? `spent, ${money(s.usage.estimated)} of it estimated` : 'spent'}</span></div>
        </div>
        <div className="row">
          <Btn small onClick={() => go('agents', { tab: 'issues' })}>Open the review ledger</Btn>
          <Btn small onClick={() => go('agents', { tab: 'decisions' })}>See your decisions</Btn>
          <Btn small pressed={all} onClick={() => setAll(!all)}>{all ? 'Fold finished stages' : 'Show every step'}</Btn>
        </div>
        {s.agents.reviews.length > 0 && !c.approved && <ul className="plain muted">{c.why.map((w) => <li key={w}>{w}</li>)}</ul>}
        {groups.map(({ k, list }) => {
          const done = list.filter((x) => x.state === 'done').length;
          const whole = done === list.length;
          return (
            <details key={`${k}${all}${whole}`} className="steps" open={all || !whole}>
              <summary>{STAGE[k] ?? k} <span className="hint">{whole ? `${plural(done, 'step')} done` : `${done} of ${list.length} done`}</span></summary>
              <table><tbody>{list.map((x) => <StepRow key={x.id} x={x} busy={busy} />)}</tbody></table>
            </details>
          );
        })}
      </div>
    </>
  );
}

function StepRow({ x, busy }: { x: Step; busy?: string }) {
  const s = useSnap();
  const [text, tone] = STATE[x.state];
  const mine = x.stage === 'agents' && x.agent ? s.agents.reviews.filter((r) => r.agent === x.agent).at(-1) : undefined;
  return (
    <tr data-testid={`step-${x.id}`} data-state={x.state}>
      <td className="state"><Tag tone={tone}>{text}</Tag></td>
      <td>
        <strong>{name(x)}</strong>
        {x.detail && <p className="muted">{x.detail}</p>}
        {x.older && <p className="hint">{x.older}</p>}
        {mine && !x.detail && <p className="muted">{DECISION_LABEL[mine.decision]}</p>}
      </td>
      <td className="hint when">{x.at ? when(x.at) : ''}</td>
      <td className="acts">
        <div className="row">
          {x.keep && <Btn small testid={`keep-${x.id}`} why={busy} onClick={async () => { if ((await question({ title: 'Keep this result?', body: `${x.detail ?? ''} Keep it if the change makes no difference to it. Later steps go on using it, and it is not marked again until something else changes.`, confirm: 'Keep it' })) !== null) await act(() => engine.keepStep(s.meta.id, x.id), 'Kept'); }}>Keep it</Btn>}
          {x.rerun && <Btn small kind={x.state === 'outdated' ? 'plain' : 'quiet'} testid={`again-${x.id}`} why={busy} title="Asks this step again and pays for a new answer" onClick={() => launch(x.rerun!.kind, x.rerun!.args, `Do again: ${name(x)}`)}>Do again</Btn>}
        </div>
      </td>
    </tr>
  );
}

function Uncertain({ list }: { list: AiRequest[] }) {
  const s = useSnap();
  const [part, setPart] = useState<{ r: AiRequest; text: string } | null>(null);
  const resumable = canResume(s);
  return (
    <section className="verdict" data-testid="uncertain">
      <div>
        <h2>{list.length === 1 ? 'One request was cut off after it had been sent' : `${list.length} requests were cut off after they had been sent`}</h2>
        {list.map((r) => (
          <div key={r.id} className="cut">
            <p><strong>{r.label}</strong> <span className="hint">{r.id}, sent {when(r.at)} to {r.host}{r.requestId ? `, request ${r.requestId}` : ''}</span></p>
            <p>{r.why} {uncertainText(r)}</p>
            {r.chars > 0 && <Btn small kind="quiet" testid="partial" onClick={async () => { const x = await act(() => engine.unfinished(s.meta.id, r.id)); if (x) setPart({ r, text: x.value?.text ?? '' }); }}>Read the {count(r.chars)} characters that had arrived</Btn>}
          </div>
        ))}
        <p>A request like this cannot be looked up afterwards, so the app cannot find out whether you were charged. Your account page with the service can show it. Asking again starts the answer over and is a new charge. Everything finished before it is saved and is not asked again.</p>
      </div>
      <div className="row"><Btn kind="primary" testid="ask-again" why={busyWhy(s)} onClick={() => (resumable ? resume() : askAgain())}>{resumable ? 'Ask again and resume' : 'Allow it to be asked again'}</Btn></div>
      {part && (
        <Dialog title={`Unfinished answer: ${part.r.label}`} onClose={() => setPart(null)} wide>
          <p>This is not a result. The app never uses it. It is here only so that you can see how far the answer had come.</p>
          <pre className="partial">{part.text || 'Nothing had been saved.'}</pre>
          <div className="row end"><Btn onClick={() => setPart(null)}>Close</Btn></div>
        </Dialog>
      )}
    </section>
  );
}
