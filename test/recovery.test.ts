import { cpSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { App } from '../src/engine/app';
import type { AgentKey } from '../src/shared/types';
import { approval, earlier, kindOf, mechanical, passage, roleOf } from './support/answers';
import { CHAPTERS } from './support/books';
import { asked, closeAll, drafted, firstScene, issue, KEYS, revisionIn } from './support/drafted';
import { Cut, Fail, type Responder, type Seen } from './support/fakeService';
import { makeApp, run, tmp } from './support/harness';

afterEach(closeAll);

const step = (app: App, id: string, s: string) => app.snapshot(id).recovery.steps.find((x) => x.id === s)!;
const states = (app: App, id: string) => Object.fromEntries(app.snapshot(id).recovery.steps.map((x) => [x.id, x.state]));
const json = (f: string) => JSON.parse(readFileSync(f, 'utf8'));

/** The files exactly as they are on disk at this instant, opened by another copy of the app: what a crash or a power cut leaves. */
async function afterCrash(app: App, id: string, url: string, change: (dir: string) => void = () => undefined) {
  const root = tmp('crash-');
  const at = path.join(root, 'VistaFlix Screenwriter', 'Harbor');
  cpSync(app.project(id).dir, at, { recursive: true });
  change(at);
  const next = await makeApp(url, root);
  await next.app.library();
  return { app: next.app, dir: at };
}
const until = async (f: () => boolean) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); expect(f()).toBe(true); };

