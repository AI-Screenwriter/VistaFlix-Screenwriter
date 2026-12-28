import { useState } from 'react';
import { settledLabel } from '../../shared/approval';
import { FEATURES, ORIGIN_LABEL } from '../../shared/labels';
import type { CharacterDesign, DesignDetail, Outfit, SceneLook } from '../../shared/types';
import { BuildAgain, by, Changed, CouncilBar, ItemButtons, Verdicts } from '../council';
import { act, busyWhy, engine, go, launch, markUnsaved, mayLeave, notify, question, use, useSnap } from '../store';
import { Lookbook, Movement, Sheets } from './documents';
import { Btn, Empty, Head, parseRefs, Pick, plural, refLines, refProblem, Refs, RefsInput, Row, Tabs, Tag, Text, when } from '../ui';

type Tab = 'people' | 'scenes' | 'days' | 'lookbook' | 'movement' | 'sheets' | 'checks';
const TONE = { source: 'ink', interpretation: 'blue', choice: 'green' } as const;
const Origin = ({ of }: { of: DesignDetail['origin'] }) => <Tag tone={TONE[of]}>{ORIGIN_LABEL[of]}</Tag>;
const useDesign = () => useSnap().design!;
const lines = (a: string[]) => a.join('\n');
const split = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean);

export function DesignView() {
  const s = useSnap();
  const focus = use((x) => x.focus);
  const [tab, setTab] = useState<Tab>((focus.tab as Tab) ?? (focus.scene ? 'scenes' : 'people'));
  const d = s.design;
  const st = s.status.stages.find((x) => x.key === 'design')!;
  const busy = busyWhy(s);
  const people = d?.characters.filter((c) => !c.absent) ?? [];
  const [who, setWho] = useState(d?.outfits.find((o) => o.id === focus.outfit)?.character ?? focus.character ?? people[0]?.id ?? '');
  const person = d?.characters.find((c) => c.id === who) ?? people[0];
  const start = <Btn kind="primary" why={busy ?? (st.state === 'locked' ? 'The story bible has to be approved first.' : undefined)} onClick={() => launch('design')}>Design the characters</Btn>;
  if (!d || !people.length) return <><Head title="Characters and wardrobe">{start}</Head><Empty title="No designs yet">For each person: what the book says about how they look, what the film chooses where the book is silent, what they own and wear, and how clothes, marks and injuries carry from scene to scene.</Empty></>;
  const stale = s.derived.staleLooks.length;
  const missing = !d.looks.length && !!s.plan;
  const move = async (f: () => void) => { if (await mayLeave()) f(); };
  return (
    <>
      <Head title="Characters and wardrobe" note="What the book says is kept apart from what the film chooses. Anything you set or lock stays as it is.">
        <BuildAgain what="characters and wardrobe" options={[
          { label: missing ? 'What people wear in each scene' : 'Only what is out of date', what: missing ? 'The outfits exist. Now each person is dressed for each scene of the plan.' : `${plural(stale, 'wardrobe record')} no longer ${stale === 1 ? 'fits its scene' : 'fit their scenes'}. Only those are made again.`, why: missing || stale ? undefined : 'Every record fits its scene.', kind: 'design', args: {}, title: 'Bring the wardrobe up to date' },
          ...(person ? [{ label: person.name, what: 'This person is designed again. Features and outfits you locked are kept. Nobody else changes.', kind: 'design' as const, args: { characters: [person.id], fresh: true }, title: `Design ${person.name} again` }] : []),
          { label: 'Everyone, and every scene', what: 'All people are designed again and dressed again for every scene.', full: true, kind: 'design', args: { characters: people.map((c) => c.id), looks: [...new Set(d.looks.map((l) => l.scene))], fresh: true }, title: 'Design everyone again' },
        ]} />
      </Head>
      <CouncilBar k="design" />
      <Tabs<Tab> label="Characters and wardrobe" value={tab} onChange={(t) => void move(() => setTab(t))} tabs={[{ key: 'people', label: 'By character', count: people.length }, { key: 'scenes', label: 'By scene' }, { key: 'days', label: 'By story day' }, { key: 'lookbook', label: 'Lookbook', count: d.lookbook?.length }, { key: 'movement', label: 'Movement notes', count: d.movement?.length }, { key: 'sheets', label: 'Continuity sheets', count: s.derived.sheets.length }, { key: 'checks', label: 'Continuity checks', count: s.derived.lookFaults.length }]} />
      {tab === 'people' ? (
        <div className="panes two">
          <div className="pane list">{d.characters.map((c) => <button key={c.id} type="button" className={`item ${c.absent ? 'out' : ''}`} aria-current={c.id === person?.id} data-testid={`person-${c.id}`} onClick={() => move(() => setWho(c.id))}><strong>{c.name}</strong><span>{c.role}</span>{c.absent && <span className="row"><Tag>Not in the film now</Tag></span>}</button>)}</div>
          <div className="pane detail">{person && <Person key={person.id} c={person} outfit={focus.outfit} />}</div>
        </div>
      ) : tab === 'scenes' ? <Scenes first={focus.scene} /> : tab === 'days' ? <Days /> : tab === 'lookbook' ? <Lookbook /> : tab === 'movement' ? <Movement /> : tab === 'sheets' ? <Sheets /> : <Checks />}
    </>
  );
}

