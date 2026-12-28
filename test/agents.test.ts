import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { App } from '../src/engine/app';
import { AGENTS } from '../src/shared/agents';
import { readFdx } from '../src/engine/exports/fdx';
import { scriptHash, currentScript } from '../src/engine/screenplay/script';
import type { AgentKey } from '../src/shared/types';
import { approval, earlier, kindOf, mechanical, roleOf } from './support/answers';
import { fakeService, type Responder, type Seen } from './support/fakeService';
import { CHAPTERS, txt } from './support/books';
import { makeApp, run, tmp } from './support/harness';
import { readFileSync } from 'node:fs';

let close: (() => Promise<void>)[] = [];
afterEach(async () => { for (const c of close) await c(); close = []; });

const KEYS = AGENTS.map((a) => a.key);
const asked = (seen: Seen[], kind: string) => seen.filter((x) => kindOf(x) === kind);
const revisionIn = (s: Seen) => s.text.match(/Review revision (V\d+) now/)![1];

/** A project with every scene written, ready for the agents. */
async function drafted(r: Responder, opts: { only?: string; agentsStudy?: boolean } = {}) {
  const s = await fakeService(r);
  close.push(s.close);
  const { app, dir } = await makeApp(s.url);
  const id = await app.createProject('Harbor');
  const f = path.join(tmp(), 'Harbor.txt');
  writeFileSync(f, txt());
  await run(app, id, 'ingest', { file: f });
  if (opts.only) for (const c of app.snapshot(id).book!.chapters) if (c.title !== opts.only) await app.setIncluded(id, c.id, false);
  await app.consent(id);
  await run(app, id, 'read');
  await run(app, id, 'study');
  for (const q of app.snapshot(id).agents.questions.filter((x) => !x.answer)) await app.answerQuestion(id, q.id, q.options[0].label);
  await run(app, id, 'bible');
  await app.confirmBible(id);
  await run(app, id, 'brief');
  await app.saveBrief(id, { ...app.snapshot(id).brief!, runtime: 12 });
  await run(app, id, 'plan');
  const pl = app.snapshot(id).plan!;
  await app.decide(id, [...pl.scenes, ...pl.omissions].map((x) => x.id), 'approved');
  await app.approvePlan(id);
  await run(app, id, 'draft');
  return { app, id, s, dir, scene: pl.scenes[0].id, other: pl.scenes[1]?.id };
}
const issue = (scene: string, over: Record<string, unknown> = {}) => ({
  area: 'dialogue', severity: 'major', title: 'The line explains itself', scenes: [scene], quotes: [{ scene, quote: 'THE NARRATOR, 40, sits by a window' }], source: [], problem: 'UNIQUE-OBJECTION', effect: 'The audience stops listening.', correction: 'Cut it.', affected: [], needs_later_source: false, ...over,
});
/** The named agent objects the first time it reads the script and is satisfied once its issue is dealt with. */
const objects = (who: AgentKey, make: (s: Seen) => object, first: { done: boolean } = { done: false }): Responder => (r) => {
  if (kindOf(r) === 'agentReview' && roleOf(r) === who && !first.done) {
    first.done = true;
    return { ...approval(r), decision: 'revision', issues: [make(r)] };
  }
  return mechanical(r);
};
const firstScene = (s: Seen) => s.text.match(/\[(SC\d+)\]\n/)![1];