describe('a forced interruption', () => {
  it('loses nothing that was finished, repeats nothing that was answered, and asks before paying twice', async () => {
    const half = '{"summary": "The view of dialogue, as far as it';
    let cut = true;
    const { app, id, s } = await drafted((r) => {
      if (kindOf(r) === 'study' && roleOf(r) === 'dialogue' && cut) { cut = false; return new Cut(half, 'hang'); }
      return mechanical(r);
    }, { remote: true, upTo: 'read' });
    await app.startJob(id, 'study');
    await until(() => app.project(id).requests.open.some((q) => q.step === 'study:dialogue' && q.chars > 0));
    const next = await afterCrash(app, id, s.remote);
    app.stopJob(id);
    await app.settle(id);

    let x = next.app.snapshot(id);
    expect(x.job!.status).toBe('interrupted');
    expect(x.agents.studies.map((y) => y.agent)).toEqual(['story', 'cinema', 'structure']);
    expect(states(next.app, id)).toMatchObject({ 'study:structure': 'done', 'study:dialogue': 'interrupted', 'study:tone': 'todo' });
    const [q] = x.recovery.uncertain;
    expect(q).toMatchObject({ status: 'interrupted', label: 'First findings: Dialogue', agent: 'dialogue' });
    // It is counted at what it had used, marked as an estimate, so that the spending limit still holds.
    expect(next.app.project(id).usage.at(-1)).toMatchObject({ estimated: true, request: q.id });
    expect(next.app.project(id).usage.at(-1)!.cost).toBeGreaterThan(0);

    const n = s.seen.length;
    await expect(next.app.resumeJob(id)).rejects.toThrow(/may already have been billed/);
    await expect(next.app.startJob(id, 'study')).rejects.toThrow(/may already have been billed/);
    expect(s.seen.length).toBe(n);
    await next.app.acceptRetry(id);
    await next.app.resumeJob(id);
    await next.app.settle(id);
    x = next.app.snapshot(id);
    expect(x.job!.status).toBe('done');
    expect(s.seen.slice(n).filter((r) => kindOf(r) === 'study').map(roleOf)).toEqual(['dialogue', 'tone', 'design']);
    expect(x.recovery.open).toEqual([]);
    expect(x.recovery.steps.filter((y) => y.stage === 'study').every((y) => y.state === 'done')).toBe(true);
  });

  it('keeps what had arrived of a broken answer to read, and never takes it for the answer', async () => {
    let cut = true;
    const { app, id, s } = await drafted((r) => {
      if (kindOf(r) === 'study' && cut) { cut = false; return new Cut(JSON.stringify(mechanical(r))); } // complete text, but the service never said it was finished
      return mechanical(r);
    }, { remote: true, upTo: 'read' });
    await expect(run(app, id, 'study')).rejects.toThrow(/broke before the answer was complete/);
    const [q] = app.snapshot(id).recovery.uncertain;
    expect((await app.unfinished(id, q.id))!.text).toContain('The view of story.');
    expect(app.snapshot(id).agents.studies).toEqual([]);
    expect(step(app, id, 'study:story').state).toBe('interrupted');
    const files = readdirSync(path.join(app.project(id).dir, 'calls/study'));
    expect(files.filter((f) => f.endsWith('.unfinished.json')).length).toBe(1);
    expect(files.length).toBe(1);
    await app.acceptRetry(id);
    await run(app, id, 'study');
    expect(asked(s.seen, 'study').map(roleOf)).toEqual(['story', ...KEYS]);
    expect(readdirSync(path.join(app.project(id).dir, 'calls/study')).filter((f) => f.endsWith('.unfinished.json'))).toEqual([]);
  });

  it('finds an answer that was saved just before the crash, and counts its cost once', async () => {
    const { app, id, s } = await drafted((r) => mechanical(r), { remote: true, upTo: 'study' });
    const p = app.project(id);
    const spent = p.usage.length;
    const next = await afterCrash(app, id, s.remote, (dir) => {
      // As it stands when the app dies between writing the answer and writing everything that follows from it.
      const file = readdirSync(path.join(dir, 'calls/study')).find((f) => json(path.join(dir, 'calls/study', f)).label === 'Challenge: Viewpoint')!;
      const a = json(path.join(dir, 'calls/study', file));
      const log = path.join(dir, 'usage.jsonl');
      writeFileSync(log, readFileSync(log, 'utf8').split('\n').filter((l) => l && JSON.parse(l).request !== a.usage.request).join('\n') + '\n');
      const req = path.join(dir, 'jobs/requests.json');
      writeFileSync(req, JSON.stringify({ saved: {}, open: [{ id: a.usage.request, key: file.replace('.json', ''), stage: 'study', step: 'challenge:tone', label: a.label, host: 'x', model: 'm', at: a.at, status: 'sent', accepted: true, input: 10, chars: 0, rates: [4, 20], local: false }] }));
      const ag = path.join(dir, 'agents/state.json');
      if (existsSync(ag)) { const y = json(ag); delete y.studiedAt; y.challenged = y.challenged.filter((k: string) => k !== 'tone'); for (const z of y.proposals) { z.status = 'open'; z.replies = z.replies.filter((r: { agent: string }) => r.agent !== 'tone'); } writeFileSync(ag, JSON.stringify(y)); }
    });
    expect(next.app.snapshot(id).recovery.uncertain).toEqual([]);
    expect(next.app.project(id).usage.length).toBe(spent);
    expect(next.app.project(id).usage.some((u) => u.estimated)).toBe(false);
    const n = s.seen.length;
    const x = await run(next.app, id, 'study');
    expect(s.seen.length).toBe(n);
    expect(x.job!.reused).toBe(1);
    expect(x.agents.studiedAt).toBeTruthy();
  });

  it('finishes a save that was cut off halfway, so that no two files disagree', async () => {
    const { app, id, s, scene } = await drafted((r) => mechanical(r));
    const p = app.project(id);
    const before = structuredClone(p.drafts);
    const d = app.snapshot(id).drafts.find((y) => y.sceneId === scene)!;
    await app.saveScene(id, scene, [...d.versions[0].elements, { type: 'action', text: 'After.' }], 'test');
    // All the new contents are in the journal, but only some of the files had been replaced.
    const next = await afterCrash(app, id, s.url, (dir) => {
      const f = 'screenplay/scenes.json';
      const full = readFileSync(path.join(dir, f), 'utf8');
      writeFileSync(path.join(dir, 'jobs/journal.json'), JSON.stringify({ at: 'now', files: { [f]: full } }));
      writeFileSync(path.join(dir, f), JSON.stringify(before));
    });
    expect(next.app.snapshot(id).drafts.find((y) => y.sceneId === scene)!.versions.length).toBe(2);
    expect(existsSync(path.join(next.dir, 'jobs/journal.json'))).toBe(false);
    // A journal that was itself cut off is not used. The files it was about are still whole.
    const other = await afterCrash(app, id, s.url, (dir) => writeFileSync(path.join(dir, 'jobs/journal.json'), '{"at": "now", "files": {"project.json": "{\\"na'));
    expect(other.app.snapshot(id).meta.name).toBe('Harbor');
    expect(other.app.snapshot(id).drafts.find((y) => y.sceneId === scene)!.versions.length).toBe(2);
  });

  it('tries again by itself only when the service clearly did no work', async () => {
    let n = 0;
    const { app, id, s } = await drafted((r) => (kindOf(r) === 'study' && roleOf(r) === 'story' && ++n <= 2 ? new Fail(429, 'slow down', true) : mechanical(r)), { remote: true, upTo: 'study' });
    expect(asked(s.seen, 'study').length).toBe(KEYS.length + 2);
    expect(app.snapshot(id).recovery.open).toEqual([]);
    expect(app.project(id).usage.some((u) => u.estimated)).toBe(false);
  });

  it('marks a step that failed, and starts there again', async () => {
    let down = true;
    const { app, id, s } = await drafted((r) => (kindOf(r) === 'study' && roleOf(r) === 'cinema' && down ? new Fail(400, 'no') : mechanical(r)), { remote: true, upTo: 'read' });
    await expect(run(app, id, 'study')).rejects.toThrow(/rejected the request/);
    expect(states(app, id)).toMatchObject({ 'study:story': 'done', 'study:cinema': 'failed', 'study:structure': 'todo' });
    expect(app.snapshot(id).recovery.uncertain).toEqual([]);
    down = false;
    await app.resumeJob(id);
    await app.settle(id);
    expect(asked(s.seen, 'study').map(roleOf)).toEqual(['story', 'cinema', 'cinema', 'structure', 'dialogue', 'tone', 'design']);
  });
});