function Person({ c, outfit }: { c: CharacterDesign; outfit?: string }) {
  const s = useSnap();
  const d = useDesign();
  const id = s.meta.id;
  const busy = busyWhy(s);
  const [edit, setEdit] = useState<string | null>(null);
  const [dress, setDress] = useState<Outfit | null>(null);
  const looks = inOrder(s.plan?.scenes.map((x) => x.id) ?? [], d.looks.filter((l) => l.character === c.id));
  const outfits = d.outfits.filter((o) => o.character === c.id);
  const free = FEATURES.filter((f) => !c.film.some((x) => x.feature === f));
  const blank = (): Outfit => ({ id: '', character: c.id, name: '', garments: [], palette: [], footwear: '', accessories: '', grooming: '', why: '', origin: 'choice', refs: [], history: [] });
  return (
    <>
      <div className="row between"><h2>{c.name}</h2><div className="row"><ItemButtons k="design" id={c.id} name={c.name} /></div></div>
      <p className="hint">{c.id}{c.aliases.length > 0 && `, also called ${c.aliases.join(', ')}`}{c.approved && `. ${settledLabel(c.approved)} ${when(c.approved.at)}`}</p>
      <p className="lead">{c.personality}</p>
      <dl><Row k="Background">{c.background}</Row><Row k="Known at a glance by">{c.signature}</Row><Row k="Wardrobe approach">{c.approach}</Row><Row k="Colors">{c.palette.join(', ')}</Row><Row k="How they change">{c.changes}</Row>
        <Row k="Must not show yet">{c.withhold.length > 0 && c.withhold.map((w) => <p key={w.what}>{w.what}, {w.until ? `until ${w.until}` : 'nowhere in this film'}</p>)}</Row>
        <Row k="In the story bible">{c.entries.length > 0 && <span className="row">{c.entries.map((e) => <button key={e} type="button" className="link" onClick={() => go('bible', { entry: e })}>{s.bible?.entries.find((x) => x.id === e)?.title ?? e}</button>)}</span>}</Row></dl>

      <h3>What the book says about how they look</h3>
      {c.source.length ? c.source.map((f) => <div key={f.feature + f.value} className="note"><div className="row"><strong>{f.feature}</strong><Origin of={f.origin} /></div><p>{f.value}</p><Refs refs={f.refs} /></div>) : <p className="muted">The supplied text says nothing about it.</p>}

      <h3>How they look in the film</h3>
      {c.film.map((f) => (edit === f.feature ? <Feature key={f.feature} c={c} f={f} done={() => setEdit(null)} /> : (
        <div key={f.feature} className="note" data-testid={`feature-${f.feature}`}>
          <div className="row between"><div className="row"><strong>{f.feature}</strong><Origin of={f.origin} />{f.locked && <Tag tone="blue">Locked</Tag>}</div>
            <div className="row">
              <Btn small kind="quiet" why={busy} testid="edit-feature" onClick={() => setEdit(f.feature)}>Change</Btn>
              <Btn small kind="quiet" pressed={!!f.locked} testid="lock-feature" why={busy} onClick={() => act(() => engine.lockFeature(id, c.id, f.feature, !f.locked))}>{f.locked ? 'Unlock' : 'Lock'}</Btn>
              <Btn small kind="quiet" why={busy} onClick={async () => { const n = await question({ title: `Turn down this ${f.feature.toLowerCase()}?`, body: `"${f.value}" is remembered and not proposed again. The agents propose something else the next time they work.`, input: { label: 'What is wrong with it (optional)', long: true }, confirm: 'Turn down' }); if (n !== null) await act(() => engine.rejectFeature(id, c.id, f.feature, n), 'Turned down. The agents will propose something else.'); }}>Turn down</Btn>
            </div></div>
          <p>{f.value}</p><p className="muted">{f.why}</p>{f.refs.length > 0 && <Refs refs={f.refs} />}
        </div>
      )))}
      {edit === '' ? <Feature c={c} f={{ feature: free[0], value: '', why: '', origin: 'choice', refs: [] }} free={free} done={() => setEdit(null)} /> : <Btn small why={busy ?? (free.length ? undefined : 'Every feature is already described.')} onClick={() => setEdit('')}>Add a feature</Btn>}
      {c.rejected.length > 0 && <details><summary>Turned down ({c.rejected.length})</summary><ul className="plain">{c.rejected.map((r, i) => <li key={i}><strong>{r.feature}</strong> {r.value} <span className="muted">{r.why}</span></li>)}</ul></details>}

      <div className="row between under"><h3>What they wear</h3><Btn small why={busy} testid="add-outfit" onClick={() => setDress(blank())}>Add an outfit</Btn></div>
      {dress && !dress.id && <OutfitForm from={dress} done={() => setDress(null)} />}
      {outfits.map((o) => (dress?.id === o.id ? <OutfitForm key={o.id} from={o} done={() => setDress(null)} /> : <OutfitCard key={o.id} o={o} open={o.id === outfit} edit={() => setDress(o)} looks={looks} />))}
      {!outfits.length && !dress && <p className="muted">No outfit yet.</p>}

      <h3>Through the film</h3>
      {looks.length ? <LookTable list={looks} cols={['scene', 'day']} /> : <p className="muted">Not mapped to scenes yet.</p>}
      <Verdicts k="design" id={c.id} />
      <Changed list={c.history} />
    </>
  );
}

