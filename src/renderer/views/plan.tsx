import { settledLabel } from '../../shared/approval';
import { useEffect, useRef, useState } from 'react';
import { agentName } from '../../shared/agents';
import { ARTIFACT_LABEL, BRIEF_FIELDS, TECHNIQUES, TECHNIQUE_DECISION, TREATMENT_LABEL } from '../../shared/labels';
import type { Brief, BriefField, HandoffKey, PlanItem, Settled, Technique, Treatment } from '../../shared/types';
import { BuildAgain, Changed, CouncilBar, ItemButtons, Verdicts } from '../council';
import { BeatRows, Document, HandoffRecords, VisualRows } from './documents';
import { act, busyWhy, engine, go, launch, markUnsaved, mayLeave, question, set, use, useSnap } from '../store';
import { Btn, Empty, Head, Pick, Refs, Row, Strip, Tabs, Tag, Text, when } from '../ui';

const TONE = { retained: 'ink', condensed: 'blue', combined: 'blue', reordered: 'amber', omitted: 'red', new: 'green' } as const;
type Tab = 'brief' | HandoffKey | 'scenes' | 'left-out' | 'techniques' | 'records';
const DOCS: HandoffKey[] = ['mandate', 'outline', 'beats', 'treatment'];

export function PlanView() {
  const s = useSnap();
  const focus = use((x) => x.focus);
  const [tab, setTab] = useState<Tab>((focus.tab as Tab) ?? (focus.item?.startsWith('CT') ? 'techniques' : focus.item?.startsWith('OM') ? 'left-out' : s.plan ? 'scenes' : s.handoffs.outline ? 'outline' : s.handoffs.mandate ? 'mandate' : 'brief'));
  const [sel, setSel] = useState(focus.item ?? '');
  const id = s.meta.id;
  const busy = busyWhy(s);
  const plan = s.plan;
  const approved = s.status.stages.find((x) => x.key === 'plan')!.state === 'done';
  const bible = s.councils.bible;
  const locked = !s.bible ? 'Build the story bible first.' : !bible.approved && !bible.byUser ? 'The story bible has to be approved first.' : undefined;
  const move = async (f: () => void) => { if (await mayLeave()) f(); };
  return (
    <>
      <Head title="Adaptation plan" note={approved ? `Version ${plan!.approved!.version}. ${settledLabel(plan!.approved as Settled)}, ${when(plan!.approved!.at)}. Scenes are written from this.` : plan ? 'What the film keeps, changes and leaves out, and what each choice costs. Four experts write it one after the other, and the council approves each part and then the whole.' : 'The agents recommend a brief and make the plan. Fill in the brief yourself wherever you already know what you want.'}>
        {plan ? (
          <BuildAgain what="adaptation plan" options={[
            { label: 'Only what is out of date', what: 'Scenes, omissions and techniques that rest on something changed are brought into line. The six agents then review what changed.', why: approved ? 'Nothing in the plan is out of date.' : undefined, kind: 'council', args: { artifact: 'plan' }, title: 'Bring the plan up to date' },
            ...(s.handoffs.mandate ? (['mandate', 'outline', 'treatment'] as const).map((k) => ({ label: ARTIFACT_LABEL[k], what: { mandate: 'It is written again. The outline and everything after it is then reviewed against the new one.', outline: 'The outline and the register are written again. The beat sheet and what follows are then brought into line and reviewed.', treatment: 'Every scene gets a new visual treatment. What happens in the scenes stays.' }[k], full: true, kind: 'handoff' as const, args: { artifact: k, fresh: true }, title: `Write again: ${ARTIFACT_LABEL[k]}` })) : []),
            { label: 'A completely new beat sheet', what: 'The present plan is replaced, along with your edits and decisions in it. Written scenes stay until the new plan is approved, and are then checked against it. Back up first if you want to keep this plan.', full: true, kind: 'plan', args: { fresh: true }, title: 'Make a new beat sheet' },
          ]} />
        ) : <Btn kind="primary" testid="make-plan" why={busy ?? locked} onClick={() => launch(s.brief?.confirmedAt || s.brief?.recommendation ? 'plan' : 'brief')}>{s.brief?.confirmedAt || s.brief?.recommendation ? 'Make the plan' : 'Recommend a brief'}</Btn>}
      </Head>
      <CouncilBar k={DOCS.includes(tab as HandoffKey) ? (tab as HandoffKey) : 'plan'} />
      <Tabs<Tab> label="Plan" value={tab} onChange={(t) => void move(() => { setTab(t); setSel(''); })} tabs={[{ key: 'brief', label: 'Brief' }, { key: 'mandate', label: '1. Mandate' }, { key: 'outline', label: '2. Outline' }, { key: 'beats', label: '3. Beat sheet' }, { key: 'treatment', label: '4. Treatment' }, { key: 'scenes', label: 'Scenes', count: plan?.scenes.length }, { key: 'left-out', label: 'Left out', count: plan?.omissions.length }, { key: 'techniques', label: 'Craft techniques', count: plan?.techniques?.length }, { key: 'records', label: 'Handoffs', count: s.handoffs.records.length }]} />
      {tab === 'brief' ? <BriefForm locked={locked} /> : DOCS.includes(tab as HandoffKey) ? <Document key={tab} k={tab as HandoffKey} /> : tab === 'records' ? <HandoffRecords /> : !plan ? <Empty title="No plan yet" action={!s.brief?.confirmedAt && <Btn onClick={() => setTab('brief')}>Open the brief</Btn>}>The plan maps each film scene to the book, says what was kept, condensed, combined, moved, added or left out, and what each choice costs.</Empty> : tab === 'techniques' ? <Techniques sel={sel} /> : (
        <>
          {tab === 'scenes' && plan.orderByUser && <p className="callout">You set the order of the scenes, so the agents leave it alone. <Btn small why={busy} onClick={() => act(() => engine.releaseOrder(id), 'The agents may move scenes again')}>Let them move scenes</Btn></p>}
          {tab === 'scenes' && <Strip scenes={plan.scenes.map((x) => ({ id: x.id, heading: x.heading, minutes: x.minutes, group: x.sequence, mark: x.decision === 'rejected' ? 'pending' as const : undefined }))} selected={sel} onSelect={(x) => void move(() => setSel(x))} />}
          {!approved && s.derived.planBlockers.length > 0 && (
            <details className="callout amber blockers"><summary>{s.derived.planBlockers.length === 1 ? '1 thing stands' : `${s.derived.planBlockers.length} things stand`} between this plan and approval</summary>
              <ul>{s.derived.planBlockers.map((b) => <li key={b}>{b}</li>)}</ul>
              {s.derived.unpreserved.map((e) => <Btn key={e} small why={busy} onClick={async () => { const n = await question({ title: 'Let the film do without it?', body: `You asked for "${s.bible?.entries.find((x) => x.id === e)?.title}" to be preserved.`, input: { label: 'Why the film can do without it', required: true, long: true }, confirm: 'Accept the loss' }); if (n) await act(() => engine.waive(id, e, n)); }}>Do without "{s.bible?.entries.find((x) => x.id === e)?.title}"</Btn>)}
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
  const empty: Brief = { runtime: 0, audience: '', genre: '', tone: '', fidelity: 'balanced', boundaries: '', scope: '', essentials: '', look: '', locked: [] };
  const [b, setB] = useState<Brief>({ ...empty, ...s.brief });
  const [seen, setSeen] = useState(s.brief?.recommendation);
  const r = s.brief?.recommendation;
  // A recommendation that arrives while the form is open fills only what is still blank.
  if (r && JSON.stringify(r) !== JSON.stringify(seen)) { setSeen(r); if (!s.brief?.confirmedAt) setB({ ...empty, ...s.brief }); }
  /** What the user types is theirs and stays. Emptying a field hands it back to the agents. */
  const up = (p: Partial<Brief>) => {
    const mine = new Set(b.locked ?? []);
    for (const [k, v] of Object.entries(p)) if (String(v ?? '').trim() && v !== 0) mine.add(k as BriefField); else mine.delete(k as BriefField);
    setB({ ...b, ...p, locked: BRIEF_FIELDS.map((f) => f.key).filter((k) => mine.has(k)) });
    markUnsaved('brief', true);
  };
  const whose = (k: BriefField) => (b.locked?.includes(k) ? 'Set by you. The agents keep to it.' : String(b[k] || '').trim() ? 'Recommended by the agents. Change it to make it yours.' : 'Empty: the agents recommend it.');
  const busy = busyWhy(s);
  return (
    <div className="pad cols scroll">
      <div>
        <div className="grid2">
          <Text label="Target runtime in minutes" type="number" testid="runtime" value={b.runtime ? String(b.runtime) : ''} onChange={(v) => up({ runtime: Number(v) })} hint={whose('runtime')} />
          <Pick<Brief['fidelity']> label="Faithfulness" value={b.fidelity} onChange={(fidelity) => up({ fidelity })} options={[{ value: 'close', label: 'Close to the book' }, { value: 'balanced', label: 'Balanced' }, { value: 'free', label: 'Free' }]} hint={whose('fidelity')} />
        </div>
        <Text label="Audience" testid="audience" value={b.audience} onChange={(audience) => up({ audience })} hint={whose('audience')} />
        <Text label="Genre" testid="genre" value={b.genre} onChange={(genre) => up({ genre })} hint={whose('genre')} />
        <Text label="Tone" testid="tone" value={b.tone} onChange={(tone) => up({ tone })} hint={whose('tone')} />
        <Text label="Content boundaries" long value={b.boundaries} onChange={(boundaries) => up({ boundaries })} hint={`What the film should not show, or only suggest. ${whose('boundaries')}`} />
        <Text label="Production scope" long value={b.scope} onChange={(scope) => up({ scope })} hint={`Budget, locations, effects, cast size. ${whose('scope')}`} />
        <Text label="What must be in the film" long value={b.essentials} onChange={(essentials) => up({ essentials })} hint={whose('essentials')} />
        <Text label="Look of the film (optional)" long value={b.look ?? ''} onChange={(look) => up({ look })} hint={`Palette, period detail, realism, how people should be presented. ${b.locked?.includes('look') ? whose('look') : ''}`} />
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
        ) : <p className="muted">The AI model can suggest a runtime and a starting brief from the story bible. You can also fill in any field yourself.</p>}
        <p><Btn why={busy ?? locked} onClick={() => launch('brief', r ? { fresh: true } : {})}>{r ? 'Ask again' : 'Recommend a brief'}</Btn></p>
      </div>
    </div>
  );
}

function Items({ list, sel, choose, busy }: { list: PlanItem[]; sel: string; choose(id: string): void; busy?: string }) {
  const s = useSnap();
  const at = list.find((x) => x.id === sel) ?? list[0];
  const groups = s.plan!.sequences;
  const known = new Set(groups.map((g) => g.id));
  const line = (x: PlanItem) => (
    <button key={x.id} type="button" className="item" aria-current={x.id === at?.id} data-testid={`item-${x.id}`} onClick={() => choose(x.id)}>
      <span className="row between"><strong>{x.heading}</strong><span className="hint">{x.treatment === 'omitted' ? '' : `${x.minutes} min`}</span></span>
      <span>{x.whatHappens}</span>
      <span className="row"><Tag tone={TONE[x.treatment]}>{TREATMENT_LABEL[x.treatment]}</Tag>{x.major && <Tag>Major change</Tag>}{x.locked && <Tag tone="blue">Locked</Tag>}{x.byUser ? <Tag tone="blue">Written by you</Tag> : x.decision === 'approved' && x.decidedBy !== 'agents' && <Tag tone="blue">Approved by you</Tag>}{x.decision === 'rejected' && <Tag tone="red">Turned down</Tag>}{s.flags.some((f) => f.target === x.id && !f.cleared) && <Tag tone="amber">Check</Tag>}</span>
    </button>
  );
  if (!at) return <Empty title="Nothing here">{list === s.plan!.omissions ? 'The plan leaves nothing out.' : 'The plan has no scenes.'}</Empty>;
  return (
    <div className="panes two">
      <div className="pane list">
        {list === s.plan!.scenes ? <>{groups.map((g) => { const mine = list.filter((x) => x.sequence === g.id); return mine.length ? <section key={g.id}><h3 title={`${g.purpose} Turns on: ${g.turningPoint}`}>{g.title}</h3>{mine.map(line)}</section> : null; })}{list.filter((x) => !known.has(x.sequence)).map(line)}</> : list.map(line)}
      </div>
      <div className="pane detail"><Item key={at.id} x={at} busy={busy} choose={choose} /></div>
    </div>
  );
}

const LONG: [keyof PlanItem & ('whatHappens' | 'dramaticPurpose' | 'emotionalPurpose' | 'innerToOuter' | 'explanation' | 'cost' | 'gained' | 'experience' | 'design'), string][] = [
  ['whatHappens', 'What happens'], ['dramaticPurpose', 'What it does for the story'], ['emotionalPurpose', 'What it does to the audience'], ['experience', 'What the audience sees, understands and feels'], ['design', 'What it asks of appearance and wardrobe'], ['innerToOuter', 'How thought becomes something seen or heard'], ['explanation', 'Why it was handled this way'], ['gained', 'What is gained'], ['cost', 'What is lost'],
];

function Item({ x, busy, choose }: { x: PlanItem; busy?: string; choose(id: string): void }) {
  const s = useSnap();
  const id = s.meta.id;
  const [d, setD] = useState<PlanItem | null>(null);
  const out = x.treatment === 'omitted';
  const i = s.plan!.scenes.findIndex((y) => y.id === x.id);
  const flags = s.flags.filter((f) => f.target === x.id && !f.cleared);
  const mine = x.decision === 'approved' && x.decidedBy !== 'agents';
  const techniques = s.plan!.techniques?.filter((t) => s.derived.techniqueScenes[t.id]?.includes(x.id)) ?? [];
  const up = (p: Partial<PlanItem>) => { setD({ ...d!, ...p }); markUnsaved('item', true); };
  const stop = () => { setD(null); markUnsaved('item', false); };
  const rework = async (instruction?: string, chosen = false) => {
    const t = instruction ?? (await question({ title: `Rework ${x.id}`, body: 'Say what should change. The rest of the plan stays as it is.', input: { label: 'Instruction', required: true, long: true }, confirm: 'Continue' }));
    if (t) await launch('rework', { id: x.id, instruction: t, chosen, fresh: true }, `Rework ${x.id}`);
  };
  if (d) {
    return (
      <>
        <h2>Edit {x.id}</h2>
        <Text label="Scene heading" value={d.heading} onChange={(heading) => up({ heading })} />
        {LONG.map(([k, l]) => <Text key={k} long label={l} value={d[k] ?? ''} onChange={(v) => up({ [k]: v })} />)}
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
      <div className="row"><Tag tone={TONE[x.treatment]}>{TREATMENT_LABEL[x.treatment]}</Tag>{!out && <Tag>{x.minutes} min</Tag>}{x.major && <Tag tone="amber">Major change</Tag>}{x.characters.length > 0 && <span className="muted">{x.characters.join(', ')}</span>}{x.lead && <span className="hint">Led by the {agentName(x.lead)}</span>}</div>
      {flags.map((f) => <p key={f.id} className="callout amber">{f.reason}</p>)}
      <div className="row decide">
        <Btn kind={mine ? 'primary' : 'plain'} pressed={mine} why={busy} testid="agree" title={mine ? 'Leave it to the agents again' : 'Settles it by your own decision'} onClick={() => act(() => engine.decide(id, [x.id], mine ? 'pending' : 'approved'))}>{mine ? 'Approved by you' : 'Approve'}</Btn>
        <Btn kind={x.decision === 'rejected' ? 'danger' : 'plain'} pressed={x.decision === 'rejected'} why={busy} testid="turn-down" onClick={async () => { if (x.decision === 'rejected') return act(() => engine.decide(id, [x.id], 'pending')); const n = await question({ title: `Turn down ${x.id}?`, body: 'The agents replace it the next time they work on the plan.', input: { label: 'What is wrong with it (optional)', long: true }, confirm: 'Turn down' }); if (n !== null) await act(() => engine.decide(id, [x.id], 'rejected', n)); }}>{x.decision === 'rejected' ? 'Turned down' : 'Turn down'}</Btn>
        <Btn why={busy} onClick={() => rework()}>Ask for a change</Btn>
        <Btn why={busy} testid="edit-item" onClick={() => setD(structuredClone(x))}>Edit</Btn>
        <ItemButtons k="plan" id={x.id} name={x.id} locked={x.locked} lock={(on) => engine.lockItem(id, x.id, on)} />
        {flags.length > 0 && <Btn why={busy} onClick={() => act(() => engine.confirmScene(id, x.id, 'Checked in the plan'), 'Marked as checked')}>Still right</Btn>}
      </div>
      <dl>{LONG.map(([k, l]) => <Row key={k} k={l}>{x[k]}</Row>)}</dl>
      {x.beat && <><h3>Beat and timeline</h3><BeatRows b={x.beat} /></>}
      {x.visual && <><h3>Visual treatment</h3><VisualRows v={x.visual} /></>}
      {x.omission && <><h3>What it did in the book</h3><dl><Row k="Function">{x.omission.function}</Row><Row k="Where that survives">{x.omission.survives}</Row><Row k="Risk">{x.omission.risks}</Row><Row k="Smaller substitute">{x.omission.substitute}</Row></dl></>}
      {techniques.length > 0 && <><h3>Craft techniques used here</h3><div className="row">{techniques.map((t) => <button key={t.id} type="button" className="link" onClick={() => go('plan', { item: t.id })}>{TECHNIQUES.find((y) => y.id === t.id)?.label}</button>)}</div></>}
      {Object.values(x.consequences).some(Boolean) && <h3>Consequences</h3>}
      <dl><Row k="Continuity">{x.consequences.continuity}</Row><Row k="Pacing">{x.consequences.pacing}</Row><Row k="Character">{x.consequences.character}</Row><Row k="Later payoffs">{x.consequences.payoffs}</Row></dl>
      {x.alternatives.length > 0 && <><h3>Other ways to do it</h3>{x.alternatives.map((a, n) => <div key={n} className="alt"><strong>{a.title}</strong><p>{a.approach}</p><dl><Row k="Gains">{a.gain}</Row><Row k="Loses">{a.loss}</Row></dl><Btn small why={busy} onClick={() => rework(`Use this approach instead. ${a.title}: ${a.approach}`, true)}>Use this instead</Btn></div>)}</>}
      <h3>From the book</h3>
      <div className="row">{x.bookScenes.map((b) => { const y = s.records.scenes.find((z) => z.id === b); return <button key={b} type="button" className="link" onClick={() => y && set({ peek: y.from })}>{b}{y ? ` ${y.title}` : ''}</button>; })}</div>
      <Refs refs={x.refs} />
      {x.serves.length > 0 && <><h3>Carries from the story bible</h3><div className="row">{x.serves.map((e) => <button key={e} type="button" className="link" onClick={() => go('bible', { entry: e })}>{s.bible?.entries.find((y) => y.id === e)?.title ?? e}</button>)}</div></>}
      <Verdicts k="plan" id={x.id} />
      <Changed list={x.history} />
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

function Techniques({ sel }: { sel: string }) {
  const s = useSnap();
  const list = s.plan!.techniques ?? [];
  if (!list.length) return <Empty title="Not weighed yet">This plan was made before the four craft techniques were weighed. The agents weigh them the next time they work on the plan.</Empty>;
  return <div className="pad scroll"><p className="muted">Four techniques are weighed for every film. Leaving one alone is as good a result as using it.</p>{list.map((t) => <One key={t.id + t.history.length} t={t} open={t.id === sel} />)}</div>;
}
function One({ t, open }: { t: Technique; open: boolean }) {
  const s = useSnap();
  const id = s.meta.id;
  const busy = busyWhy(s);
  const info = TECHNIQUES.find((x) => x.id === t.id)!;
  const [d, setD] = useState<{ decision: Technique['decision']; finding: string } | null>(null);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (open) ref.current?.scrollIntoView({ block: 'start' }); }, []);
  const stop = () => { setD(null); markUnsaved('technique', false); };
  const up = (p: Partial<NonNullable<typeof d>>) => { setD({ ...d!, ...p }); markUnsaved('technique', true); };
  return (
    <article className="proposal" ref={ref} data-testid={`technique-${t.id}`}>
      <div className="row between"><h2>{info.label}</h2><div className="row"><Tag tone={t.decision === 'decline' ? 'ink' : 'green'}>{TECHNIQUE_DECISION[t.decision]}</Tag>{t.byUser && <Tag tone="blue">Decided by you</Tag>}</div></div>
      <p className="hint">{t.id}, led by the {agentName(t.lead)}</p>
      <p className="lead">{t.finding}</p>
      <dl>
        <Row k="Gained">{t.gained}</Row><Row k="Lost">{t.lost}</Row><Row k="Effect on the story">{t.effects}</Row>
        <Row k="People combined">{t.mergers.length > 0 && t.mergers.map((m) => <p key={m.film}><strong>{m.film}</strong> from {m.from.join(' and ')}. {m.why}</p>)}</Row>
        <Row k="Not in the book">{t.inventions.length > 0 && t.inventions.map((x) => <p key={x}>{x}</p>)}</Row>
        <Row k="Scenes it shapes">{!!s.derived.techniqueScenes[t.id]?.length && <span className="row">{s.derived.techniqueScenes[t.id].map((x) => <button key={x} type="button" className="link" onClick={() => go('plan', { item: x })}>{x}</button>)}</span>}</Row>
      </dl>
      <Refs refs={t.refs} />
      {d ? (
        <>
          <Pick<Technique['decision']> label="Your decision" value={d.decision} onChange={(decision) => up({ decision })} options={(['use', 'partly', 'decline'] as const).map((v) => ({ value: v, label: TECHNIQUE_DECISION[v] }))} />
          <Text long label="What the film should do" value={d.finding} testid="technique-finding" onChange={(finding) => up({ finding })} />
          <div className="row"><Btn kind="primary" testid="save-technique" why={busy ?? (d.finding.trim() ? undefined : 'Say what the film should do.')} onClick={async () => { if (await act(() => engine.setTechnique(id, t.key, d), 'Decided. The agents bring the plan into line with it.')) stop(); }}>Save my decision</Btn><Btn onClick={stop}>Cancel</Btn></div>
        </>
      ) : (
        <div className="row decide">
          <Btn small why={busy} testid="decide-technique" onClick={() => setD({ decision: t.decision, finding: t.finding })}>Decide myself</Btn>
          {t.byUser && <Btn small why={busy} onClick={() => act(() => engine.setTechnique(id, t.key, { release: true }), 'Left to the agents again')}>Leave it to the agents</Btn>}
          <ItemButtons k="plan" id={t.id} name={info.label.toLowerCase()} locked={t.locked} lock={(locked) => engine.setTechnique(id, t.key, { locked })} />
        </div>
      )}
      <Verdicts k="plan" id={t.id} />
      <Changed list={t.history} />
    </article>
  );
}
