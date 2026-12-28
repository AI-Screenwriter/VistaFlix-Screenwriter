import { type ReactNode, useState } from 'react';
import { AGENTS, agentShort, DECISION_LABEL, ISSUE_STATUS_LABEL, unsettled } from '../shared/agents';
import { ARTIFACT_LABEL } from '../shared/labels';
import type { AgentKey, ArtifactKey, ArtifactReview, Council, CouncilState, DesignChange, JobKind, ProjectSnapshot } from '../shared/types';
import { act, busyWhy, engine, go, launch, question, useSnap } from './store';
import { Btn, Dialog, Tag, Text, when } from './ui';

export type Tone = 'ink' | 'blue' | 'amber' | 'red' | 'green';
export const COUNCIL_TONE: Record<CouncilState, Tone> = {
  none: 'ink', waiting: 'ink', reviewing: 'blue', revising: 'blue', approved: 'green', accepted: 'blue', source: 'red', user: 'amber', limit: 'amber', changed: 'amber',
};
export const StateTag = ({ c }: { c: Council }) => <Tag tone={COUNCIL_TONE[c.state]}>{c.label}</Tag>;

/** Who said or did something, in the user's words. */
export const by = (k: AgentKey | 'user' | 'app' | 'agents') => (k === 'user' ? 'You' : k === 'app' ? 'The app' : k === 'agents' ? 'The six agents' : agentShort(k));

/** Where the six stand on one part of the work, and what can be done about it. */
export function CouncilBar({ k, children }: { k: ArtifactKey; children?: ReactNode }) {
  const s = useSnap();
  const c = s.councils[k];
  const [asking, setAsking] = useState(false);
  if (c.state === 'none') return null;
  const asks = s.agents.questions.filter((q) => q.stage === k && !q.answer).length;
  const settled = c.approved || c.purpose === 'final';
  const busy = busyWhy(s);
  const name = ARTIFACT_LABEL[k];
  return (
    <section className="council" data-testid={`council-${k}`} data-state={c.state}>
      <div className="row between">
        <div className="row"><StateTag c={c} />{c.revision && <span>Revision {c.revision}</span>}{!c.approved && c.revision && <span className="muted">{c.approvals.length} of 6 approve it</span>}</div>
        <div className="row">
          {children}
          {asks > 0 && <Btn small kind="primary" onClick={() => go('agents', { tab: 'decisions' })}>Decide</Btn>}
          <Btn small testid={`review-${k}`} why={busy ?? (c.approved ? `${c.label}. They review again when something in it or behind it changes.` : asks ? 'A decision by you comes first.' : undefined)} onClick={() => launch('council', { artifact: k }, `${name}: review by the six agents`)}>Have the six review it</Btn>
          <Btn small testid={`accept-${k}`} why={busy ?? (c.approved ? 'The council already approved it.' : c.purpose === 'final' ? 'You already accepted it as it stands.' : undefined)} onClick={() => setAsking(true)}>Accept as it stands</Btn>
          <Btn small kind="quiet" onClick={() => go('agents', { tab: 'meetings', item: k })}>Meetings</Btn>
        </div>
      </div>
      {!settled && c.why.length > 0 && (c.why.length === 1 ? <p className="hint">{c.why[0]}</p> : <details><summary className="hint">{c.why.length} things stand in the way</summary><ul>{c.why.map((w) => <li key={w}>{w}</li>)}</ul></details>)}
      {c.covered && <p className="hint">{c.why[0]}</p>}
      {c.byUser && !c.approved && <p className="hint">{c.purpose === 'inspect' ? 'You opened the later stages to look at them. Nothing is decided by that. The agents still review this, and what was made after it is reviewed again too.' : 'This is your decision, not an approval by the council. Open objections stay on record.'}</p>}
      {asking && <AcceptDialog k={k} close={() => setAsking(false)} />}
    </section>
  );
}