function Feature({ c, f, free, done }: { c: CharacterDesign; f: DesignDetail; free?: string[]; done(): void }) {
  const s = useSnap();
  const [x, setX] = useState({ feature: f.feature, value: f.value, why: '', origin: f.origin });
  const [refs, setRefs] = useState(refLines(f.refs));
  const up = (p: Partial<typeof x>) => { setX({ ...x, ...p }); markUnsaved('feature', true); };
  const close = () => { markUnsaved('feature', false); done(); };
  const parsed = parseRefs(refs);
  return (
    <div className="note">
      {free ? <Pick label="Feature" value={x.feature} onChange={(feature) => up({ feature })} options={free.map((v) => ({ value: v, label: v }))} /> : <strong>{f.feature}</strong>}
      <Text long label="What it is" value={x.value} testid="feature-value" onChange={(value) => up({ value })} />
      <Text label="Why (optional)" value={x.why} onChange={(why) => up({ why })} />
      <Pick<DesignDetail['origin']> label="Where it comes from" value={x.origin} onChange={(origin) => up({ origin })} options={(['choice', 'interpretation', 'source'] as const).map((v) => ({ value: v, label: ORIGIN_LABEL[v] }))} />
      {x.origin !== 'choice' && <RefsInput value={refs} onChange={(v) => { setRefs(v); markUnsaved('feature', true); }} />}
      <div className="row"><Btn small kind="primary" testid="save-feature" why={busyWhy(s) ?? (!x.value.trim() ? 'Describe the feature.' : x.origin !== 'choice' ? refProblem(parsed) : undefined)} onClick={async () => { if (await act(() => engine.saveFeature(s.meta.id, c.id, { ...x, refs: x.origin === 'choice' ? [] : parsed }), 'Saved and locked')) close(); }}>Save and lock</Btn><Btn small onClick={close}>Cancel</Btn></div>
    </div>
  );
}

