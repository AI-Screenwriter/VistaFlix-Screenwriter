import { useEffect, useState } from 'react';
import { agentShort } from '../../shared/agents';
import { SKILL_LABEL, TOPIC_LABEL } from '../../shared/labels';
import type { ResearchRecord, ResearchSource, ResearchTopic, Skill, SkillStatus, SkillVersion } from '../../shared/types';
import { by } from '../council';
import { act, busyWhy, engine, launch, question, shell, use, useSnap } from '../store';
import { Btn, Check, Empty, Head, Pick, plural, Row, Tabs, Tag, Text, when } from '../ui';

type Tab = 'lookups' | 'methods';
const RTONE = { answered: 'green', unanswered: 'amber', unavailable: 'ink', withheld: 'amber' } as const;
const RSAY = { answered: 'Answered', unanswered: 'No reliable answer', unavailable: 'Not looked up', withheld: 'Not sent' } as const;
const STONE: Record<SkillStatus, 'ink' | 'blue' | 'green' | 'amber'> = { candidate: 'amber', validated: 'blue', active: 'green', retired: 'ink' };

export function ResearchView() {
  const s = useSnap();
  const focus = use((x) => x.focus);
  const [tab, setTab] = useState<Tab>((focus.tab as Tab) ?? 'lookups');
  const [skills, setSkills] = useState<Skill[]>([]);
  const load = () => act(() => engine.skills()).then((r) => r && setSkills(r.value));
  useEffect(() => { void load(); }, [s.job?.status, s.skills]);
  return (
    <>
      <Head title="Research and skills" note="What the agents looked up outside the book, with its sources, and the working methods they use. Neither is ever treated as a fact of the story." />
      <Tabs<Tab> label="Research and skills" value={tab} onChange={setTab} tabs={[{ key: 'lookups', label: 'Looked up', count: s.research.length }, { key: 'methods', label: 'Skills library', count: skills.length }]} />
      {tab === 'lookups' ? <Lookups first={focus.item} /> : <Methods skills={skills} load={load} />}
    </>
  );
}

function Lookups({ first }: { first?: string }) {
  const s = useSnap();
  const [q, setQ] = useState('');
  const [evidence, setEvidence] = useState('');
  const [topic, setTopic] = useState<ResearchTopic>('language');
  const web = !!s.meta.consent?.web;
  const set = use((x) => x.settings)?.settings.provider.kind === 'anthropic';
  const list = s.research.slice().reverse().sort((a, b) => Number(b.id === first) - Number(a.id === first));
  const no = s.derived.noResearch;
  return (
    <div className="pad cols scroll">
      <div>
        {!list.length && <Empty title="Nothing has been looked up">The agents ask a question only when the book cannot answer it and the answer matters: a phrase, a custom, a period detail, a convention of the craft.</Empty>}
        {list.map((r) => <Found key={r.id} r={r} />)}
      </div>
      <div>
        <h2>Web research</h2>
        <Check checked={web} testid="allow-web" why={!set ? 'The chosen AI service cannot search the web.' : !s.meta.consent ? 'First start any AI work and agree to use the service for this project.' : undefined} onChange={(v) => void act(() => engine.allowWeb(s.meta.id, v), v ? 'Web research allowed' : 'Web research switched off')}>The agents may look up facts on the public web for this project. Text from the book is never sent in a search.</Check>
        <p className="hint">{no ?? `Up to ${plural(s.agents.limits.research, 'question')} for this project. Change the number under Editorial council, Limits and cost.`}</p>
        <h2>Ask a question yourself</h2>
        <Text long label="Question" testid="research-question" value={q} onChange={setQ} hint="Ask in general terms. A question that names the book or quotes it is not sent." />
        <Text label="What would count as a good answer (optional)" value={evidence} onChange={setEvidence} />
        <Pick<ResearchTopic> label="Kind of question" value={topic} onChange={setTopic} options={(Object.keys(TOPIC_LABEL) as ResearchTopic[]).map((k) => ({ value: k, label: TOPIC_LABEL[k] }))} />
        <Btn kind="primary" testid="look-up" why={busyWhy(s) ?? (!q.trim() ? 'Write the question first.' : !set ? 'The chosen AI service cannot search the web.' : no && web ? no : undefined)} onClick={() => launch('research', { question: q.trim(), evidence: evidence.trim(), topic })}>Look it up</Btn>
      </div>
    </div>
  );
}

function Found({ r }: { r: ResearchRecord }) {
  return (
    <article className="proposal" data-testid={`research-${r.id}`}>
      <div className="row between"><h2>{r.question}</h2><Tag tone={RTONE[r.status]}>{RSAY[r.status]}</Tag></div>
      <p className="hint">{r.id}, {TOPIC_LABEL[r.topic].toLowerCase()}, asked by {r.askedBy === 'user' ? 'you' : agentShort(r.askedBy)} {when(r.at)}{r.for.length > 0 && `, for ${r.for.join(', ')}`}{r.reused && `. An earlier answer was used again (${r.reused})`}</p>
      {r.why && <p>{r.why}</p>}
      {r.findings.map((f, i) => <div key={i} className="note"><p><Tag tone={f.kind === 'fact' ? 'ink' : 'blue'}>{f.kind === 'fact' ? 'Fact' : 'Advice'}</Tag> {f.statement}</p><Sources list={f.sources} /></div>)}
      <dl><Row k="Limits of the answer">{r.limits}</Row></dl>
    </article>
  );
}
function Sources({ list }: { list: ResearchSource[] }) {
  return <ul className="refs">{list.map((x, i) => <li key={i}><button type="button" className="ref" title={`Open ${x.url} in your browser`} onClick={() => act(() => shell.openSource(x.url))}><q>{x.quote}</q><span>{x.title}, {x.publisher}, read {x.accessed.slice(0, 10)}{!x.verified && <Tag tone="amber" title="The app could not find these exact words on the page.">Not verified</Tag>}</span></button></li>)}</ul>;
}

