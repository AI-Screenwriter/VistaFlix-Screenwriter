import { useState } from 'react';
import { TREATMENT_LABEL } from '../../shared/labels';
import type { Brief, PlanItem, Treatment } from '../../shared/types';
import { act, busyWhy, engine, go, launch, markUnsaved, mayLeave, question, set, use, useSnap } from '../store';
import { Btn, Empty, Head, Pick, Refs, Row, Strip, Tabs, Tag, Text, when } from '../ui';

const TONE = { retained: 'ink', condensed: 'blue', combined: 'blue', reordered: 'amber', omitted: 'red', new: 'green' } as const;
type Tab = 'brief' | 'scenes' | 'left-out';

export function PlanView() {
  const s = useSnap();
  const focus = use((x) => x.focus);
  const [tab, setTab] = useState<Tab>(focus.item?.startsWith('OM') ? 'left-out' : s.plan && (focus.item || s.brief?.confirmedAt) ? 'scenes' : 'brief');
  const [sel, setSel] = useState(focus.item ?? '');
  const id = s.meta.id;
  const busy = busyWhy(s);
  const plan = s.plan;
  const approved = s.status.stages.find((x) => x.key === 'plan')!.state === 'done';
  const locked = !s.bible ? 'Build the story bible first.' : !s.bible.confirmedAt ? 'Confirm the story bible first.' : undefined;
  const move = async (f: () => void) => { if (await mayLeave()) f(); };
  const make = async () => {
    if (plan && (await question({ title: 'Make a new plan?', body: 'The present plan is replaced, along with your edits and decisions in it. Scenes already written stay until you approve the new plan. Back up first if you want to keep this one.', confirm: 'Continue' })) === null) return;
    await launch('plan', plan ? { fresh: true } : {});
  };
  return (
    <>
      <Head title="Adaptation plan" note={approved ? `Approved ${when(plan!.approved!.at)}, version ${plan!.approved!.version}. Scenes are written from this.` : plan ? 'Go through each scene and what it costs. No scene is written until you approve.' : 'Set the brief first, then have the plan made.'}>
        <Btn kind={plan ? 'plain' : 'primary'} testid="make-plan" why={busy ?? locked ?? (!s.brief?.confirmedAt ? 'Save the brief first.' : undefined)} onClick={make}>{plan ? 'Make a new plan' : 'Make the plan'}</Btn>
        {plan && <Btn kind="primary" testid="approve-plan" why={busy ?? (approved ? 'This plan is already approved.' : s.derived.planBlockers.length ? s.derived.planBlockers.join(' ') : undefined)} onClick={() => act(() => engine.approvePlan(id), 'Plan approved. The screenplay can be written.')}>{approved ? 'Approved' : 'Approve the plan'}</Btn>}
      </Head>
      <Tabs<Tab> label="Plan" value={tab} onChange={(t) => void move(() => { setTab(t); setSel(''); })} tabs={[{ key: 'brief', label: 'Brief' }, { key: 'scenes', label: 'Scenes', count: plan?.scenes.length }, { key: 'left-out', label: 'Left out', count: plan?.omissions.length }]} />
      {tab === 'brief' ? <BriefForm locked={locked} /> : !plan ? <Empty title="No plan yet" action={!s.brief?.confirmedAt && <Btn onClick={() => setTab('brief')}>Open the brief</Btn>}>The plan maps each film scene to the book, says what was kept, condensed, combined, moved, added or left out, and what each choice costs.</Empty> : (
        <>
          {tab === 'scenes' && <Strip scenes={plan.scenes.map((x) => ({ id: x.id, heading: x.heading, minutes: x.minutes, group: x.sequence, mark: x.decision === 'pending' && x.major ? 'pending' as const : undefined }))} selected={sel} onSelect={(x) => void move(() => setSel(x))} />}
          {!approved && s.derived.planBlockers.length > 0 && (
            <details className="callout amber blockers"><summary>{s.derived.planBlockers.length === 1 ? '1 thing stands' : `${s.derived.planBlockers.length} things stand`} between this plan and approval</summary>
              <ul>{s.derived.planBlockers.map((b) => <li key={b}>{b}</li>)}</ul>
              {s.derived.unpreserved.map((e) => <Btn key={e} small why={busy} onClick={async () => { const n = await question({ title: 'Let the film do without it?', body: `"${s.bible?.entries.find((x) => x.id === e)?.title}" is marked must preserve.`, input: { label: 'Why the film can do without it', required: true, long: true }, confirm: 'Accept the loss' }); if (n) await act(() => engine.waive(id, e, n)); }}>Do without "{s.bible?.entries.find((x) => x.id === e)?.title}"</Btn>)}
            </details>
          )}
          <Items list={tab === 'scenes' ? plan.scenes : plan.omissions} sel={sel} choose={(x) => void move(() => setSel(x))} busy={busy} />
        </>
      )}
    </>
  );
}