function OutfitCard({ o, open, edit, looks }: { o: Outfit; open?: boolean; edit(): void; looks: SceneLook[] }) {
  const s = useSnap();
  const id = s.meta.id;
  const worn = looks.filter((l) => l.outfit === o.id);
  return (
    <details className="outfit" open={open || undefined} data-testid={`outfit-${o.id}`}>
      <summary>{o.name} <span className="hint">{o.id}, {worn.length ? worn.map((l) => l.scene).join(', ') : 'not worn in any scene'}</span> {o.locked && <Tag tone="blue">Locked</Tag>}</summary>
      <div className="row"><Origin of={o.origin} />{o.approved && <span className="hint">{by(o.approved.by)} approved it {when(o.approved.at)}</span>}</div>
      <dl>{o.garments.map((g) => <Row key={g.piece} k={g.piece}>{g.description}</Row>)}<Row k="Footwear">{o.footwear}</Row><Row k="Accessories">{o.accessories}</Row><Row k="Hair and grooming">{o.grooming}</Row><Row k="Colors">{o.palette.join(', ')}</Row><Row k="Why they wear it">{o.why}</Row></dl>
      {o.refs.length > 0 && <Refs refs={o.refs} />}
      <div className="row"><Btn small why={busyWhy(s)} testid="edit-outfit" onClick={edit}>Edit</Btn><ItemButtons k="design" id={o.id} name={`"${o.name}"`} locked={o.locked} lock={(on) => engine.lockOutfit(id, o.id, on)} /></div>
      <Verdicts k="design" id={o.id} />
      <Changed list={o.history} />
    </details>
  );
}

function OutfitForm({ from, done }: { from: Outfit; done(): void }) {
  const s = useSnap();
  const [o, setO] = useState(from);
  const [pieces, setPieces] = useState(from.garments.map((g) => `${g.piece}: ${g.description}`).join('\n'));
  const [colors, setColors] = useState(from.palette.join(', '));
  const [refs, setRefs] = useState(refLines(from.refs));
  const up = (p: Partial<Outfit>) => { setO({ ...o, ...p }); markUnsaved('outfit', true); };
  const garments = split(pieces).map((l) => { const [piece, ...rest] = l.split(':'); return { piece: piece.trim(), description: rest.join(':').trim() }; });
  const parsed = parseRefs(refs);
  const close = () => { markUnsaved('outfit', false); done(); };
  return (
    <div className="note">
      <Text label="Name" testid="outfit-name" value={o.name} onChange={(name) => up({ name })} />
      <Text long label="Garments" testid="outfit-garments" value={pieces} onChange={(v) => { setPieces(v); markUnsaved('outfit', true); }} hint="One per line, such as Coat: long, dark wool, worn at the cuffs" />
      <div className="grid2"><Text label="Footwear" value={o.footwear} onChange={(footwear) => up({ footwear })} /><Text label="Colors" value={colors} onChange={(v) => { setColors(v); markUnsaved('outfit', true); }} hint="Separate with commas" /></div>
      <Text label="Accessories and carried items" value={o.accessories} onChange={(accessories) => up({ accessories })} />
      <Text label="Hair, makeup and grooming" value={o.grooming} onChange={(grooming) => up({ grooming })} />
      <Text long label="Why they wear it" testid="outfit-why" value={o.why} onChange={(why) => up({ why })} />
      <Pick<Outfit['origin']> label="Where it comes from" value={o.origin} onChange={(origin) => up({ origin })} options={(['choice', 'interpretation', 'source'] as const).map((v) => ({ value: v, label: ORIGIN_LABEL[v] }))} />
      {o.origin !== 'choice' && <RefsInput value={refs} onChange={(v) => { setRefs(v); markUnsaved('outfit', true); }} />}
      <div className="row"><Btn small kind="primary" testid="save-outfit" why={busyWhy(s) ?? (!o.name.trim() ? 'Give the outfit a name.' : !garments.length ? 'List at least one garment.' : o.origin !== 'choice' ? refProblem(parsed) : undefined)} onClick={async () => { if (await act(() => engine.saveOutfit(s.meta.id, { ...o, garments, palette: colors.split(',').map((x) => x.trim()).filter(Boolean), refs: o.origin === 'choice' ? [] : parsed }), 'Saved and locked')) close(); }}>Save and lock</Btn><Btn small onClick={close}>Cancel</Btn></div>
    </div>
  );
}

const inOrder = (order: string[], list: SceneLook[]) => list.slice().sort((a, b) => order.indexOf(a.scene) - order.indexOf(b.scene));
const State = ({ l }: { l: SceneLook }) => (
  <>
    {l.entering.length > 0 && <p><span className="muted">At the start:</span> {l.entering.join('; ')}</p>}
    {l.cleared.map((x) => <p key={x.mark}><span className="muted">Gone:</span> {x.mark}, {x.how}</p>)}
    {l.changes && <p><span className="muted">Changes:</span> {l.changes}</p>}
    {l.leaving.length > 0 && <p><span className="muted">At the end:</span> {l.leaving.join('; ')}</p>}
    {l.reason && <p><span className="muted">Why this outfit:</span> {l.reason}</p>}
  </>
);

