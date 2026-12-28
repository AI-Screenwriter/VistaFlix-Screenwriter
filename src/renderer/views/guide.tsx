import { type ReactNode, useEffect, useRef, useState } from 'react';
import { flow, NONE_NEEDED, sceneClock, SOUND_LABEL } from '../../shared/guide';
import { GUIDE_TERMS, HEARD_LABEL } from '../../shared/labels';
import type { GuideSection, SceneDraft } from '../../shared/types';
import { BuildAgain, Changed, CouncilBar, ItemButtons, Verdicts } from '../council';
import { now } from '../script';
import { act, busyWhy, engine, go, launch, markUnsaved, mayLeave, notify, use, useSnap } from '../store';
import { Btn, Empty, Head, Pick, plural, Strip, Tabs, Tag, Text } from '../ui';

type Side = 'screenplay' | 'wardrobe' | 'review';

/** The two views of one film. The same scene stays open when you switch. */
export function FilmSwitch({ on, scene, whole, setWhole }: { on: 'script' | 'guide'; scene: string; whole: boolean; setWhole(v: boolean): void }) {
  const to = (v: 'script' | 'guide') => { if (v !== on) void go(v, { scene, whole }); };
  return (
    <>
      <div className="switch" role="group" aria-label="View of the film">
        <Btn small pressed={on === 'script'} testid="view-script" onClick={() => to('script')}>Professional Screenplay</Btn>
        <Btn small pressed={on === 'guide'} testid="view-guide" onClick={() => to('guide')}>Editor Guide</Btn>
      </div>
      <div className="switch" role="group" aria-label="How much to show">
        <Btn small pressed={!whole} testid="show-scene" onClick={() => setWhole(false)}>One scene</Btn>
        <Btn small pressed={whole} testid="show-whole" onClick={() => setWhole(true)}>Whole film</Btn>
      </div>
    </>
  );
}

/** What this guide stands for, in one sentence. It is worked out from the records, like the exported files. */
function useStanding() {
  const s = useSnap();
  const c = s.councils.guide;
  const old = s.derived.staleGuide.length;
  const same = !!s.consensus.revision && s.guide?.settled?.screenplay === s.consensus.revision;
  const approved = c.approved && !old && same;
  const film = s.consensus.revision ? `screenplay ${s.consensus.revision}` : 'a screenplay that has not been reviewed in its present form';
  return { approved, text: old ? `${plural(old, 'scene')} out of date. The guide does not match the present screenplay everywhere.` : `${c.revision ? `Guide ${c.revision}` : 'This guide'} explains ${film}. ${approved ? 'All six agents approved it for that screenplay.' : c.byUser ? 'You accepted it as it stands.' : 'It is not approved yet.'}` };
}