describe('the five agents before planning', () => {
  it('asks all five separately, and shows none of them another\'s view until all five have answered', async () => {
    const { app, id, s } = await drafted((r) => mechanical(r));
    const studies = asked(s.seen, 'study');
    expect(studies.map(roleOf)).toEqual(KEYS);
    for (const q of studies) expect(q.text).not.toMatch(/Finding by|Choice of|The view of/);
    const lastStudy = s.seen.lastIndexOf(studies.at(-1)!);
    expect(s.seen.findIndex((x) => kindOf(x) === 'challenge')).toBeGreaterThan(lastStudy);
    for (const c of asked(s.seen, 'challenge')) {
      const shown = c.text.split('<proposals>')[1];
      for (const k of KEYS) expect(shown.includes(`Choice of ${k}`)).toBe(k !== roleOf(c));
    }
    const a = app.snapshot(id).agents;
    expect(a.studies.map((x) => x.agent)).toEqual(KEYS);
    expect(a.studies.every((x) => x.findings.every((f) => f.refs.every((r) => r.verified)))).toBe(true);
    // The bible and the plan are built from all five.
    for (const kind of ['bible', 'structure']) for (const k of KEYS) expect(asked(s.seen, kind)[0].text).toContain(`Finding by ${k}`);
  });

  it('sends back a finding whose words are not in the passage it cites', async () => {
    let bad = true;
    const { app, id, s } = await drafted((r) => {
      const a = mechanical(r) as any;
      if (kindOf(r) === 'study' && roleOf(r) === 'tone' && bad) { bad = false; a.findings[0].refs[0].quote = 'words that nobody wrote'; }
      return a;
    });
    expect(asked(s.seen, 'study').length).toBe(6);
    expect(s.seen.some((x) => /"words that nobody wrote" are not in/.test(x.text))).toBe(true);
    expect(app.snapshot(id).agents.studies.at(-1)!.findings[0].refs[0].verified).toBe(true);
  });

  it('takes a dispute about a fact to the passages, and a difference of judgment to the user before any plan', async () => {
    const s = await fakeService((r) => {
      const a = mechanical(r) as any;
      if (kindOf(r) === 'challenge') {
        const line = (who: string) => r.text.split('<proposals>')[1].match(new RegExp(`^(AP\\d+) by [^\\n]*Choice of ${who}`, 'm'))?.[1];
        const f = r.text.match(/\[(c\d+\.p\d+)\] (.*)/)!;
        for (const x of a.replies) {
          if (roleOf(r) === 'tone' && x.proposal === line('story')) Object.assign(x, { stance: 'object', kind: 'creative', reason: 'It gives away the ending.', alternative: 'Hold it back.' });
          if (roleOf(r) === 'dialogue' && x.proposal === line('cinema')) Object.assign(x, { stance: 'object', kind: 'fact', reason: 'The book says otherwise.', alternative: 'Follow the book.', refs: [{ pid: f[1], quote: f[2].split(' ').slice(0, 4).join(' ') }] });
        }
      }
      if (kindOf(r) === 'ruling') a.ruling = 'withdrawn';
      return a;
    });
    close.push(s.close);
    const { app } = await makeApp(s.url);
    const id = await app.createProject('Harbor');
    const f = path.join(tmp(), 'Harbor.txt');
    writeFileSync(f, txt());
    await run(app, id, 'ingest', { file: f });
    await app.consent(id);
    await run(app, id, 'read');
    await expect(run(app, id, 'bible')).rejects.toThrow(/five agents have not studied/);
    const st = (await run(app, id, 'study')).agents;
    expect(st.proposals.find((x) => x.agent === 'cinema')!.status).toBe('withdrawn');
    const check = asked(s.seen, 'ruling')[0];
    expect(roleOf(check)).toBe('cinema');
    expect(check.text).toMatch(/The original passages:\n<book_text>\n\[c\d+/);
    // Four agents were content. One objection is still enough.
    const [q] = st.questions;
    expect(q.raisedBy).toEqual(['story', 'tone']);
    expect(q.options.map((o) => o.label)).toEqual(['Keep it.', 'Hold it back.']);
    await run(app, id, 'bible');
    await app.confirmBible(id);
    await run(app, id, 'brief');
    await app.saveBrief(id, { ...app.snapshot(id).brief!, runtime: 12 });
    await expect(run(app, id, 'plan')).rejects.toThrow(/only you can settle/);
    await app.answerQuestion(id, q.id, 'Hold it back.', 'The end must surprise.');
    await run(app, id, 'plan');
    expect(asked(s.seen, 'structure')[0].text).toContain('DECIDED: Hold it back. Note: The end must surprise.');
  });
});

describe('agreement on one exact revision', () => {
  it('needs five separate reviews of the same revision, and counts them only for that text', async () => {
    const { app, id, s, scene } = await drafted((r) => mechanical(r));
    let x = await run(app, id, 'agents');
    const reviews = asked(s.seen, 'agentReview');
    expect(reviews.map(roleOf)).toEqual(KEYS);
    expect(new Set(reviews.map(revisionIn)).size).toBe(1);
    // The part of the request about the work is identical, so nobody was told something the others were not.
    expect(new Set(reviews.map((r) => r.text.split('Your role:')[0])).size).toBe(1);
    expect(x.consensus).toMatchObject({ approved: true, revision: 'V001', approvals: KEYS });
    expect(x.agents.reviews.every((r) => r.areas.length === 10)).toBe(true);

    // One changed line withdraws all five approvals.
    const d = x.drafts.find((y) => y.sceneId === scene)!;
    await app.saveScene(id, scene, [...d.versions[0].elements, { type: 'action', text: 'A door closes.' }], 'test');
    x = app.snapshot(id);
    expect(x.consensus).toMatchObject({ approved: false, revision: null, approvals: [] });
    expect(x.status.stages.find((y) => y.key === 'agents')!.state).toBe('attention');
    x = await run(app, id, 'agents');
    expect(asked(s.seen, 'agentReview').length).toBe(10);
    expect(x.consensus).toMatchObject({ approved: true, revision: 'V002' });

    // So does a change to what the script was judged against.
    await app.saveEntry(id, { ...structuredClone(x.bible!.entries[0]), summary: 'Corrected.' });
    expect(app.snapshot(id).consensus.approved).toBe(false);
  });

  it('corrects what an agent objects to, and has all five read the new revision', async () => {
    const { app, id, s, scene } = await drafted(objects('dialogue', (r) => issue(firstScene(r))));
    const x = await run(app, id, 'agents');
    const reviews = asked(s.seen, 'agentReview');
    expect(reviews.map((r) => `${roleOf(r)} ${revisionIn(r)}`)).toEqual([...KEYS.map((k) => `${k} V001`), ...KEYS.map((k) => `${k} V002`)]);
    // Only the agent that raised it is reminded of it. The rest must not learn who objected to what.
    for (const r of reviews) if (roleOf(r) !== 'dialogue') expect(r.text).not.toContain('UNIQUE-OBJECTION');
    expect(earlier(reviews[8])).toEqual(['A001']);
    expect(roleOf(asked(s.seen, 'fix')[0])).toBe('dialogue');
    expect(x.agents.issues[0]).toMatchObject({ status: 'resolved', agent: 'dialogue', scenes: [scene] });
    expect(x.agents.issues[0].evidence[0].verified).toBe(true);
    const d = x.drafts.find((y) => y.sceneId === scene)!;
    expect(d.versions.length).toBe(2);
    expect(d.versions[1]).toMatchObject({ by: 'revision', agent: 'dialogue' });
    expect(x.drafts.filter((y) => y.versions.length > 1).length).toBe(1);
    expect(x.consensus).toMatchObject({ approved: true, revision: 'V002' });
  });

  it('does not count "approved" from an agent with a serious issue of its own open', async () => {
    const { app, id } = await drafted((r) => (kindOf(r) === 'agentReview' && roleOf(r) === 'story' ? { ...approval(r), earlier_issues: earlier(r).map((i) => ({ issue: i, status: 'stands', reason: 'Still there.' })), issues: earlier(r).length ? [] : [issue(firstScene(r))] } : mechanical(r)));
    await app.setAgentLimits(id, { maxRounds: 2, spend: 0, requests: 0, revisions: 'automatic' });
    const x = await run(app, id, 'agents');
    expect(x.consensus.approved).toBe(false);
    const r = x.agents.reviews.filter((y) => y.agent === 'story').at(-1)!;
    expect(r.stated).toBe('approved');
    expect(r.decision).toBe('revision');
    expect(r.overruled).toMatch(/A001/);
    expect(x.agents.runs.at(-1)).toMatchObject({ status: 'limit' });
    expect(x.agents.runs.at(-1)!.outcome!.next).toMatch(/Decide on A001 first/);
    expect(x.status.complete).toBe(false);
  });

  it('keeps minor reservations in sight beside an approval', async () => {
    const { app, id } = await drafted((r) => (kindOf(r) === 'agentReview' && roleOf(r) === 'tone' ? { ...approval(r), issues: [issue(firstScene(r), { severity: 'minor' })] } : mechanical(r)));
    const x = await run(app, id, 'agents');
    expect(x.consensus.approved).toBe(true);
    expect(x.agents.issues.filter((i) => i.status === 'open').length).toBe(1);
    expect(x.agents.runs.at(-1)!.outcome!.text).toMatch(/1 minor reservation/);
  });

  it('stops at the budget of the run without agreement, and carries on when it is raised', async () => {
    const { app, id, s } = await drafted((r) => mechanical(r));
    await app.setAgentLimits(id, { maxRounds: 3, spend: 0, requests: 3, revisions: 'automatic' });
    let x = await run(app, id, 'agents');
    expect(asked(s.seen, 'agentReview').length).toBe(3);
    expect(x.agents.runs[0].status).toBe('limit');
    expect(x.consensus).toMatchObject({ approved: false, reviewed: KEYS.slice(0, 3) });
    await app.setAgentLimits(id, { maxRounds: 3, spend: 0, requests: 60, revisions: 'automatic' });
    x = await run(app, id, 'agents');
    expect(asked(s.seen, 'agentReview').length).toBe(5);
    expect(x.consensus.approved).toBe(true);
  });

  it('will not ask one agent twice about the same text', async () => {
    const { app, id, s } = await drafted((r) => mechanical(r));
    const x = await run(app, id, 'agentReview', { agent: 'cinema' });
    expect(x.consensus.reviewed).toEqual(['cinema']);
    await expect(run(app, id, 'agentReview', { agent: 'cinema' })).rejects.toThrow(/already reviewed V001/);
    await run(app, id, 'agents');
    expect(asked(s.seen, 'agentReview').length).toBe(5);
  });
});

describe('disputes and decisions', () => {
  const trade = (v: any, r: Seen) => ({ ...v, scenes: [], addressed: [], contested: [{ issues: [...r.text.split('<issues>')[1].matchAll(/^(A\d+) \[/gm)].map((m) => m[1]), kind: 'creative', decision: 'Keep the speech or keep the silence?', why: 'Each is worth something.', source: [], options: [{ label: 'Keep the speech', consequence: 'Clearer.' }, { label: 'Keep the silence', consequence: 'Stronger.' }], recommended: 1 }] });

  it('pauses for the user on a creative trade-off, then carries out the choice and reviews again', async () => {
    const first = { done: false };
    let contest = true;
    const { app, id, s } = await drafted((r) => {
      if (kindOf(r) === 'fix' && contest) { contest = false; return trade(mechanical(r), r); }
      return objects('dialogue', (q) => issue(firstScene(q)), first)(r, 0);
    });
    let x = await run(app, id, 'agents');
    expect(x.agents.runs.at(-1)!.status).toBe('waiting');
    expect(x.consensus.approved).toBe(false);
    expect(x.drafts.every((d) => d.versions.length === 1)).toBe(true);
    const q = x.agents.questions.at(-1)!;
    expect(q).toMatchObject({ recommended: 1, kind: 'creative', issues: ['A001'] });
    // Running it again without an answer spends nothing.
    const n = s.seen.length;
    await run(app, id, 'agents');
    expect(s.seen.length).toBe(n);
    await app.answerQuestion(id, q.id, 'Keep the silence');
    x = await run(app, id, 'agents');
    const fix = asked(s.seen, 'fix').at(-1)!;
    expect(fix.text).toContain('THE USER DECIDED: D001: Keep the silence');
    for (const r of asked(s.seen, 'agentReview').slice(-5)) expect(r.text).toContain('DECIDED: Keep the silence');
    expect(x.consensus.approved).toBe(true);
  });

  it('goes back to the passage when a correction would contradict the book', async () => {
    const first = { done: false };
    let contest = true;
    const { app, id, s } = await drafted((r) => {
      const v = objects('story', (q) => issue(firstScene(q), { area: 'dialogue' }), first)(r, 0) as any;
      if (kindOf(r) === 'fix' && contest) {
        contest = false;
        const f = r.text.match(/\[(c\d+\.p\d+)\] (.*)/)!;
        return { ...v, scenes: [], addressed: [], contested: [{ issues: v.addressed, kind: 'fact', decision: 'Did it happen?', why: 'The book says it did.', source: [{ pid: f[1], quote: f[2].split(' ').slice(0, 4).join(' ') }], options: [], recommended: 0 }] };
      }
      if (kindOf(r) === 'ruling') v.ruling = 'withdrawn';
      return v;
    });
    const x = await run(app, id, 'agents');
    expect(roleOf(asked(s.seen, 'ruling')[0])).toBe('story');
    expect(x.agents.issues[0].status).toBe('withdrawn');
    expect(x.agents.issues[0].history.at(-1)!.text).toMatch(/Source check: withdrawn.*c\d+\.p\d+ "/);
    // The other four had read this exact text, so only the agent that withdrew has to look again.
    expect(asked(s.seen, 'agentReview').map(roleOf)).toEqual([...KEYS, 'story']);
    expect(x.consensus).toMatchObject({ approved: true, revision: 'V001' });
  });

  it('never applies a change to something the user approved without asking', async () => {
    const { app, id, s, scene } = await drafted((() => {
      const base = objects('structure', (q) => issue(firstScene(q)));
      return (r, n) => { const v = base(r, n) as any; if (kindOf(r) === 'fix') v.changes_approved = [{ what: 'He leaves earlier.', why: 'Pace.' }]; return v; };
    })());
    let x = await run(app, id, 'agents');
    expect(x.agents.runs.at(-1)!.status).toBe('waiting');
    expect(x.drafts.find((d) => d.sceneId === scene)!.versions.length).toBe(1);
    const p = x.review.proposals[0];
    expect(p).toMatchObject({ status: 'proposed', agent: 'dialogue' });
    await app.rejectRevision(id, p.id, 'He has to stay.');
    x = await run(app, id, 'agents');
    expect(x.drafts.find((d) => d.sceneId === scene)!.versions.length).toBe(1);
    expect(x.agents.issues[0].status).toBe('set-aside');
    for (const r of asked(s.seen, 'agentReview').slice(-5)) expect(r.text).toContain('He has to stay.');
    expect(x.consensus.approved).toBe(true);
  });

  it('applies an accepted proposal once, and asks for all five approvals again', async () => {
    const { app, id, scene } = await drafted(objects('cinema', (q) => issue(firstScene(q))));
    await app.setAgentLimits(id, { maxRounds: 3, spend: 0, requests: 0, revisions: 'ask' });
    let x = await run(app, id, 'agents');
    await app.acceptRevision(id, x.review.proposals[0].id);
    await expect(app.acceptRevision(id, x.review.proposals[0].id)).rejects.toThrow(/no longer open/);
    x = app.snapshot(id);
    expect(x.drafts.find((d) => d.sceneId === scene)!.current).toBe(2);
    expect(x.consensus.approvals).toEqual([]);
    x = await run(app, id, 'agents');
    expect(x.consensus.approved).toBe(true);
  });

  it('makes a targeted revision on request, for the user to compare', async () => {
    const { app, id, scene } = await drafted((r) => mechanical(r));
    const x = await run(app, id, 'agentRevise', { agent: 'tone', scenes: [scene], instruction: 'Make it colder.' });
    expect(x.review.proposals[0]).toMatchObject({ status: 'proposed', agent: 'tone' });
    expect(x.drafts.find((d) => d.sceneId === scene)!.versions.length).toBe(1);
  });
});

describe('interruptions, part of a book, and export', () => {
  it('carries on after the app was closed in the middle of a round, without asking again', async () => {
    let app!: App;
    let id = '';
    let n = 0;
    const base = objects('dialogue', (q) => issue(firstScene(q)));
    const d = await drafted(async (r, k) => {
      if (kindOf(r) === 'agentReview' && ++n === 8) { app.stopJob(id); await new Promise((ok) => setTimeout(ok, 150)); }
      return base(r, k);
    });
    ({ app, id } = d);
    await app.startJob(id, 'agents');
    await app.settle(id);
    let x = app.snapshot(id);
    expect(x.job!.status).toBe('stopped');
    const done = x.agents.reviews.length;
    expect(done).toBe(7);

    // A second copy of the app reads the same folder, as after a restart.
    const again = await makeApp(d.s.url, d.dir);
    await again.app.library();
    const at = asked(d.s.seen, 'agentReview').length;
    await again.app.resumeJob(id);
    await again.app.settle(id);
    x = again.app.snapshot(id);
    expect(asked(d.s.seen, 'agentReview').length - at).toBe(3);
    expect(x.agents.runs.length).toBe(1);
    expect(x.drafts.reduce((m, y) => m + y.versions.length, 0)).toBe(x.drafts.length + 1);
    expect(x.consensus).toMatchObject({ approved: true, revision: 'V002' });
  });

  it('keeps every agent inside the one chapter that was chosen', async () => {
    const [one, two] = CHAPTERS;
    let later = true;
    const { app, id, s } = await drafted((r) => {
      if (kindOf(r) === 'agentReview' && roleOf(r) === 'structure') return { ...approval(r), issues: later ? [issue(firstScene(r), { area: 'pacing', severity: 'note', title: 'The whole arc cannot be judged yet', quotes: [], needs_later_source: true })] : [] };
      return mechanical(r);
    }, { only: one.title });
    const x = await run(app, id, 'agents');
    later = false;
    const theirs = s.seen.filter((r) => ['study', 'challenge', 'agentReview', 'fix'].includes(kindOf(r)));
    expect(theirs.length).toBe(15);
    for (const r of theirs) {
      expect(r.system).toMatch(/only part of this book/);
      expect(r.text).toContain(one.paras[0].slice(0, 40));
      for (const p of two.paras) expect(r.text).not.toContain(p.slice(0, 40));
    }
    expect(x.agents.issues[0].status).toBe('later');
    expect(x.consensus.approved).toBe(true);
    await run(app, id, 'export', { script: ['fountain'], reports: ['agents'], sourceMap: false, sceneNumbers: false, writer: '', contact: '' });
    const out = (await app.lastExport(id))!;
    expect(readFileSync(path.join(out.folder, out.files.find((f) => f.name.endsWith('.fountain'))!.name), 'utf8')).toMatch(/^Source: Based on (part|.+) of "/m);
    expect(readFileSync(path.join(out.folder, out.files.find((f) => f.name.endsWith('.docx'))!.name.replace(/docx$/, 'md')), 'utf8')).toMatch(/## Needs later source material\n\n- Structure, Pacing and Continuity Architect: The whole arc/);
  });

  it('exports exactly the revision that was approved, and says so when it was not', async () => {
    const { app, id, scene } = await drafted(objects('dialogue', (r) => issue(firstScene(r))));
    let x = await run(app, id, 'agents');
    const req = { script: ['fdx'], reports: ['agents', 'issues'], sourceMap: false, sceneNumbers: false, writer: '', contact: '' };
    await run(app, id, 'export', req);
    const out = (await app.lastExport(id))!;
    expect(out.revision).toMatchObject({ id: 'V002', approved: true });
    expect(out.revision!.scriptHash).toBe(scriptHash(currentScript(app.project(id))));
    const text = readFdx(readFileSync(path.join(out.folder, out.files.find((f) => f.name.endsWith('.fdx'))!.name), 'utf8')).map((e) => e.text).join('\n');
    expect(text).toContain('The correction for A001 is on the page.');
    const d = x.drafts.find((y) => y.sceneId === scene)!;
    await app.saveScene(id, scene, [...d.versions[1].elements, { type: 'action', text: 'One more line.' }], 'test');
    await run(app, id, 'export', req);
    x = app.snapshot(id);
    expect((await app.lastExport(id))!.revision).toBe(null);
  });
});