function BriefForm({ locked }: { locked?: string }) {
  const s = useSnap();
  const empty: Brief = { runtime: s.brief?.recommendation?.runtime ?? 110, audience: '', genre: '', tone: '', fidelity: 'balanced', boundaries: '', scope: '', essentials: '' };
  const [b, setB] = useState<Brief>({ ...empty, ...s.brief });
  const [seen, setSeen] = useState(s.brief?.recommendation);
  const r = s.brief?.recommendation;
  // A recommendation that arrives while the form is open fills only what is still blank.
  if (r && JSON.stringify(r) !== JSON.stringify(seen)) { setSeen(r); if (!s.brief?.confirmedAt) setB({ ...empty, ...s.brief }); }
  const up = (p: Partial<Brief>) => { setB({ ...b, ...p }); markUnsaved('brief', true); };
  const busy = busyWhy(s);
  return (
    <div className="pad cols scroll">
      <div>
        <div className="grid2">
          <Text label="Target runtime in minutes" type="number" testid="runtime" value={String(b.runtime)} onChange={(v) => up({ runtime: Number(v) })} />
          <Pick<Brief['fidelity']> label="Faithfulness" value={b.fidelity} onChange={(fidelity) => up({ fidelity })} options={[{ value: 'close', label: 'Close to the book' }, { value: 'balanced', label: 'Balanced' }, { value: 'free', label: 'Free' }]} />
        </div>
        <Text label="Audience" testid="audience" value={b.audience} onChange={(audience) => up({ audience })} />
        <Text label="Genre" testid="genre" value={b.genre} onChange={(genre) => up({ genre })} />
        <Text label="Tone" testid="tone" value={b.tone} onChange={(tone) => up({ tone })} />
        <Text label="Content boundaries" long value={b.boundaries} onChange={(boundaries) => up({ boundaries })} hint="What the film should not show, or only suggest." />
        <Text label="Production scope" long value={b.scope} onChange={(scope) => up({ scope })} hint="Budget, locations, effects, cast size." />
        <Text label="What must be in the film" long value={b.essentials} onChange={(essentials) => up({ essentials })} />
        <div className="row"><Btn kind="primary" testid="save-brief" why={busy} onClick={async () => { if (await act(() => engine.saveBrief(s.meta.id, b), 'Brief saved')) markUnsaved('brief', false); }}>Save the brief</Btn>{s.brief?.confirmedAt && <span className="hint">Saved {when(s.brief.confirmedAt)}</span>}</div>
      </div>
      <div>
        <h2>Recommendation</h2>
        {r ? (
          <>
            <p className="lead">{r.runtime} minutes, within {r.runtimeMin} to {r.runtimeMax}</p>
            <dl><Row k="Runtime">{r.runtimeReason}</Row><Row k="Faithfulness">{r.fidelityReason}</Row><Row k="Risks">{r.risks}</Row></dl>
            <Btn small onClick={() => up({ runtime: r.runtime })}>Use {r.runtime} minutes</Btn>
          </>
        ) : <p className="muted">The AI model can suggest a runtime and a starting brief from the story bible. You can also fill in the form yourself.</p>}
        <p><Btn why={busy ?? locked} onClick={() => launch('brief', r ? { fresh: true } : {})}>{r ? 'Ask again' : 'Recommend a brief'}</Btn></p>
      </div>
    </div>
  );
}