export function GuideView() {
  const s = useSnap();
  const focus = use((x) => x.focus);
  const film = s.approvedPlan?.scenes ?? [];
  const parts = new Map((s.guide?.sections ?? []).map((g) => [g.scene, g]));
  const [whole, setAll] = useState(!!focus.whole);
  const [side, setSide] = useState<Side>((focus.tab as Side) ?? 'screenplay');
  const [sel, setSel] = useState(focus.scene ?? film[0]?.id ?? '');
  const [edit, setEdit] = useState(false);
  const stand = useStanding();
  const busy = busyWhy(s);
  const id = s.meta.id;
  const stale = s.derived.staleGuide;
  const at = film.find((x) => x.id === sel) ?? film[0];
  const g = at && parts.get(at.id);
  const move = async (f: () => void) => { if (await mayLeave()) { setEdit(false); f(); } };
  const blocked = s.consensus.approved ? undefined : 'The guide explains an approved screenplay only. All six agents have to approve the present screenplay first.';
  const write = <Btn kind="primary" testid="write-guide" why={busy ?? blocked} onClick={() => launch('guide')}>Write the Editor Guide</Btn>;
  if (!film.length || !s.drafts.length) return <><Head title="Editor Guide" /><Empty title="There is no screenplay to explain yet">The guide says in plain words what each approved scene shows, who speaks, how they say it and what is heard. It is written once all six agents approve the screenplay.</Empty></>;
  const switcher = <FilmSwitch on="guide" scene={at!.id} whole={whole} setWhole={(v) => void move(() => setAll(v))} />;
  if (!s.guide?.sections.length) return <><Head title="Editor Guide">{switcher}{write}</Head><Empty title="Not written yet">{blocked ?? 'The screenplay is approved, so the guide can be written from it.'}</Empty></>;
  return (
    <>
      <Head title="Editor Guide" note={stand.text}>{switcher}</Head>
      <CouncilBar k="guide">
        <BuildAgain small what="Editor Guide" options={[
          { label: 'Only what is out of date', what: `${plural(stale.length, 'scene')} changed after the guide was written. Only ${stale.length === 1 ? 'that one is' : 'those are'} written again, then the six agents review what changed.`, why: blocked ?? (stale.length ? undefined : 'Every part matches the present screenplay.'), kind: 'guide', args: {}, title: 'Bring the Editor Guide up to date' },
          { label: `Only ${at!.id}`, what: 'This scene is explained again with a new request. Nothing else changes.', why: blocked ?? (g?.locked ? 'This scene is locked. Unlock it first.' : undefined), kind: 'guide', args: { scenes: [at!.id], fresh: true }, title: `Write the guide for ${at!.id} again` },
          { label: 'Every scene', what: 'The whole guide is written again. Scenes you locked are kept.', full: true, why: blocked, kind: 'guide', args: { scenes: film.filter((x) => !parts.get(x.id)?.locked).map((x) => x.id), fresh: true }, title: 'Write the whole Editor Guide again' },
        ]} />
      </CouncilBar>
      <Strip scenes={film.map((x) => ({ id: x.id, heading: x.heading, minutes: x.minutes, group: x.sequence, mark: !parts.has(x.id) ? 'missing' as const : stale.includes(`EG-${x.id}`) ? 'behind' as const : undefined }))} selected={at!.id} onSelect={(x) => void move(() => setSel(x))} />
      {whole ? <Whole film={film.map((x) => ({ id: x.id, heading: x.heading }))} parts={parts} stale={stale} at={at!.id} open={(x) => { setSel(x); setAll(false); }} /> : (
        <div className="panes script-panes">
          <div className="pane list narrow" role="navigation" aria-label="Scenes">
            {film.map((x, i) => { const y = parts.get(x.id); return <button key={x.id} type="button" className="item" aria-current={x.id === at!.id} data-testid={`guide-${x.id}`} onClick={() => move(() => setSel(x.id))}><strong>{i + 1}. {y?.place ?? x.heading}</strong><span className="row"><span className="hint">{x.id}</span>{!y && <Tag>Not written</Tag>}{stale.includes(`EG-${x.id}`) && y && <Tag tone="amber">Out of date</Tag>}{y?.locked && <Tag tone="blue">Locked</Tag>}</span></button>; })}
          </div>
          <div className="pane desk">
            {!g ? <Empty title="This scene has no guide yet" action={write} /> : edit ? <GuideForm key={g.id} g={g} done={() => setEdit(false)} /> : (
              <>
                <div className="desk-bar"><Btn small why={busy} testid="edit-guide" onClick={() => setEdit(true)}>Edit the instructions</Btn><ItemButtons k="guide" id={g.id} name={g.id} locked={g.locked} lock={(on) => engine.lockGuide(id, g.id, on)} /></div>
                <article className="paper plain-guide"><GuidePage g={g} stale={stale.includes(g.id)} /></article>
              </>
            )}
          </div>
          <div className="pane side-panel">
            <Tabs<Side> label="Beside the guide" value={side} onChange={setSide} tabs={[{ key: 'screenplay', label: 'Screenplay' }, { key: 'wardrobe', label: 'Wardrobe' }, { key: 'review', label: 'Review' }]} />
            {side === 'screenplay' ? <Parts d={s.drafts.find((x) => x.sceneId === at!.id)} /> : side === 'wardrobe' ? <Wardrobe scene={at!.id} /> : g ? <Reviewed g={g} /> : <p className="muted">Nothing to review yet.</p>}
          </div>
        </div>
      )}
    </>
  );
}