function LookTable({ list, cols }: { list: SceneLook[]; cols: ('scene' | 'day' | 'who')[] }) {
  const s = useSnap();
  const d = useDesign();
  const id = s.meta.id;
  const busy = busyWhy(s);
  const [edit, setEdit] = useState('');
  return (
    <table className="looks">
      <thead><tr>{cols.includes('scene') && <th>Scene</th>}{cols.includes('day') && <th>Story day</th>}{cols.includes('who') && <th>Person</th>}<th>Wears</th><th>Hair, carried items</th><th>State of clothes and skin</th><th><span className="sr">Actions</span></th></tr></thead>
      <tbody>{list.map((l) => {
        if (edit === l.id) return <tr key={l.id}><td colSpan={cols.length + 4}><LookForm l={l} done={() => setEdit('')} /></td></tr>;
        const o = d.outfits.find((x) => x.id === l.outfit);
        const faults = s.derived.lookFaults.filter((f) => f.item === l.id);
        return (
          <tr key={l.id} data-testid={`look-${l.id}`}>
            {cols.includes('scene') && <td><button type="button" className="link" onClick={() => go('script', { scene: l.scene })}>{l.scene}</button><p className="hint">{l.time}{l.weather && `, ${l.weather}`}</p></td>}
            {cols.includes('day') && <td>{l.day}{l.strand !== 'main' && <p className="hint">{l.strand}</p>}</td>}
            {cols.includes('who') && <td>{d.characters.find((c) => c.id === l.character)?.name}<p className="hint">{l.activity}</p></td>}
            <td><button type="button" className="link" onClick={() => go('design', { outfit: l.outfit, character: l.character, tab: 'people' })}>{o?.name ?? 'Unknown outfit'}</button><p className="hint">{l.outfit}</p>{s.derived.staleLooks.includes(l.id) && <Tag tone="amber">Out of date</Tag>}{l.locked && <Tag tone="blue">Locked</Tag>}</td>
            <td>{l.hair}{l.carries && <p><span className="muted">Carries:</span> {l.carries}</p>}</td>
            <td><State l={l} />{faults.map((f) => <p key={f.text} className="fault">{f.text}</p>)}</td>
            <td><div className="row"><Btn small kind="quiet" why={busy} testid={`edit-${l.id}`} onClick={() => setEdit(l.id)}>Edit</Btn><Btn small kind="quiet" pressed={!!l.locked} why={busy} onClick={() => act(() => engine.lockLook(id, l.id, !l.locked))}>{l.locked ? 'Unlock' : 'Lock'}</Btn></div></td>
          </tr>
        );
      })}</tbody>
    </table>
  );
}