describe('reusing results and rerunning only what a change affects', () => {
  it('asks nothing again when nothing has changed', async () => {
    const { app, id, s } = await drafted((r) => mechanical(r));
    await run(app, id, 'agents');
    const n = s.seen.length;
    const x = app.snapshot(id);
    expect(x.recovery.steps.filter((y) => !/^(check|council-|design|techniques|guide)/.test(y.id)).every((y) => y.state === 'done')).toBe(true);
    for (const k of ['read', 'study', 'draft', 'agents'] as const) await run(app, id, k);
    expect(s.seen.length).toBe(n);
  });

  it('reads only the passage that was edited again, and tests only the readings that rest on it', async () => {
    const pad = CHAPTERS.map((c) => `${c.title}\n\n${Array.from({ length: 60 }, (_, i) => `${c.paras[i % 6]} That was entry ${i} of the ledger she kept, and she wrote down the hour, the tide, the wind and the name of whoever had come to the door asking for something she could not give them, before the light went out over the water again.`).join('\n\n')}`).join('\n\n\n');
    const { app, id, s } = await drafted((r) => mechanical(r), { upTo: 'study', text: pad });
    const units = app.snapshot(id).records.units;
    expect(units.length).toBeGreaterThan(1);
    const target = units[1];
    const was = app.snapshot(id).book!.chapters.flatMap((c) => app.chapter(id, c.id)).find((p) => p.id === target.pids[3])!;
    await app.editParagraph(id, was.id, `${was.text} She never went back.`);
    const st = states(app, id);
    expect(st[`read:${target.id}`]).toBe('outdated');
    expect(st[`read:${units[0].id}`]).toBe('done');
    expect(st['study:story']).toBe('outdated');
    expect(step(app, id, 'study:story').detail).toMatch(/the book text/);
    const n = s.seen.length;
    await run(app, id, 'read');
    const again = s.seen.slice(n);
    expect(again.filter((r) => kindOf(r) === 'read').length).toBe(1);
    expect(passage(again[0]).some((y) => y.pid === was.id && y.text.endsWith('She never went back.'))).toBe(true);
    const checked = again.filter((r) => kindOf(r) === 'crosscheck').flatMap((r) => [...r.text.split('<to_check>')[1].split('</to_check>')[0].matchAll(/^(I\d+) \[/gm)].map((m) => m[1]));
    const about = app.snapshot(id).records.interpretations.filter((i) => i.refs.some((r) => target.pids.includes(r.pid))).map((i) => i.id);
    expect(checked).toEqual(about);
  });

  it('asks one chosen agent again and leaves the other five alone', async () => {
    const { app, id, s } = await drafted((r) => mechanical(r), { upTo: 'study' });
    const before = app.snapshot(id).agents;
    const n = s.seen.length;
    const r = step(app, id, 'study:cinema').rerun!;
    const x = await run(app, id, r.kind, r.args);
    expect(s.seen.slice(n).map((q) => `${kindOf(q)} ${roleOf(q)}`)).toEqual(['study cinema', ...KEYS.filter((k) => k !== 'cinema').map((k) => `challenge ${k}`)]);
    // The others are asked only about the new proposal.
    for (const q of s.seen.slice(n + 1)) expect(q.text.split('<proposals>')[1].match(/^AP\d+ by/gm)!.length).toBe(1);
    for (const k of KEYS.filter((y) => y !== 'cinema')) expect(x.agents.studies.find((y) => y.agent === k)).toEqual(before.studies.find((y) => y.agent === k));
  });

  it('keeps results made under other settings, says so, and does not force them to be made again', async () => {
    const { app, id, s } = await drafted((r) => mechanical(r), { upTo: 'study' });
    app.settings.provider = { ...app.settings.provider, effort: 'low' };
    const x = step(app, id, 'study:story');
    expect(x.state).toBe('done');
    expect(x.older).toMatch(/Settings now say .* low.*still valid and still used/);
    const n = s.seen.length;
    await run(app, id, 'study');
    expect(s.seen.length).toBe(n);
  });

  it('lets the user keep an outdated result', async () => {
    const { app, id } = await drafted((r) => mechanical(r), { upTo: 'study' });
    const was = app.chapter(id, app.snapshot(id).book!.chapters[0].id)[2];
    await app.editParagraph(id, was.id, `${was.text} She never went back.`);
    expect(step(app, id, 'study:story')).toMatchObject({ state: 'outdated', keep: true });
    await app.keepStep(id, 'study:story');
    expect(step(app, id, 'study:story').state).toBe('done');
    expect(step(app, id, 'study:cinema').state).toBe('outdated');
  });
});

describe('approvals belong to a revision', () => {
  it('has the six judge again only what a change touches, and keeps the rest of their judgment', async () => {
    const { app, id, s, other } = await drafted((r) => mechanical(r));
    await run(app, id, 'agents');
    const d = app.snapshot(id).drafts.find((y) => y.sceneId === other)!;
    await app.saveScene(id, other, [...d.versions[0].elements, { type: 'action', text: 'A door closes.' }], 'test');
    let x = app.snapshot(id);
    expect(x.consensus).toMatchObject({ approved: false, revision: null, approvals: [], affected: [other] });
    expect(x.consensus.kept!.length).toBe(x.approvedPlan!.scenes.length - 1);
    expect(x.recovery.steps.filter((y) => y.id.startsWith('review:')).map((y) => y.state)).toEqual(KEYS.map(() => 'outdated'));
    const n = s.seen.length;
    x = await run(app, id, 'agents');
    const again = s.seen.slice(n).filter((r) => kindOf(r) === 'agentReview');
    expect(again.length).toBe(KEYS.length);
    for (const r of again) {
      expect(r.text).toContain(`Judge these scenes now: ${other}.`);
      for (const sc of x.approvedPlan!.scenes) expect(r.text).toContain(`[${sc.id}]\n`); // the whole script is still read
    }
    expect(x.consensus).toMatchObject({ approved: true, revision: 'V002', approvals: KEYS });
    expect(x.agents.reviews.at(-1)!.scope).toMatchObject({ base: 'V001', scenes: [other] });

    // Undoing the edit brings back the text they had all approved, and with it their approval, without a request.
    const m = s.seen.length;
    await app.restoreVersion(id, other, 1);
    expect(app.snapshot(id).consensus).toMatchObject({ approved: true, revision: 'V001' });
    expect(s.seen.length).toBe(m);
  });

  it('withdraws every approval when something that bears on every scene changes', async () => {
    const { app, id, s } = await drafted((r) => mechanical(r));
    await run(app, id, 'agents');
    await app.saveBrief(id, { ...app.snapshot(id).brief!, tone: 'Colder' });
    const c = app.snapshot(id).consensus;
    expect(c.approved).toBe(false);
    expect(c.kept).toEqual([]);
    expect(s.seen.length).toBeGreaterThan(0);
  });
});

describe('the shared ledger', () => {
  const say = (r: Seen, who: AgentKey, rev: string, issues: object[], stands = false) => (roleOf(r) === who && revisionIn(r) === rev ? { ...approval(r), decision: 'revision', issues, ...(stands ? { earlier_issues: earlier(r).map((i) => ({ issue: i, status: 'stands', reason: 'Not solved.' })) } : {}) } : null);
  const reviewing = (f: (r: Seen) => unknown): Responder => (r) => (kindOf(r) === 'agentReview' ? f(r) ?? approval(r) : mechanical(r));
  const edit = async (app: App, id: string, scene: string, text: string) => {
    const d = app.snapshot(id).drafts.find((y) => y.sceneId === scene)!;
    await app.saveScene(id, scene, [...d.versions.at(-1)!.elements, { type: 'action', text }], 'test');
  };

  it('joins the same concern from two agents into one issue, which each of them has to see solved', async () => {
    let toneSatisfied = false;
    const { app, id, s } = await drafted(reviewing((r) => {
      const v1 = say(r, 'story', 'V001', [issue(firstScene(r))]) ?? say(r, 'tone', 'V001', [issue(firstScene(r), { title: 'The line explains itself too much' })]);
      if (v1) return v1;
      if (roleOf(r) === 'tone' && !toneSatisfied && earlier(r).length) { toneSatisfied = true; return { ...approval(r), decision: 'revision', earlier_issues: earlier(r).map((i) => ({ issue: i, status: 'stands', reason: 'Still explains.' })) }; }
      return null;
    }));
    const x = await run(app, id, 'agents');
    expect(x.agents.issues.length).toBe(1);
    expect(x.agents.issues[0]).toMatchObject({ agent: 'story', also: ['tone'], status: 'resolved', failed: 1 });
    expect(x.agents.issues[0].history.map((h) => h.kind)).toEqual(['raised', 'linked', 'proposal', 'solved', 'stands', 'proposal', 'solved', 'solved']);
    // Neither was told of the other while they read V001.
    for (const r of asked(s.seen, 'agentReview').slice(0, KEYS.length)) expect(r.text).not.toContain('UNIQUE-OBJECTION');
    expect(asked(s.seen, 'fix').length).toBe(2);
    expect(x.consensus).toMatchObject({ approved: true, revision: 'V003' });
  });

  it('sends a settled matter back when nothing is new, and puts it to the user if the agent insists', async () => {
    const { app, id, s } = await drafted(reviewing((r) => say(r, 'story', 'V001', [issue(firstScene(r))]) ?? say(r, 'cinema', 'V003', [issue(firstScene(r), { same_as: 'A001' })])));
    await run(app, id, 'agents');
    const other = app.snapshot(id).approvedPlan!.scenes[1].id;
    await edit(app, id, other, 'A door closes.');
    const n = s.seen.length;
    const x = await run(app, id, 'agents');
    const told = s.seen.slice(n).filter((r) => kindOf(r) === 'agentReview' && roleOf(r) === 'cinema');
    expect(told.length).toBe(3); // the first answer, and the two corrections every request is allowed
    expect(told[1].text).toMatch(/A001 is settled: The page now shows it\. Leave it closed, or name the ground/);
    expect(x.agents.issues.length).toBe(1);
    expect(x.agents.issues[0].status).toBe('waiting');
    expect(x.consensus.approved).toBe(false);
    const q = x.agents.questions.at(-1)!;
    expect(q).toMatchObject({ issues: ['A001'], leave: 1 });
    // Keeping it settled costs no correction, and the agents hear of the decision.
    await app.answerQuestion(id, q.id, q.options[1].label);
    expect(app.snapshot(id).agents.issues[0].status).toBe('set-aside');
    const fixes = asked(s.seen, 'fix').length;
    const y = await run(app, id, 'agents');
    expect(asked(s.seen, 'fix').length).toBe(fixes);
    expect(y.consensus.approved).toBe(true);
  });

  it('reopens a settled matter for a passage nobody had considered, whatever was agreed before', async () => {
    const { app, id, s } = await drafted(reviewing((r) => {
      const f = [...r.text.matchAll(/\[(c\d+\.p\d+)\] (.*)/g)][3];
      return say(r, 'story', 'V001', [issue(firstScene(r))]) ?? say(r, 'tone', 'V003', [issue(firstScene(r), { same_as: 'A001', ground: 'source-evidence', what_changed: 'The book says outright that she counted them.', source: [{ pid: f[1], quote: f[2].split(' ').slice(0, 8).join(' ') }] })]);
    }));
    await run(app, id, 'agents');
    await edit(app, id, app.snapshot(id).approvedPlan!.scenes[1].id, 'A door closes.');
    const n = s.seen.length;
    const x = await run(app, id, 'agents');
    expect(s.seen.slice(n).filter((r) => kindOf(r) === 'fix').length).toBe(1);
    const i = x.agents.issues[0];
    expect(x.agents.issues.length).toBe(1);
    expect(i.reopened).toEqual([expect.objectContaining({ by: 'tone', ground: 'source-evidence', revision: 'V003', changed: 'The book says outright that she counted them.' })]);
    expect(i).toMatchObject({ also: ['tone'], status: 'resolved' });
    expect(i.resolution!.revision).toBe('V004');
    expect(x.consensus.approved).toBe(true);
  });

  it('checks the ground itself: "the scene has changed" is refused when it has not', async () => {
    const { app, id, s } = await drafted(reviewing((r) => say(r, 'story', 'V001', [issue(firstScene(r))]) ?? (roleOf(r) === 'dialogue' && revisionIn(r) === 'V003' && !/problems:/.test(r.text) ? { ...approval(r), issues: [issue(firstScene(r), { same_as: 'A001', ground: 'revision', what_changed: 'The scene was rewritten since then.' })] } : null)));
    await run(app, id, 'agents');
    await edit(app, id, app.snapshot(id).approvedPlan!.scenes[1].id, 'A door closes.');
    const x = await run(app, id, 'agents');
    expect(s.seen.some((r) => /has not changed since A001 was settled on V002/.test(r.text))).toBe(true);
    expect(x.agents.issues[0].status).toBe('resolved');
    expect(x.consensus.approved).toBe(true);
  });

  it('gives a correction that would restore an earlier text to the user instead of going round again', async () => {
    let k = 0;
    const { app, id } = await drafted((r) => {
      if (kindOf(r) === 'agentReview') return say(r, 'story', 'V001', [issue(firstScene(r))]) ?? say(r, 'cinema', 'V002', [issue(firstScene(r), { area: 'filmability', title: 'Nothing left to see here', problem: 'The picture went away with it.' })]) ?? approval(r);
      const v = mechanical(r) as any;
      if (kindOf(r) === 'fix' && ++k === 2) v.scenes[0].elements = v.scenes[0].elements.slice(0, -2); // exactly what stood there before the first correction
      return v;
    });
    const x = await run(app, id, 'agents');
    expect(x.agents.runs.at(-1)!.status).toBe('waiting');
    const p = x.review.proposals.at(-1)!;
    expect(p.status).toBe('proposed');
    expect(p.changesApproved![0].what).toMatch(/would go back to version 1/);
    expect(x.consensus.approved).toBe(false);
  });

  it('stops trying after two failed corrections and asks, without calling it agreement', async () => {
    const { app, id, s } = await drafted(reviewing((r) => (roleOf(r) !== 'story' ? null : revisionIn(r) === 'V001' ? { ...approval(r), decision: 'revision', issues: [issue(firstScene(r))] } : { ...approval(r), decision: 'revision', earlier_issues: earlier(r).map((i) => ({ issue: i, status: 'stands', reason: 'Not solved.' })) })));
    await app.setAgentLimits(id, { maxRounds: 8, spend: 0, requests: 0, revisions: 'automatic', minutes: 0, research: 8 });
    const x = await run(app, id, 'agents');
    expect(asked(s.seen, 'fix').length).toBe(2);
    expect(x.agents.runs.at(-1)!.status).toBe('waiting');
    expect(x.agents.issues[0]).toMatchObject({ status: 'waiting', failed: 2 });
    expect(x.agents.questions.at(-1)!.why).toMatch(/2 corrections have not satisfied/);
    expect(x.consensus.approved).toBe(false);
    expect(x.status.complete).toBe(false);
  });
});