function Methods({ skills, load }: { skills: Skill[]; load(): void }) {
  const s = useSnap();
  const busy = busyWhy(s);
  const [sel, setSel] = useState('');
  const at = skills.find((x) => x.id === sel) ?? skills[0];
  const news = s.derived.skillChanges;
  return (
    <>
      {news.length > 0 && (
        <div className="callout amber blockers row between"><p>The library has moved on since this project took up its methods: {news.map((n) => `${n.name} (${n.from === null ? 'new' : n.to === null ? 'no longer active' : `version ${n.from} to ${n.to}`})`).join(', ')}.</p>
          <Btn small why={busy} testid="apply-skills" onClick={async () => { if ((await question({ title: 'Use the newer methods in this project?', body: 'Work done from now on uses them. Finished and approved work stays as it is.', confirm: 'Use them' })) !== null) await act(() => engine.applySkills(s.meta.id), 'This project uses the newer methods from now on'); }}>Use them here</Btn></div>
      )}
      {!at ? <Empty title="The library is empty">When research shows a way of working that helps beyond one scene, it is written down as a skill. It is used only after it passes checks of its evidence, examples and conflicts, and a review by the agents.</Empty> : (
        <div className="panes two">
          <div className="pane list">
            <p className="hint">Skills belong to this app on this computer. This project uses {s.skills.length ? s.skills.map((x) => `${x.name}, version ${x.version}`).join('; ') : 'none yet'}.</p>
            {skills.map((x) => <button key={x.id} type="button" className="item" aria-current={x.id === at.id} onClick={() => setSel(x.id)}><strong>{x.name}</strong><span className="row"><Tag tone={x.active ? 'green' : STONE[x.versions.at(-1)!.status]}>{x.active ? `Active, version ${x.active}` : SKILL_LABEL[x.versions.at(-1)!.status]}</Tag></span></button>)}
          </div>
          <div className="pane detail"><h2>{at.name}</h2><p className="hint">{at.id}, for {at.agents.map(agentShort).join(', ')}</p>{at.versions.slice().reverse().map((v) => <Version key={v.version} s={at} v={v} load={load} />)}</div>
        </div>
      )}
    </>
  );
}

const CHECK = { evidence: 'Evidence', general: 'Works beyond one case', cases: 'Examples', conflicts: 'No conflict with other skills', review: 'Review by the agents' } as const;
function Version({ s, v, load }: { s: Skill; v: SkillVersion; load(): void }) {
  const passed = v.checks.length > 0 && v.checks.every((c) => c.passed);
  return (
    <article className="proposal" data-testid={`skill-${s.id}-${v.version}`}>
      <div className="row between"><h3>Version {v.version} <Tag tone={STONE[v.status]}>{SKILL_LABEL[v.status]}</Tag></h3><div className="row">
        <Btn small why={v.status === 'active' ? 'This version is in use.' : !passed ? 'It has not passed its checks, so it cannot be used.' : undefined} onClick={async () => { await act(() => engine.useSkill(s.id, v.version), `Version ${v.version} is active`); load(); }}>Use this version</Btn>
        <Btn small why={v.status === 'retired' ? 'It is already retired.' : undefined} testid="retire" onClick={async () => { const n = await question({ title: `Retire version ${v.version}?`, body: 'It is no longer offered to new work. It stays in the library, and projects that already use it keep it until you change them.', input: { label: 'Reason (optional)' }, confirm: 'Retire' }); if (n !== null) { await act(() => engine.retireSkill(s.id, v.version, n), 'Retired'); load(); } }}>Retire</Btn>
      </div></div>
      <p className="hint">{when(v.at)}, confidence {v.confidence}{v.shared ? ', shared by all six agents' : ''}{v.why ? `. ${v.why}` : ''}</p>
      <dl><Row k="Problem it solves">{v.problem}</Row><Row k="Use it when">{v.applies}</Row><Row k="Not when">{v.exceptions}</Row><Row k="Limits">{v.limits}</Row></dl>
      <ol className="numbered">{v.instructions.map((x) => <li key={x}>{x}</li>)}</ol>
      {v.examples.length > 0 && <details><summary>Examples it was tested on ({v.examples.length})</summary><ul className="plain">{v.examples.map((x, i) => <li key={i}><Tag tone={x.applies ? 'green' : 'ink'}>{x.applies ? 'Applies' : 'Does not apply'}</Tag> {x.situation} <span className="muted">{x.why}</span></li>)}</ul></details>}
      {(v.checks.length > 0 || v.reviews.length > 0) && <details><summary>Checks and reviews</summary><table className="areas"><tbody>{v.checks.map((c) => <tr key={c.check}><td>{CHECK[c.check]}</td><td><Tag tone={c.passed ? 'green' : 'red'}>{c.passed ? 'Passed' : 'Failed'}</Tag></td><td>{c.note}</td></tr>)}{v.reviews.map((r) => <tr key={r.agent}><td>{by(r.agent)}</td><td><Tag tone={r.approves ? 'green' : 'red'}>{r.approves ? 'Approves' : 'Objects'}</Tag></td><td>{r.note}</td></tr>)}</tbody></table></details>}
      <details><summary>Sources ({v.sources.length})</summary><Sources list={v.sources} /></details>
    </article>
  );
}
