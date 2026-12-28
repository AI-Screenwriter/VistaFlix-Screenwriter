import { useState } from 'react';
import { AGENTS, agentName, agentShort, DECISION_LABEL } from '../../shared/agents';
import { ARTIFACT_LABEL, BEAT_ROLE, KIND_OF_DECISION, LOOKBOOK_KIND, MANDATE_POINTS, ORIGIN_LABEL, OUTLINE_POINTS } from '../../shared/labels';
import type { AdaptationDecision, ArtifactKey, Beat, DecisionKind, HandoffKey, HandoffPoint, MovementNote, Visual } from '../../shared/types';
import { Changed, ItemButtons, Verdicts } from '../council';
import { act, busyWhy, engine, go, launch, markUnsaved, useSnap } from '../store';
import { Btn, Check, Empty, Pick, plural, Refs, Row, Tag, Text, when } from '../ui';

const TONE = { source: 'ink', interpretation: 'blue', choice: 'green' } as const;
const maker = { mandate: 'tone', outline: 'story', beats: 'structure', treatment: 'cinema' } as const;
const WHAT: Record<HandoffKey, string> = {
  mandate: 'Whose experience the film follows, what the audience may know, and the rules everyone after this keeps to.', outline: 'The spine of the film, and what becomes of every part of the book, with what that gives and costs.',
  beats: 'Every scene in order: what it does, on which day, and because of what.', treatment: 'What is seen and heard in each scene, before a line is written.',
};
const Mine = ({ x }: { x: { byUser?: boolean; locked?: boolean } }) => <>{x.byUser && <Tag tone="blue">Written by you</Tag>}{x.locked && <Tag tone="blue">Locked</Tag>}</>;

/** The four documents of the planning, each made by one expert from what the one before handed on. */
export function Document({ k }: { k: HandoffKey }) {
  const s = useSnap();
  const h = s.handoffs;
  const there = k === 'mandate' ? !!h.mandate : k === 'outline' ? !!h.outline : k === 'beats' ? !!s.plan?.scenes.some((x) => x.beat) : !!s.plan?.scenes.some((x) => x.visual);
  const n = AGENTS.findIndex((a) => a.key === maker[k]) + 1;
  const old = !h.mandate && s.plan?.approved?.by === 'agents';
  if (!there) {
    return (
      <Empty title={`${ARTIFACT_LABEL[k]}: not written yet`} action={old && k === 'mandate' ? <Btn why={busyWhy(s)} testid="write-mandate" onClick={() => launch('handoff', { artifact: 'mandate' }, 'Write the creative mandate')}>Write it now</Btn> : <Btn onClick={() => go('overview')}>Open the overview</Btn>}>
        {WHAT[k]} The {agentName(maker[k])} writes it, as number {n} of six.{' '}
        {old ? 'This plan was approved before there was such a document, and it stays approved without one. If you have it written, the plan and the screenplay are reviewed against it again.' : 'It is written by itself when the work goes on.'}
      </Empty>
    );
  }
  return (
    <div className="pad scroll" data-testid={`document-${k}`}>
      <p className="muted">{WHAT[k]} Written by the {agentName(maker[k])}, number {n} of six. The other five review it before anyone builds on it.</p>
      {k === 'mandate' ? <Mandate /> : k === 'outline' ? <Outline /> : k === 'beats' ? <Beats /> : <Treatment />}
    </div>
  );
}