/** A decision and a look ahead are two things, and only the user knows which one is meant. */
function AcceptDialog({ k, close }: { k: ArtifactKey; close(): void }) {
  const s = useSnap();
  const [purpose, setPurpose] = useState<'final' | 'inspect' | null>(null);
  const [why, setWhy] = useState('');
  const name = ARTIFACT_LABEL[k].toLowerCase();
  const pick = (v: 'final' | 'inspect', title: string, text: string) => <label className="check"><input type="radio" name="purpose" checked={purpose === v} data-testid={`purpose-${v}`} onChange={() => setPurpose(v)} /><span><strong>{title}</strong><br /><span className="muted">{text}</span></span></label>;
  return (
    <Dialog title={`Go on without the council's approval of the ${name}?`} onClose={close}>
      <fieldset className="options"><legend className="sr">What you mean by it</legend>
        {pick('inspect', 'Only to look at later stages', 'The later stages open so that you can see them. Every objection stays open, and the agents still review this before anything counts as approved.')}
        {pick('final', 'It is my final decision', 'The work builds on it as it stands. It is recorded as a manual override, never as an approval by the six agents. Open objections stay on record as set aside by you.')}
      </fieldset>
      <Text label="Reason (optional)" long value={why} onChange={setWhy} testid="accept-why" />
      <div className="row end"><Btn onClick={close}>Cancel</Btn><Btn kind="primary" testid="accept-go" why={purpose ? undefined : 'First say what you mean by it.'} onClick={async () => { if (await act(() => engine.accept(s.meta.id, k, why, purpose!), purpose === 'final' ? 'Recorded as your decision' : 'The later stages are open. Nothing is approved by that.')) close(); }}>Continue</Btn></div>
    </Dialog>
  );
}

/** Has the agents weigh one item again, as an instruction from the user. */
export async function askAgain(s: ProjectSnapshot, k: ArtifactKey, item: string, name: string) {
  const t = await question({ title: `Ask for ${name} to be considered again`, body: 'The agent that answers for it takes this up as your instruction the next time the agents work. Nothing changes until then.', input: { label: 'What should be considered', required: true, long: true }, confirm: 'Ask' });
  if (t) await act(() => engine.reconsider(s.meta.id, k, item, t), 'Noted. The agents take it up when the work continues.');
}

/** Buttons that belong to one item of an artifact the agents review. */
export function ItemButtons({ k, id, name, locked, lock }: { k: ArtifactKey; id: string; name: string; locked?: boolean; lock?(on: boolean): Promise<unknown> }) {
  const s = useSnap();
  const busy = busyWhy(s);
  return (
    <>
      <Btn small why={busy ?? (locked ? 'It is locked. Unlock it first, so that the agents may change it.' : undefined)} testid="reconsider" onClick={() => askAgain(s, k, id, name)}>Ask to reconsider</Btn>
      {lock && <Btn small pressed={!!locked} testid="lock" why={busy} title={locked ? 'The agents may not change it. Click to let them.' : 'Keeps it exactly as it is. The agents may comment on it, but never change it.'} onClick={() => act(() => lock(!locked))}>{locked ? 'Locked' : 'Lock'}</Btn>}
    </>
  );
}

/** What each agent said about one item the last time it judged it, and the objections that name it. */
export function Verdicts({ k, id }: { k: ArtifactKey; id: string }) {
  const s = useSnap();
  const c = s.councils[k];
  const last = (a: AgentKey): ArtifactReview | undefined => s.agents.artifactReviews.filter((r) => r.artifact === k && r.agent === a && !r.superseded && r.verdicts.some((v) => v.item === id)).at(-1);
  const rows = AGENTS.flatMap((a) => { const r = last(a.key); return r ? [{ a, r, v: r.verdicts.find((v) => v.item === id)! }] : []; });
  const issues = s.agents.issues.filter((i) => i.artifact === k && i.entries?.includes(id));
  if (!rows.length && !issues.length) return null;
  return (
    <details className="verdicts">
      <summary>What the agents said about it{issues.some(unsettled) ? ', with open objections' : ''}</summary>
      {issues.map((i) => <p key={i.id}><button type="button" className="link" onClick={() => go('agents', { tab: 'issues', finding: i.id })}>{i.id} {i.title}</button> <Tag tone={unsettled(i) ? 'amber' : 'ink'}>{ISSUE_STATUS_LABEL[i.status]}</Tag></p>)}
      {rows.length > 0 && <table className="areas"><tbody>{rows.map(({ a, r, v }) => <tr key={a.key}><td>{a.short}</td><td><Tag tone={v.agrees ? 'green' : 'red'}>{v.agrees ? 'Agrees' : 'Objects'}</Tag></td><td>{v.note}<span className="hint"> {v.from ?? r.revision}{(v.from ?? r.revision) !== c.revision && r.revision !== c.revision ? ', an earlier revision' : ''}</span></td></tr>)}</tbody></table>}
    </details>
  );
}