function Items({ list, sel, choose, busy }: { list: PlanItem[]; sel: string; choose(id: string): void; busy?: string }) {
  const s = useSnap();
  const at = list.find((x) => x.id === sel) ?? list[0];
  const pending = list.filter((x) => x.decision === 'pending');
  const groups = s.plan!.sequences;
  const known = new Set(groups.map((g) => g.id));
  const line = (x: PlanItem) => (
    <button key={x.id} type="button" className="item" aria-current={x.id === at?.id} data-testid={`item-${x.id}`} onClick={() => choose(x.id)}>
      <span className="row between"><strong>{x.heading}</strong><span className="hint">{x.treatment === 'omitted' ? '' : `${x.minutes} min`}</span></span>
      <span>{x.whatHappens}</span>
      <span className="row"><Tag tone={TONE[x.treatment]}>{TREATMENT_LABEL[x.treatment]}</Tag>{x.major && x.decision === 'pending' && <Tag tone="amber">Needs your decision</Tag>}{x.decision === 'approved' && <Tag tone="green">Agreed</Tag>}{x.decision === 'rejected' && <Tag tone="red">Turned down</Tag>}{s.flags.some((f) => f.target === x.id && !f.cleared) && <Tag tone="amber">Check</Tag>}</span>
    </button>
  );
  if (!at) return <Empty title="Nothing here">{list === s.plan!.omissions ? 'The plan leaves nothing out.' : 'The plan has no scenes.'}</Empty>;
  return (
    <div className="panes two">
      <div className="pane list">
        <div className="row"><Btn small why={busy ?? (pending.some((x) => !x.major) ? undefined : 'No minor items are waiting.')} title="Major changes still need your own decision" onClick={() => act(() => engine.decide(s.meta.id, pending.filter((x) => !x.major).map((x) => x.id), 'approved'))}>Agree to all minor items</Btn></div>
        {list === s.plan!.scenes ? <>{groups.map((g) => { const mine = list.filter((x) => x.sequence === g.id); return mine.length ? <section key={g.id}><h3 title={`${g.purpose} Turns on: ${g.turningPoint}`}>{g.title}</h3>{mine.map(line)}</section> : null; })}{list.filter((x) => !known.has(x.sequence)).map(line)}</> : list.map(line)}
      </div>
      <div className="pane detail"><Item key={at.id} x={at} busy={busy} choose={choose} /></div>
    </div>
  );
}

const LONG: [keyof PlanItem & ('whatHappens' | 'dramaticPurpose' | 'emotionalPurpose' | 'innerToOuter' | 'explanation' | 'cost'), string][] = [
  ['whatHappens', 'What happens'], ['dramaticPurpose', 'What it does for the story'], ['emotionalPurpose', 'What it does to the audience'], ['innerToOuter', 'How thought becomes something seen or heard'], ['explanation', 'Why it was handled this way'], ['cost', 'What is lost'],
];