function Mandate() {
  const { mandate: m } = useSnap().handoffs;
  return <><p className="lead">Primary lens: {m!.lens}</p>{MANDATE_POINTS.map((y) => { const x = m!.points.find((z) => z.key === y.key); return x && <Point key={x.id} k="mandate" x={x} label={y.label} lens={x.key === 'lens' ? m!.lens : undefined} />; })}</>;
}
function Outline() {
  const s = useSnap();
  const o = s.handoffs.outline!;
  const later = s.derived.laterChanges;
  const [kind, setKind] = useState('');
  const list = o.decisions.filter((d) => !kind || d.kind === kind);
  return (
    <>
      <h2>Story outline</h2>
      {OUTLINE_POINTS.map((y) => { const x = o.points.find((z) => z.key === y.key); return x && <Point key={x.id} k="outline" x={x} label={y.label} />; })}
      <div className="row between under"><h2>Adaptation decision register</h2><select aria-label="Kind of decision" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All {o.decisions.length} decisions</option>{[...new Set(o.decisions.map((d) => d.kind))].map((v) => <option key={v} value={v}>{KIND_OF_DECISION[v]}</option>)}</select></div>
      {later.length > 0 && <div className="callout"><p>The plan was corrected after this register was approved. The plan has the last word.</p><ul>{later.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      {list.map((d) => <Decision key={d.id} d={d} />)}
    </>
  );
}

const Buttons = ({ k, x, name, edit }: { k: ArtifactKey; x: { id: string; byUser?: boolean; locked?: boolean }; name: string; edit(): void }) => {
  const s = useSnap();
  const busy = busyWhy(s);
  return (
    <div className="row decide">
      <Btn small why={busy} testid={`edit-${x.id}`} onClick={edit}>Edit</Btn>
      {x.byUser && <Btn small why={busy} onClick={() => act(() => engine.saveHandoffItem(s.meta.id, x.id, { release: true }), 'Left to the agents again')}>Leave it to the agents</Btn>}
      <ItemButtons k={k} id={x.id} name={name} locked={x.locked} lock={(locked) => engine.saveHandoffItem(s.meta.id, x.id, { locked })} />
    </div>
  );
};

function Point({ k, x, label, lens }: { k: 'mandate' | 'outline'; x: HandoffPoint; label: string; lens?: string }) {
  const s = useSnap();
  const [d, setD] = useState<{ text: string; lens: string } | null>(null);
  const up = (p: Partial<NonNullable<typeof d>>) => { setD({ ...d!, ...p }); markUnsaved('handoff', true); };
  const stop = () => { setD(null); markUnsaved('handoff', false); };
  return (
    <article className="proposal" data-testid={`point-${x.id}`}>
      <div className="row between"><h3>{label}</h3><div className="row"><Tag tone={TONE[x.origin]}>{ORIGIN_LABEL[x.origin]}</Tag><Mine x={x} /></div></div>
      {d ? (
        <>
          {lens !== undefined && <Text label="Primary lens" value={d.lens} testid="lens" onChange={(v) => up({ lens: v })} hint="One person of the book, by name" />}
          <Text long label="What it says" value={d.text} testid="handoff-text" onChange={(text) => up({ text })} />
          <div className="row"><Btn small kind="primary" testid="save-handoff" why={busyWhy(s) ?? (d.text.trim() ? undefined : 'Write what the film should do.')} onClick={async () => { if (await act(() => engine.saveHandoffItem(s.meta.id, x.id, { text: d.text, ...(lens !== undefined && d.lens !== lens ? { lens: d.lens } : {}) }), 'Saved. The agents review what follows from it.')) stop(); }}>Save</Btn><Btn small onClick={stop}>Cancel</Btn></div>
        </>
      ) : <><p>{x.text}</p><Refs refs={x.refs} /><Buttons k={k} x={x} name={label.toLowerCase()} edit={() => setD({ text: x.text, lens: lens ?? '' })} /></>}
      <Verdicts k={k} id={x.id} /><Changed list={x.history} />
    </article>
  );
}

function Decision({ d: x }: { d: AdaptationDecision }) {
  const s = useSnap();
  const [d, setD] = useState<{ kind: DecisionKind; text: string } | null>(null);
  const up = (p: Partial<NonNullable<typeof d>>) => { setD({ ...d!, ...p }); markUnsaved('handoff', true); };
  const stop = () => { setD(null); markUnsaved('handoff', false); };
  return (
    <article className="proposal" data-testid={`decision-${x.id}`}>
      <div className="row between"><h3>{x.id} {x.title}</h3><div className="row"><Tag tone={x.kind === 'cut' ? 'red' : x.kind === 'retain' ? 'ink' : 'blue'}>{KIND_OF_DECISION[x.kind]}</Tag>{x.major && <Tag tone="amber">Major change</Tag>}<Mine x={x} /></div></div>
      {d ? (
        <>
          <Pick<DecisionKind> label="What becomes of it" value={d.kind} onChange={(kind) => up({ kind })} options={(Object.keys(KIND_OF_DECISION) as DecisionKind[]).map((v) => ({ value: v, label: KIND_OF_DECISION[v] }))} />
          <Text long label="What the film does with it" value={d.text} testid="handoff-text" onChange={(text) => up({ text })} />
          <div className="row"><Btn small kind="primary" testid="save-handoff" why={busyWhy(s) ?? (d.text.trim() ? undefined : 'Write what the film should do.')} onClick={async () => { if (await act(() => engine.saveHandoffItem(s.meta.id, x.id, d), s.plan ? 'Decided. The agents bring the plan into line with it.' : 'Decided')) stop(); }}>Save my decision</Btn><Btn small onClick={stop}>Cancel</Btn></div>
        </>
      ) : (
        <>
          <p>{x.what}</p>
          <dl><Row k="Why">{x.why}</Row><Row k="What it does in the book">{x.function}</Row><Row k="Gained">{x.gained}</Row><Row k="Lost">{x.lost}</Row><Row k="Effect elsewhere">{x.effects}</Row><Row k="What carries it">{x.preservedBy}</Row><Row k="Smaller substitute">{x.substitute}</Row><Row k="People">{x.people.join(', ')}</Row><Row k="Book scenes">{x.bookScenes.map((b) => `${b} ${s.records.scenes.find((y) => y.id === b)?.title ?? ''}`.trim()).join('; ')}</Row></dl>
          {x.alternatives.length > 0 && <details><summary>Other ways to do it</summary>{x.alternatives.map((a) => <p key={a.title}><strong>{a.title}</strong> {a.approach} Gains: {a.gain} Loses: {a.loss}</p>)}</details>}
          <Refs refs={x.refs} /><Buttons k="outline" x={x} name={x.id} edit={() => setD({ kind: x.kind, text: x.what })} />
        </>
      )}
      <Verdicts k="outline" id={x.id} /><Changed list={x.history} />
    </article>
  );
}

const Scene = ({ id }: { id: string }) => <button type="button" className="link" onClick={() => go('plan', { item: id })}>{id}</button>;
function Beats() {
  const p = useSnap().plan!;
  return (
    <>
      <p>{p.structureNote}</p>
      <table data-testid="beat-sheet"><thead><tr><th>Scene</th><th>Beat</th><th>Story time</th><th>Because of</th><th>Who knows what</th><th>Sets up, pays off</th></tr></thead>
        <tbody>{p.scenes.map((x) => <tr key={x.id}><td><Scene id={x.id} /><p>{x.heading}</p><p className="hint">{x.minutes} min</p></td><td>{x.beat ? <Tag>{BEAT_ROLE[x.beat.role]}</Tag> : <Tag tone="amber">Not placed yet</Tag>}<p>{x.whatHappens}</p></td><td>{x.beat?.day}<p className="hint">{x.beat?.elapsed}</p>{x.beat?.compression && <p className="muted">{x.beat.compression}</p>}</td><td>{x.beat?.cause}</td><td>{x.beat?.knowledge}</td><td>{x.beat?.threads}</td></tr>)}</tbody></table>
      <p className="hint">To change a scene, open it under Scenes.</p>
    </>
  );
}
export const VisualRows = ({ v }: { v: Visual }) => (
  <dl>
    <Row k="What is seen">{<ol className="plain">{v.actions.map((a, i) => <li key={i}>{a}</li>)}</ol>}</Row><Row k="Setting">{v.setting}</Row><Row k="Props">{v.props.join('; ')}</Row><Row k="Sound">{v.sound.length > 0 && v.sound.map((x) => <p key={x.cue}>{x.cue} <span className="muted">{x.purpose}</span></p>)}</Row>
    <Row k="Inner made visible">{v.inner.length > 0 && v.inner.map((x) => <p key={x.state}><span className="muted">{x.state}:</span> {x.shown}</p>)}</Row><Row k="Scene partner">{v.partners}</Row><Row k="Left unsaid">{v.silence}</Row><Row k="What speech has to do">{v.speech.join('; ')}</Row><Row k="Not in the book">{v.inventions.join('; ')}</Row>
  </dl>
);
export const BeatRows = ({ b }: { b: Beat }) => <dl><Row k="Beat">{BEAT_ROLE[b.role]}</Row><Row k="Story day">{b.day}</Row><Row k="Since the last scene">{b.elapsed}</Row><Row k="Because of">{b.cause}</Row><Row k="Who knows what">{b.knowledge}</Row><Row k="Sets up, pays off">{b.threads}</Row><Row k="Time shortened">{b.compression}</Row></dl>;
function Treatment() {
  const p = useSnap().plan!;
  return <>{p.scenes.map((x) => <article key={x.id} className="proposal"><h3><Scene id={x.id} /> {x.heading}</h3>{x.visual ? <VisualRows v={x.visual} /> : <p className="muted">Not written yet.</p>}<Refs refs={x.visual?.refs ?? []} /><Verdicts k="treatment" id={x.id} /></article>)}</>;
}

/** What one expert passed to the next, as it was at that moment. Nothing here is changed afterwards. */
export function HandoffRecords() {
  const s = useSnap();
  const all = s.handoffs.records;
  const [every, setEvery] = useState(false);
  if (!all.length) return <Empty title="Nothing has been handed on yet">Each time the council ends a review, the app records what was handed on, from which approved versions it was made, how the six voted, and what comes next.</Empty>;
  const list = (every ? all : all.filter((r, i) => all.findLastIndex((x) => x.artifact === r.artifact) === i)).slice().reverse();
  const tone = { approved: 'green', override: 'blue', inspect: 'amber', waiting: 'amber', limit: 'amber' } as const;
  return (
    <div className="pad scroll" data-testid="handoffs">
      <p className="muted">Each record shows the work as it stood when its review ended.</p>
      <Check checked={every} onChange={setEvery} testid="every-handoff">Show earlier records too ({all.length} in all)</Check>
      {list.map((r) => (
        <article key={r.id} className="proposal" data-testid={`handoff-${r.id}`}>
          <div className="row between"><h3>{r.position ? `${r.position}. ` : ''}{r.title}</h3><Tag tone={tone[r.outcome]}>{r.label}</Tag></div>
          <p className="hint">{r.id}, {when(r.at)}{r.revision ? `, revision ${r.revision}` : ''}, {agentName(r.expert)}</p>
          <dl>
            <Row k="Scope">{r.scope}</Row><Row k="Made from">{r.inputs.map((x) => `${x.artifact === 'screenplay' ? 'Screenplay' : ARTIFACT_LABEL[x.artifact]} ${x.revision ?? ''} (${x.label})`).join('; ')}</Row>
            <Row k="Votes">{r.votes && `For: ${r.votes.for.map(agentShort).join(', ') || 'nobody'}. Against: ${r.votes.against.map(agentShort).join(', ') || 'nobody'}.`}</Row>
            <Row k="What each answered">{!!r.outcomes?.length && r.outcomes.map((x) => <p key={x.agent}><strong>{agentShort(x.agent)}:</strong> {DECISION_LABEL[x.decision]}</p>)}</Row>
            <Row k="Findings">{r.findings.length > 0 && r.findings.map((x) => <p key={x}>{x}</p>)}</Row><Row k="Your decisions">{r.decisions.length > 0 && r.decisions.map((x) => <p key={x}>{x}</p>)}</Row><Row k="Reservations">{r.reservations.length > 0 && r.reservations.map((x) => <p key={x}>{x}</p>)}</Row><Row k="In the way">{r.blockers.length > 0 && r.blockers.map((x) => <p key={x}>{x}</p>)}</Row>
            <Row k="Covers">{[r.affected.scenes.length && plural(r.affected.scenes.length, 'scene'), r.affected.characters.length && plural(r.affected.characters.length, 'person', 'people'), r.affected.outfits.length && plural(r.affected.outfits.length, 'outfit'), r.sources.length && plural(r.sources.length, 'passage')].filter(Boolean).join(', ')}</Row><Row k="Next">{r.next}</Row>
          </dl>
        </article>
      ))}
    </div>
  );
}

// ---------- The final design package ----------

const NotYet = ({ what }: { what: string }) => {
  const s = useSnap();
  const why = busyWhy(s) ?? (!s.drafts.length || s.drafts.length < (s.approvedPlan?.scenes.length ?? 1) ? 'It describes the finished scenes, so the screenplay has to be written first.' : undefined);
  return <Empty title={`${what}: not written yet`} action={<Btn why={why} testid="write-package" onClick={() => launch('design', { package: true }, 'Write the lookbook and the movement notes')}>Write the lookbook and movement notes</Btn>}>The last of the six experts writes it from the approved screenplay, before the Editor Guide.</Empty>;
};
export function Lookbook() {
  const s = useSnap();
  const list = s.design!.lookbook ?? [];
  const [edit, setEdit] = useState('');
  const [text, setText] = useState('');
  const stop = () => { setEdit(''); markUnsaved('handoff', false); };
  if (!list.length) return <NotYet what="Lookbook" />;
  return <div className="pad scroll">{(['setting', 'motif', 'palette'] as const).map((k) => { const mine = list.filter((x) => x.kind === k); return mine.length > 0 && <section key={k}><h2>{{ setting: 'Settings', motif: 'Motifs', palette: 'Palettes' }[k]}</h2>{mine.map((x) => (
    <article key={x.id} className="proposal" data-testid={`look-entry-${x.id}`}>
      <div className="row between"><h3>{x.name}</h3><div className="row"><Tag>{LOOKBOOK_KIND[x.kind]}</Tag><Tag tone={TONE[x.origin]}>{ORIGIN_LABEL[x.origin]}</Tag><Mine x={x} /></div></div>
      {edit === x.id ? <><Text long label="What it looks like" value={text} testid="handoff-text" onChange={(v) => { setText(v); markUnsaved('handoff', true); }} /><div className="row"><Btn small kind="primary" testid="save-handoff" why={busyWhy(s) ?? (text.trim() ? undefined : 'Describe it.')} onClick={async () => { if (await act(() => engine.saveHandoffItem(s.meta.id, x.id, { text }), 'Saved and locked')) stop(); }}>Save and lock</Btn><Btn small onClick={stop}>Cancel</Btn></div></>
        : <><p>{x.text}</p><p className="hint">{x.scenes.length ? x.scenes.join(', ') : 'The whole film'}</p><Refs refs={x.refs} /><Buttons k="design" x={x} name={`"${x.name}"`} edit={() => { setText(x.text); setEdit(x.id); }} /></>}
      <Verdicts k="design" id={x.id} /><Changed list={x.history} />
    </article>
  ))}</section>; })}</div>;
}
const NOTE = [['blocking', 'Where people are and how they move'], ['entrances', 'Who comes and goes'], ['interactions', 'Between people'], ['choreography', 'To rehearse'], ['camera', 'Camera, where the story depends on it']] as const;
export function Movement() {
  const s = useSnap();
  const list = s.design!.movement ?? [];
  const [d, setD] = useState<MovementNote | null>(null);
  const up = (p: Partial<MovementNote>) => { setD({ ...d!, ...p }); markUnsaved('handoff', true); };
  const stop = () => { setD(null); markUnsaved('handoff', false); };
  const lines = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean);
  if (!list.length) return <NotYet what="Movement notes" />;
  return <div className="pad scroll">{list.map((x) => (
    <article key={x.id} className="proposal" data-testid={`movement-${x.id}`}>
      <div className="row between"><h3><button type="button" className="link" onClick={() => go('script', { scene: x.scene })}>{x.scene}</button> {s.plan?.scenes.find((y) => y.id === x.scene)?.heading}</h3><div className="row">{s.derived.packageGaps.includes(x.id) && <Tag tone="amber">Out of date</Tag>}<Mine x={x} /></div></div>
      {d?.id === x.id ? (
        <>
          {NOTE.map(([k, l]) => <Text key={k} long label={l} value={d[k]} testid={`note-${k}`} onChange={(v) => up({ [k]: v })} />)}
          <Text long label="Has to match" value={d.required.join('\n')} onChange={(v) => up({ required: v.split('\n') })} hint="One per line" /><Text long label="May be left out" value={d.optional.join('\n')} onChange={(v) => up({ optional: v.split('\n') })} hint="One per line" />
          <div className="row"><Btn small kind="primary" testid="save-handoff" why={busyWhy(s)} onClick={async () => { const { blocking, entrances, interactions, choreography, camera } = d; if (await act(() => engine.saveHandoffItem(s.meta.id, x.id, { note: { blocking, entrances, interactions, choreography, camera, required: lines(d.required.join('\n')), optional: lines(d.optional.join('\n')) } }), 'Saved and locked')) stop(); }}>Save and lock</Btn><Btn small onClick={stop}>Cancel</Btn></div>
        </>
      ) : <><dl>{NOTE.map(([k, l]) => <Row key={k} k={l}>{x[k]}</Row>)}<Row k="Has to match">{x.required.join('; ')}</Row><Row k="May be left out">{x.optional.join('; ')}</Row></dl><Buttons k="design" x={x} name={`the movement in ${x.scene}`} edit={() => setD(structuredClone(x))} /></>}
      <Verdicts k="design" id={x.id} /><Changed list={x.history} />
    </article>
  ))}</div>;
}
export function Sheets() {
  const s = useSnap();
  const list = s.derived.sheets;
  if (!list.length) return <Empty title="No continuity sheets yet">There is one for each scene of the approved plan.</Empty>;
  return (
    <div className="pad scroll" data-testid="sheets">
      <p className="muted">The app puts each sheet together from the approved wardrobe, movement notes, beat sheet and screenplay. To change one, change the record behind it.</p>
      {s.derived.documentFaults.length > 0 && <div className="callout amber"><p>The documents do not agree everywhere.</p><ul>{s.derived.documentFaults.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      {list.map((x) => <section key={x.scene} className="dayblock"><h2>{x.scene} {x.heading}</h2><p className="hint">{x.day}. Since the scene before: {x.elapsed}</p>
        {x.people.length > 0 && <table><thead><tr><th>Person</th><th>Wears</th><th>At the start</th><th>At the end</th><th>Hair</th><th>Carries</th></tr></thead><tbody>{x.people.map((p) => <tr key={p.name + p.outfit}><td>{p.name}</td><td>{p.outfit}</td><td>{p.entering}{p.cleared && <p className="hint">Gone: {p.cleared}</p>}</td><td>{p.leaving}</td><td>{p.hair}</td><td>{p.carries}</td></tr>)}</tbody></table>}
        <dl><Row k="Props">{x.props.join('; ')}</Row><Row k="Has to match">{x.required.join('; ')}</Row><Row k="May be left out">{x.optional.join('; ')}</Row><Row k="Changes in the scene">{x.changes.join('; ')}</Row><Row k="Who knows what afterwards">{x.knowledge.join('; ')}</Row></dl></section>)}
    </div>
  );
}