/** What changed an item since it was made. */
export const Changed = ({ list }: { list?: DesignChange[] }) => (list?.length ? (
  <details><summary>How it changed ({list.length})</summary><ol className="history">{list.map((h, i) => <li key={i}><span className="hint">{when(h.at)}, {by(h.by)}</span><p>{h.note}{h.issues?.length ? ` (${h.issues.join(', ')})` : ''}</p></li>)}</ol></details>
) : null);

export interface Again { label: string; what: string; kind: JobKind; args: Record<string, unknown>; title: string; why?: string; full?: boolean }
/** "Build again" never guesses. It says what each choice makes again and what it keeps. */
export function BuildAgain({ what, options, small }: { what: string; options: Again[]; small?: boolean }) {
  const s = useSnap();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const o: Again | undefined = options[at];
  return (
    <>
      <Btn small={small} testid="build-again" why={busyWhy(s)} onClick={() => { setAt(options.findIndex((x) => !x.why && !x.full)); setOpen(true); }}>Build again</Btn>
      {open && (
        <Dialog title={`Build again: ${what}`} onClose={() => setOpen(false)}>
          <fieldset className="options">
            <legend className="sr">What to make again</legend>
            {options.map((x, i) => <label key={x.label} className="check"><input type="radio" name="again" checked={i === at} data-testid={`again-${i}`} onChange={() => setAt(i)} /><span><strong>{x.label}</strong> {x.full && <Tag tone="amber">Full rebuild</Tag>}<br /><span className="muted">{x.what}</span>{x.why && <><br /><span className="hint">Not available now: {x.why}</span></>}</span></label>)}
          </fieldset>
          {!o?.full && <p className="hint">What you wrote, decided or locked is kept. Answers already saved are used again where they still fit.</p>}
          <div className="row end"><Btn onClick={() => setOpen(false)}>Cancel</Btn><Btn kind="primary" testid="again-go" why={o ? o.why : 'First choose what to make again.'} onClick={async () => { if (!o) return; setOpen(false); await launch(o.kind, o.args, o.title); }}>Continue</Btn></div>
        </Dialog>
      )}
    </>
  );
}

/** Rows for the six agents, and a column for each part of the work. Every mark comes from a recorded review. */
export function Matrix() {
  const s = useSnap();
  const c = s.consensus;
  const cols: { key: string; label: string; rev: string | null; of(a: AgentKey): 'yes' | 'no' | 'none'; open(): void }[] = [
    ...(['reading', 'bible', ...(s.handoffs.mandate ? ['mandate', 'outline', 'beats', 'treatment'] : []), 'plan'] as ArtifactKey[]).map((k) => col(k)),
    { key: 'script', label: 'Screenplay', rev: c.revision, of: (a) => (c.approvals.includes(a) ? 'yes' : c.reviewed.includes(a) ? 'no' : 'none'), open: () => void go('agents', { tab: 'meetings', item: 'script' }) },
    col('design'), col('guide'),
  ];
  function col(k: ArtifactKey) {
    const x = s.councils[k];
    return { key: k as string, label: ARTIFACT_LABEL[k], rev: x.revision, of: (a: AgentKey) => (x.approvals.includes(a) ? 'yes' : x.reviewed.includes(a) ? 'no' : 'none') as 'yes' | 'no' | 'none', open: () => void go('agents', { tab: 'meetings', item: k }) };
  }
  const say = { yes: DECISION_LABEL.approved, no: 'Objects', none: 'Not reviewed' };
  return (
    <table className="matrix" data-testid="matrix">
      <thead><tr><th><span className="sr">Agent</span></th>{cols.map((x) => <th key={x.key}><button type="button" className="link" onClick={x.open}>{x.label}</button><span className="hint">{x.rev ?? 'No reviewed revision'}</span></th>)}</tr></thead>
      <tbody>{AGENTS.map((a) => <tr key={a.key}><th scope="row">{a.short}</th>{cols.map((x) => { const v = x.of(a.key); return <td key={x.key} className={v} data-testid={`mark-${x.key}-${a.key}`} data-mark={v}>{say[v]}</td>; })}</tr>)}</tbody>
    </table>
  );
}