function Item({ x, busy, choose }: { x: PlanItem; busy?: string; choose(id: string): void }) {
  const s = useSnap();
  const id = s.meta.id;
  const [d, setD] = useState<PlanItem | null>(null);
  const out = x.treatment === 'omitted';
  const i = s.plan!.scenes.findIndex((y) => y.id === x.id);
  const flags = s.flags.filter((f) => f.target === x.id && !f.cleared);
  const up = (p: Partial<PlanItem>) => { setD({ ...d!, ...p }); markUnsaved('item', true); };
  const stop = () => { setD(null); markUnsaved('item', false); };
  const rework = async (instruction?: string) => {
    const t = instruction ?? (await question({ title: `Rework ${x.id}`, body: 'Say what should change. The rest of the plan stays as it is.', input: { label: 'Instruction', required: true, long: true }, confirm: 'Continue' }));
    if (t) await launch('rework', { id: x.id, instruction: t, fresh: true }, `Rework ${x.id}`);
  };
  if (d) {
    return (
      <>
        <h2>Edit {x.id}</h2>
        <Text label="Scene heading" value={d.heading} onChange={(heading) => up({ heading })} />
        {LONG.map(([k, l]) => <Text key={k} long label={l} value={d[k]} onChange={(v) => up({ [k]: v })} />)}
        <div className="grid2">
          {!out && <Text label="Minutes" type="number" value={String(d.minutes)} onChange={(v) => up({ minutes: Number(v) })} />}
          {!out && <Pick<Treatment> label="Treatment" value={d.treatment} onChange={(treatment) => up({ treatment })} options={(['retained', 'condensed', 'combined', 'reordered', 'new'] as const).map((t) => ({ value: t, label: TREATMENT_LABEL[t] }))} />}
          <Text label="Characters" value={d.characters.join(', ')} onChange={(v) => up({ characters: v.split(',').map((c) => c.trimStart()) })} hint="Separate with commas" />
          <Text label="Book scenes" value={d.bookScenes.join(', ')} onChange={(v) => up({ bookScenes: v.split(',').map((c) => c.trimStart()) })} hint="Ids such as B004" />
        </div>
        <fieldset><legend>Carries from the story bible</legend>{s.bible?.entries.filter((e) => e.mustPreserve || e.importance === 'essential' || d.serves.includes(e.id)).map((e) => <label key={e.id} className="check"><input type="checkbox" checked={d.serves.includes(e.id)} onChange={(ev) => up({ serves: ev.target.checked ? [...d.serves, e.id] : d.serves.filter((y) => y !== e.id) })} /><span>{e.title}{e.mustPreserve && <> <Tag tone="blue">Must preserve</Tag></>}</span></label>)}</fieldset>
        <div className="row">
          <Btn kind="primary" why={busy} onClick={async () => {
            const clean = (a: string[]) => a.map((c) => c.trim()).filter(Boolean);
            const books = clean(d.bookScenes);
            const odd = books.find((b) => !s.records.scenes.some((y) => y.id === b));
            if (odd) return act(async () => { throw new Error(`${odd} is not a scene in the book. The ids are listed under Interpretation, Scenes in the book.`); });
            if (await act(() => engine.savePlanItem(id, x.id, { ...d, characters: clean(d.characters), bookScenes: books }), 'Plan saved')) stop();
          }}>Save</Btn><Btn onClick={stop}>Cancel</Btn>
        </div>
      </>
    );
  }
  return (
    <>
      <div className="row between"><h2>{x.heading}</h2><span className="hint">{x.id}</span></div>
      <div className="row"><Tag tone={TONE[x.treatment]}>{TREATMENT_LABEL[x.treatment]}</Tag>{!out && <Tag>{x.minutes} min</Tag>}{x.major && <Tag tone="amber">Major change</Tag>}{x.characters.length > 0 && <span className="muted">{x.characters.join(', ')}</span>}</div>
      {flags.map((f) => <p key={f.id} className="callout amber">{f.reason}</p>)}
      <div className="row decide">
        <Btn kind={x.decision === 'approved' ? 'primary' : 'plain'} pressed={x.decision === 'approved'} why={busy} testid="agree" onClick={() => act(() => engine.decide(id, [x.id], x.decision === 'approved' ? 'pending' : 'approved'))}>{x.decision === 'approved' ? 'Agreed' : 'Agree'}</Btn>
        <Btn kind={x.decision === 'rejected' ? 'danger' : 'plain'} pressed={x.decision === 'rejected'} why={busy} onClick={() => act(() => engine.decide(id, [x.id], x.decision === 'rejected' ? 'pending' : 'rejected'))}>{x.decision === 'rejected' ? 'Turned down' : 'Turn down'}</Btn>
        <Btn why={busy} onClick={() => rework()}>Ask for a change</Btn>
        <Btn why={busy} onClick={() => setD(structuredClone(x))}>Edit</Btn>
        {flags.length > 0 && <Btn why={busy} onClick={() => act(() => engine.confirmScene(id, x.id, 'Checked in the plan'), 'Marked as checked')}>Still right</Btn>}
      </div>
      <dl>{LONG.map(([k, l]) => <Row key={k} k={l}>{x[k]}</Row>)}</dl>
      {Object.values(x.consequences).some(Boolean) && <h3>Consequences</h3>}
      <dl><Row k="Continuity">{x.consequences.continuity}</Row><Row k="Pacing">{x.consequences.pacing}</Row><Row k="Character">{x.consequences.character}</Row><Row k="Later payoffs">{x.consequences.payoffs}</Row></dl>
      {x.alternatives.length > 0 && <><h3>Other ways to do it</h3>{x.alternatives.map((a, n) => <div key={n} className="alt"><strong>{a.title}</strong><p>{a.approach}</p><dl><Row k="Gains">{a.gain}</Row><Row k="Loses">{a.loss}</Row></dl><Btn small why={busy} onClick={() => rework(`Use this approach instead. ${a.title}: ${a.approach}`)}>Use this instead</Btn></div>)}</>}
      <h3>From the book</h3>
      <div className="row">{x.bookScenes.map((b) => { const y = s.records.scenes.find((z) => z.id === b); return <button key={b} type="button" className="link" onClick={() => y && set({ peek: y.from })}>{b}{y ? ` ${y.title}` : ''}</button>; })}</div>
      <Refs refs={x.refs} />
      {x.serves.length > 0 && <><h3>Carries from the story bible</h3><div className="row">{x.serves.map((e) => <button key={e} type="button" className="link" onClick={() => go('bible', { entry: e })}>{s.bible?.entries.find((y) => y.id === e)?.title ?? e}</button>)}</div></>}
      <h3>Order</h3>
      <div className="row">
        {!out && <><Btn small why={busy ?? (i === 0 ? 'This is the first scene.' : undefined)} onClick={() => act(() => engine.moveScene(id, x.id, i - 1))}>Move earlier</Btn><Btn small why={busy ?? (i === s.plan!.scenes.length - 1 ? 'This is the last scene.' : undefined)} onClick={() => act(() => engine.moveScene(id, x.id, i + 1))}>Move later</Btn><Btn small why={busy} onClick={async () => { const r = await act(() => engine.addScene(id, x.id)); if (r) choose(r.value); }}>Add a scene after</Btn><Btn small why={busy} onClick={async () => { const n = await question({ title: `Remove ${x.id} from the film?`, body: 'Its book scenes are recorded as left out, with your reason.', input: { label: 'Reason', required: true }, confirm: 'Remove', danger: true }); if (n) await act(() => engine.removeScene(id, x.id, n)); }}>Remove from the film</Btn></>}
        {out && <Btn small why={busy} onClick={async () => {
          const last = s.plan!.scenes.at(-1)?.id ?? null;
          const r = await act(async () => { const n = await engine.addScene(id, last); await engine.savePlanItem(id, n, { heading: `INT. ${x.heading.toUpperCase().slice(0, 40)} - DAY`, whatHappens: x.whatHappens, bookScenes: x.bookScenes, serves: x.serves, treatment: 'retained', explanation: 'Brought back by you.' }); await engine.removeScene(id, x.id, ''); return n; }, 'Added as the last scene. Move it to its place and check its heading.');
          if (r) await go('plan', { item: r.value });
        }}>Bring back as a scene</Btn>}
      </div>
    </>
  );
}