function LookForm({ l, done }: { l: SceneLook; done(): void }) {
  const s = useSnap();
  const d = useDesign();
  const [x, setX] = useState(l);
  const [entering, setIn] = useState(lines(l.entering));
  const [leaving, setOut] = useState(lines(l.leaving));
  const [cleared, setGone] = useState(l.cleared.map((c) => `${c.mark}: ${c.how}`).join('\n'));
  const dirty = <T,>(f: (v: T) => void) => (v: T) => { f(v); markUnsaved('look', true); };
  const up = (p: Partial<SceneLook>) => dirty(setX)({ ...x, ...p });
  const close = () => { markUnsaved('look', false); done(); };
  const save = async () => {
    const r = await act(() => engine.saveLook(s.meta.id, l.id, { outfit: x.outfit, day: Number(x.day), strand: x.strand.trim() || 'main', time: x.time, weather: x.weather, activity: x.activity, hair: x.hair, carries: x.carries, changes: x.changes, reason: x.reason, entering: split(entering), leaving: split(leaving), cleared: split(cleared).map((c) => { const [mark, ...how] = c.split(':'); return { mark: mark.trim(), how: how.join(':').trim() }; }) }));
    if (!r) return;
    close();
    if (r.value.length) notify('why', 'Saved and locked. It no longer fits everything around it.', r.value.join(' '));
    else notify('ok', 'Saved and locked');
  };
  return (
    <div className="note">
      <strong>{d.characters.find((c) => c.id === l.character)?.name} in {l.scene}</strong>
      <div className="grid2">
        <Pick label="Outfit" value={x.outfit} onChange={(outfit) => up({ outfit })} options={d.outfits.filter((o) => o.character === l.character).map((o) => ({ value: o.id, label: `${o.name} (${o.id})` }))} />
        <Text label="Story day" type="number" value={String(x.day)} onChange={(v) => up({ day: Number(v) })} />
        <Text label="Hair" value={x.hair} onChange={(hair) => up({ hair })} /><Text label="Carries" value={x.carries} onChange={(carries) => up({ carries })} />
        <Text long label="Marks at the start" value={entering} onChange={dirty(setIn)} hint="Dirt, water, blood, damage, injuries, things taken off. One per line" />
        <Text long label="Marks at the end" value={leaving} onChange={dirty(setOut)} testid="look-leaving" hint="These carry into this person's next scene" />
        <Text long label="Gone since they were last seen" value={cleared} onChange={dirty(setGone)} hint="One per line, such as Mud on boots: cleaned overnight" />
        <Text long label="What changes during the scene" value={x.changes} onChange={(changes) => up({ changes })} />
      </div>
      <Text label="Why the outfit differs from the last scene" value={x.reason} onChange={(reason) => up({ reason })} hint="Leave empty when it is the same outfit" />
      <div className="row"><Btn small kind="primary" testid="save-look" why={busyWhy(s)} onClick={save}>Save and lock</Btn><Btn small onClick={close}>Cancel</Btn></div>
    </div>
  );
}

const NoLooks = () => <Empty title="Scenes are not dressed yet">Once the plan is approved, each person gets an outfit for each scene, with the marks and injuries they carry in and out.</Empty>;

function Scenes({ first }: { first?: string }) {
  const s = useSnap();
  const d = useDesign();
  const film = (s.plan?.scenes ?? []).filter((x) => d.looks.some((l) => l.scene === x.id));
  if (!film.length) return <NoLooks />;
  const list = first ? [...film.filter((x) => x.id === first), ...film.filter((x) => x.id !== first)] : film;
  return <div className="pad scroll">{list.map((x) => <section key={x.id} className="dayblock"><h2>{x.id} {x.heading}</h2><LookTable list={d.looks.filter((l) => l.scene === x.id)} cols={['who', 'day']} /></section>)}</div>;
}

/** Separate realities, such as a dream, are followed on their own. */
function Days() {
  const s = useSnap();
  const d = useDesign();
  if (!d.looks.length) return <NoLooks />;
  const order = s.plan?.scenes.map((x) => x.id) ?? [];
  const keys = [...new Map(d.looks.map((l) => [`${l.strand}|${l.day}`, l])).values()].sort((a, b) => Number(b.strand === 'main') - Number(a.strand === 'main') || a.strand.localeCompare(b.strand) || a.day - b.day);
  return <div className="pad scroll">{keys.map((k) => <section key={`${k.strand}${k.day}`} className="dayblock"><h2>{k.strand === 'main' ? '' : `${k.strand}: `}Day {k.day}</h2><LookTable list={inOrder(order, d.looks.filter((l) => l.strand === k.strand && l.day === k.day))} cols={['scene', 'who']} /></section>)}</div>;
}

function Checks() {
  const s = useSnap();
  const d = useDesign();
  const f = s.derived.lookFaults;
  return (
    <div className="pad scroll">
      <p className="muted">The app itself follows every person through the film. It reports marks that vanish, outfits that change without a reason, and anything shown before its time.</p>
      {!f.length ? <Empty title={d.looks.length ? 'Nothing resets or jumps' : 'Nothing to check yet'}>{d.looks.length ? 'The records fit together. Whether the clothes suit the story is for the agents and for you to judge.' : 'The checks need the wardrobe of each scene.'}</Empty>
        : <ul className="issues">{f.map((x) => { const l = d.looks.find((y) => y.id === x.item); return <li key={x.item + x.text}><div>{x.text}</div>{l && <Btn small onClick={() => go('design', { tab: 'scenes', scene: l.scene })}>Open {l.scene}</Btn>}</li>; })}</ul>}
      {d.notes.length > 0 && <><h2>Notes from the designers</h2><ul className="plain">{d.notes.map((n) => <li key={n}>{n}</li>)}</ul></>}
    </div>
  );
}