function Whole({ film, parts, stale, at, open }: { film: { id: string; heading: string }[]; parts: Map<string, GuideSection>; stale: string[]; at: string; open(id: string): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector(`[data-scene="${at}"]`)?.scrollIntoView({ block: 'start' }); }, [at]);
  return (
    <div className="pane desk solo" ref={ref}>
      <article className="paper plain-guide"><HowTo /></article>
      {film.map((x) => { const g = parts.get(x.id); return <article key={x.id} className="paper plain-guide" data-scene={x.id}>{g ? <GuidePage g={g} stale={stale.includes(g.id)} /> : <p className="gap">{x.id} {x.heading} has no guide yet.</p>}<Btn small kind="quiet" onClick={() => open(x.id)}>Open this scene</Btn></article>; })}
    </div>
  );
}

function HowTo() {
  return (
    <>
      <h2>How to use this guide</h2>
      <p>Each scene has the same scene ID as in the screenplay. Follow “What happens, in order” from top to bottom.</p>
      <p><strong>ACTION</strong> tells you what to show. <strong>DIALOGUE</strong> gives the exact words to use. Do not change them. <strong>DELIVERY</strong> tells you how the words are spoken. It is never part of the words.</p>
      <h3>Words you may see in the screenplay</h3>
      <dl className="terms">{GUIDE_TERMS.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
    </>
  );
}

const Block = ({ label, none, children }: { label: string; none?: boolean; children?: ReactNode }) => <section className="gblock"><h3>{label}</h3>{none ? <p className="muted">{NONE_NEEDED}</p> : children}</section>;

/** One scene for a video editor. Every kind of instruction has its own label, so nothing depends on color. */
export function GuidePage({ g, stale }: { g: GuideSection; stale?: boolean }) {
  const steps = flow(g);
  return (
    <>
      {stale && <p className="callout amber" role="note"><strong>OUT OF DATE.</strong> The screenplay or its wardrobe records changed after this was written for version {g.version} of the scene. Do not work from it until it is brought up to date.</p>}
      <h2>{g.scene}. {g.place}</h2>
      <Block label="Scene details"><dl className="gdetails"><div><dt>Time</dt><dd>{g.time}. {g.day}</dd></div><div><dt>People</dt><dd>{g.characters.join(', ') || 'Nobody'}</dd></div><div><dt>Length</dt><dd>{sceneClock(g.seconds)}</dd></div></dl></Block>
      <Block label="Scene goal"><p>{g.goal}</p></Block>
      <Block label="What to show" none={!g.show.length}><ul className="bullets">{g.show.map((x, i) => <li key={i}>{x.text}</li>)}</ul></Block>
      <Block label="What happens, in order" none={!steps.length}>
        <ol className="gflow">{steps.map((x, i) => (x.kind === 'action' ? <li key={i} className="gaction"><span className="glabel">Action {x.n}</span><p>{x.text}</p></li> : (
          <li key={i} className="gline"><span className="glabel">Dialogue</span><div><p className="gspeaker">{x.line.speaker}{HEARD_LABEL[x.line.heard] && <span> ({HEARD_LABEL[x.line.heard]})</span>}</p><p className="gwords">“{x.line.text}”</p>{x.line.delivery && <p className="gdelivery"><span className="glabel">Delivery</span> {x.line.delivery}</p>}</div></li>
        )))}</ol>
      </Block>
      <Block label="Sound" none={!g.sound.length}><ul className="bullets">{g.sound.map((x, i) => <li key={i}><strong>{SOUND_LABEL[x.kind]}:</strong> {x.what} <span className="gwhen">Starts: {x.starts} Stops: {x.stops}</span></li>)}</ul></Block>
      <Block label="Editing notes" none={!g.editing.length}><ul className="bullets">{g.editing.map((x, i) => <li key={i}>{x}</li>)}</ul></Block>
      <Block label="Continuity" none={!g.continuity.length}><ul className="bullets">{g.continuity.map((x, i) => <li key={i}><strong>{x.who}</strong>{x.outfit && <> (outfit <button type="button" className="link" onClick={() => go('design', { outfit: x.outfit })}>{x.outfit}</button>)</>}: {x.note}</li>)}</ul></Block>
    </>
  );
}

/** The scene as the guide refers to it, part by part. */
function Parts({ d }: { d?: SceneDraft }) {
  if (!d) return <p className="muted">This scene is not written.</p>;
  return (
    <>
      <p className="hint">The numbers are the parts that the instructions refer to.</p>
      <ol className="parts">{now(d).elements.map((e, i) => <li key={i} className={e.type}><span>{i + 1}</span>{e.text}</li>)}</ol>
      <Btn small onClick={() => go('script', { scene: d.sceneId })}>Open in the screenplay</Btn>
    </>
  );
}

export function Wardrobe({ scene }: { scene: string }) {
  const s = useSnap();
  const looks = s.design?.looks.filter((l) => l.scene === scene) ?? [];
  if (!looks.length) return <p className="muted">No wardrobe record for this scene.</p>;
  return <>{looks.map((l) => { const o = s.design!.outfits.find((x) => x.id === l.outfit); return <section key={l.id}><h3>{s.design!.characters.find((c) => c.id === l.character)?.name}, day {l.day}</h3><p><button type="button" className="link" onClick={() => go('design', { outfit: l.outfit })}>{l.outfit} {o?.name}</button></p><ul className="plain">{o?.garments.map((x) => <li key={x.piece}>{x.piece}, {x.description}</li>)}{l.hair && <li>Hair: {l.hair}</li>}{l.carries && <li>Carries: {l.carries}</li>}{l.entering.map((m) => <li key={m}>Already there: {m}</li>)}{l.leaving.filter((m) => !l.entering.includes(m)).map((m) => <li key={m}>From this scene on: {m}</li>)}</ul></section>; })}</>;
}

function Reviewed({ g }: { g: GuideSection }) {
  const s = useSnap();
  const hard = s.derived.guideHard[g.scene] ?? [];
  const grade = s.derived.guideGrade;
  return (
    <>
      <p>{g.id} explains version {g.version} of {g.scene}.{g.byUser && ' You changed it.'}</p>
      {grade !== null && <p className="hint">The whole guide reads at about grade {grade}, by a formula that counts words and syllables. The spoken lines are left out of the count. It is a guide to difficulty, not proof that every sentence is clear.</p>}
      {hard.length > 0 && <div className="callout amber"><strong>Long sentences to look at</strong><ul>{hard.map((h) => <li key={h}>{h}</li>)}</ul></div>}
      <Verdicts k="guide" id={g.id} />
      <Changed list={g.history} />
    </>
  );
}

const nums = (t: string) => [...new Set((t.match(/\d+/g) ?? []).map(Number))];
function GuideForm({ g, done }: { g: GuideSection; done(): void }) {
  const s = useSnap();
  type Row = { text: string; from: string };
  const rows = (a: { text: string; from: number[] }[]) => a.map((x) => ({ text: x.text, from: x.from.join(', ') }));
  const [x, setX] = useState({
    goal: g.goal, show: rows(g.show), actions: rows(g.actions), delivery: g.lines.map((l) => l.delivery), editing: g.editing.join('\n'),
    sound: g.sound.map((y) => ({ ...y, from: y.from.join(', ') })), continuity: g.continuity.filter((c) => !c.outfit).map(({ who, note }) => ({ who, note })),
  });
  const up = (p: Partial<typeof x>) => { setX({ ...x, ...p }); markUnsaved('guide', true); };
  const put = <T,>(a: T[], i: number, p: Partial<T>) => a.map((y, j) => (j === i ? { ...y, ...p } : y));
  const cut = <T,>(a: T[], i: number) => a.filter((_, j) => j !== i);
  const close = () => { markUnsaved('guide', false); done(); };
  const save = async () => {
    const r = await act(() => engine.saveGuide(s.meta.id, g.id, {
      goal: x.goal, show: x.show.map((y) => ({ text: y.text, from: nums(y.from) })), actions: x.actions.map((y) => ({ text: y.text, from: nums(y.from) })), delivery: x.delivery.flatMap((text, i) => (text.trim() ? [{ line: g.lines[i].n, text }] : [])),
      sound: x.sound.map((y) => ({ ...y, from: nums(y.from) })), editing: x.editing.split('\n'), continuity: x.continuity.filter((y) => y.note.trim()),
    }));
    if (!r) return;
    close();
    if (r.value.length) notify('why', 'Saved and locked. The app found something to look at.', r.value.join(' '));
    else notify('ok', 'Saved and locked');
  };
  const list = (k: 'show' | 'actions', label: string, add: string) => (
    <fieldset className="open"><legend>{label}</legend>
      {x[k].map((r: Row, i) => <div key={i} className="grow"><textarea aria-label={`${label} ${i + 1}`} value={r.text} onChange={(e) => up({ [k]: put(x[k], i, { text: e.target.value }) })} /><input aria-label="Parts of the scene" title="Parts of the scene this restates" value={r.from} onChange={(e) => up({ [k]: put(x[k], i, { from: e.target.value }) })} /><button type="button" className="x" aria-label="Remove" onClick={() => up({ [k]: cut(x[k], i) })}>×</button></div>)}
      <Btn small onClick={() => up({ [k]: [...x[k], { text: '', from: '' }] })}>{add}</Btn>
    </fieldset>
  );
  return (
    <div className="paper plain-guide">
      <h2>Edit {g.id}</h2>
      <p className="hint">Use short sentences and everyday words. The number beside an instruction names the parts of the scene it restates, shown at the right. An action goes where its first part stands in the scene. To change a story event or a spoken line, change the screenplay.</p>
      <Text long label="Scene goal" testid="guide-goal" value={x.goal} onChange={(goal) => up({ goal })} />
      {list('show', 'What to show', 'Add something to show')}
      {list('actions', 'Actions', 'Add an action')}
      <fieldset className="open"><legend>Delivery</legend>{g.lines.length ? g.lines.map((l, i) => <Text key={l.n} label={`${l.speaker}: “${l.text}”`} value={x.delivery[i]} onChange={(v) => up({ delivery: x.delivery.map((y, j) => (j === i ? v : y)) })} placeholder="How the line is spoken, if it needs saying" />) : <p className="muted">Nobody speaks in this scene.</p>}</fieldset>
      <fieldset className="open"><legend>Sound</legend>
        {x.sound.map((y, i) => <div key={i} className="note"><div className="grid2"><Text label="What is heard" value={y.what} onChange={(what) => up({ sound: put(x.sound, i, { what }) })} /><Pick label="Kind" value={y.kind} onChange={(kind) => up({ sound: put(x.sound, i, { kind }) })} options={(Object.keys(SOUND_LABEL) as (keyof typeof SOUND_LABEL)[]).map((v) => ({ value: v, label: SOUND_LABEL[v] }))} /><Text label="Starts" value={y.starts} onChange={(starts) => up({ sound: put(x.sound, i, { starts }) })} /><Text label="Stops" value={y.stops} onChange={(stops) => up({ sound: put(x.sound, i, { stops }) })} /><Text label="Parts of the scene" value={y.from} onChange={(from) => up({ sound: put(x.sound, i, { from }) })} /></div><Btn small onClick={() => up({ sound: cut(x.sound, i) })}>Remove this sound</Btn></div>)}
        <Btn small onClick={() => up({ sound: [...x.sound, { what: '', kind: 'effect', starts: '', stops: '', from: '' }] })}>Add a sound</Btn>
      </fieldset>
      <Text long label="Editing notes" value={x.editing} onChange={(editing) => up({ editing })} hint="One per line. Leave empty when none is needed." />
      <fieldset className="open"><legend>Continuity</legend><p className="hint">Outfits are added from the wardrobe records.</p>
        {x.continuity.map((y, i) => <div key={i} className="grow"><textarea aria-label={`Continuity note ${i + 1}`} value={y.note} onChange={(e) => up({ continuity: put(x.continuity, i, { note: e.target.value }) })} /><input aria-label="Who or what" value={y.who} onChange={(e) => up({ continuity: put(x.continuity, i, { who: e.target.value }) })} /><button type="button" className="x" aria-label="Remove" onClick={() => up({ continuity: cut(x.continuity, i) })}>×</button></div>)}
        <Btn small onClick={() => up({ continuity: [...x.continuity, { who: '', note: '' }] })}>Add a note</Btn>
      </fieldset>
      <div className="row"><Btn kind="primary" testid="save-guide" why={busyWhy(s) ?? (x.goal.trim() ? undefined : 'The scene goal cannot be empty.')} onClick={save}>Save and lock</Btn><Btn onClick={async () => { if (await mayLeave()) close(); }}>Cancel</Btn></div>
    </div>
  );
}
