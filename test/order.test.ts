import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { OVERRIDE_LABEL } from '../src/shared/approval';
import type { AgentKey, ArtifactKey } from '../src/shared/types';
import { anywhere, councilApproval, councilOn, kindOf, mechanical, roleOf, toJudge } from './support/answers';
import { asked, closeAll, complaint, drafted, fresh, KEYS, shown } from './support/drafted';
import type { Responder } from './support/fakeService';
import { makeApp, run, tmp } from './support/harness';

afterEach(closeAll);

const CHAIN = ['mandate', 'outline', 'beats', 'treatment', 'screenplay', 'design'];
/** Some agents object to every revision of one document. */
const refuse = (key: ArtifactKey, who: AgentKey[], over: Record<string, unknown>): Responder => (r) => {
  if (kindOf(r) !== 'council' || councilOn(r).key !== key || !who.includes(roleOf(r) as AgentKey)) return mechanical(r);
  const a = councilApproval(r);
  return { ...a, decision: 'revision', earlier_issues: a.earlier_issues.map((e) => ({ ...e, status: 'stands', reason: 'Still so.' })), issues: a.earlier_issues.length ? [] : [shown(r, complaint([toJudge(r)[0]], over))] };
};

describe('the six positions', () => {
  it('works in the order POV, story, structure, treatment, dialogue, visuals, and hands on only what is approved', async () => {
    const { app, id, s } = await fresh(mechanical);
    const x = await run(app, id, 'prepare');
    expect(x.job!.outcome!.state).toBe('finished');
    expect(x.status.complete).toBe(true);

    const steps = s.seen.map((r) => (kindOf(r) === 'council' ? `council ${councilOn(r).key}` : kindOf(r)));
    const from = (k: string) => steps.indexOf(k);
    const to = (k: string) => steps.lastIndexOf(k);
    const order = ['mandate', 'council mandate', 'outline', 'council outline', 'structure', 'council beats', 'treatment', 'council treatment', 'council plan', 'draft', 'agentReview', 'movement', 'council design', 'guide', 'council guide'];
    for (const k of order) expect(from(k), k).toBeGreaterThanOrEqual(0);
    for (let i = 1; i < order.length; i++) expect(from(order[i]), `${order[i]} began before ${order[i - 1]} had ended`).toBeGreaterThan(to(order[i - 1]));
    expect(from('looks')).toBeGreaterThan(to('agentReview'));
    expect([['mandate', 'tone'], ['outline', 'story'], ['structure', 'structure'], ['treatment', 'cinema'], ['draft', 'dialogue'], ['movement', 'design']].map(([k, who]) => [k, new Set(asked(s.seen, k).map(roleOf)).has(who)])).toEqual(expect.arrayContaining([['mandate', true], ['outline', true], ['treatment', true], ['draft', true], ['movement', true]]));

    const passed = x.handoffs.records.filter((r) => r.position);
    expect(passed.map((r) => [r.position, r.artifact, r.outcome])).toEqual(CHAIN.map((k, i) => [i + 1, k, 'approved']));
    expect(passed.map((r) => r.expert)).toEqual(['tone', 'story', 'structure', 'cinema', 'dialogue', 'design']);
    for (const r of passed) {
      expect(r.revision, r.artifact).toBeTruthy();
      expect(r.votes!.for.length).toBeGreaterThanOrEqual(4);
      expect(r.inputs.length).toBeGreaterThan(0);
      for (const i of r.inputs) expect(i, `${r.artifact} from ${i.artifact}`).toMatchObject({ revision: expect.any(String), label: expect.stringMatching(/^Approved by /) });
    }
  });

  it.each(['mandate', 'outline', 'beats', 'treatment', 'plan'] as const)('writes nothing further while the %s has only three votes', async (key) => {
    const { app, id, s } = await fresh(refuse(key, ['cinema', 'dialogue', 'design'], { requirement: 'preference' }));
    const x = await run(app, id, 'prepare');
    expect(x.councils[key]).toMatchObject({ approved: false, label: 'Paused: configured limit reached' });
    expect(x.handoffs.records.at(-1)).toMatchObject({ artifact: key, outcome: 'limit' });
    const after = { mandate: ['outline', 'structure', 'treatment', 'draft'], outline: ['structure', 'treatment', 'draft'], beats: ['treatment', 'draft'], treatment: ['draft'], plan: ['draft'] }[key];
    for (const k of after) expect(asked(s.seen, k), k).toEqual([]);
    expect(x.drafts).toEqual([]);
    // Asking for the later step by itself does not get around the gate either.
    await expect(run(app, id, 'draft')).rejects.toThrow(/not approved yet|adaptation plan first/);
  });

  it('keeps a proven defect in the outline in the way of everything after it, with five votes for it', async () => {
    const { app, id, s } = await fresh(refuse('outline', ['tone'], { severity: 'critical' }));
    const x = await run(app, id, 'prepare');
    expect(x.councils.outline.approvals.length).toBe(5);
    expect(x.councils.outline.approved).toBe(false);
    expect(asked(s.seen, 'structure')).toEqual([]);
    expect(x.handoffs.records.at(-1)!.blockers.join(' ')).toMatch(/A001/);
  });

  it('sends back a mandate that quotes words the book does not have, and an outline that forgets a part of the book', async () => {
    const wrong = new Set(['mandate', 'outline']);
    const { app, id, s } = await fresh((r) => {
      const a = mechanical(r) as any;
      const k = kindOf(r);
      if (!wrong.delete(k)) return a;
      if (k === 'mandate') return { ...a, points: a.points.map((x: object, i: number) => (i ? x : { ...x, refs: [{ ...anywhere(r), quote: 'words from some other story' }] })) };
      return { ...a, decisions: a.decisions.slice(1) };
    });
    await app.setStopAfter(id, 'plan');
    const x = await run(app, id, 'prepare');
    expect(asked(s.seen, 'mandate').length).toBe(2);
    expect(asked(s.seen, 'mandate')[1].text).toMatch(/words from some other story/);
    expect(asked(s.seen, 'outline').length).toBe(2);
    expect(asked(s.seen, 'outline')[1].text).toMatch(/has no decision/);
    expect(new Set(x.handoffs.outline!.decisions.flatMap((d) => d.bookScenes))).toEqual(new Set(x.records.scenes.map((b) => b.id)));
  });

  it('has the outline carry what the user requires', async () => {
    const { app, id, s } = await fresh((r, n) => { const a = mechanical(r) as any; return kindOf(r) === 'outline' && asked(s.seen, 'outline').length < 2 ? { ...a, points: a.points.map((x: object) => ({ ...x, entries: [] })) } : (void n, a); });
    await app.setStopAfter(id, 'bible');
    const e = (await run(app, id, 'prepare')).bible!.entries[0];
    await app.saveEntry(id, { ...structuredClone(e), mustPreserve: true });
    await app.setStopAfter(id, 'plan');
    const x = await run(app, id, 'prepare');
    expect(asked(s.seen, 'outline').at(-1)!.text).toMatch(new RegExp(`${e.id} .*is marked MUST PRESERVE`));
    expect(x.councils.outline.approved).toBe(true);
  });

  it('opens again only what a later correction touches', async () => {
    const { app, id, s } = await fresh(mechanical);
    let x = await run(app, id, 'prepare');
    const before = x.councils;
    const d = x.handoffs.outline!.decisions[0];
    await app.saveHandoffItem(id, d.id, { text: 'It is used, and it ends on the closed door.' });
    x = app.snapshot(id);
    expect(x.councils.mandate).toMatchObject({ approved: true, revision: before.mandate.revision });
    expect(x.councils.bible.approved).toBe(true);
    expect(x.councils.outline).toMatchObject({ approved: false, label: 'Outdated: related approved content changed' });
    const n = s.seen.length;
    x = await run(app, id, 'prepare');
    const again = s.seen.slice(n);
    expect(again.length).toBeGreaterThan(0);
    for (const k of ['read', 'bible', 'mandate', 'outline', 'structure', 'draft']) expect(again.map(kindOf)).not.toContain(k);
    expect(again.filter((r) => kindOf(r) === 'council').map((r) => councilOn(r).key)).not.toContain('mandate');
    expect(x.handoffs.outline!.decisions[0].what).toBe('It is used, and it ends on the closed door.');
    expect(x.status.complete).toBe(true);
  });

  it('settles a question about a scene that cannot be staged in the scene, not in the notes', async () => {
    let once = true;
    const { app, id } = await fresh((r) => {
      const a = mechanical(r) as any;
      if (kindOf(r) !== 'movement' || !once) return a;
      once = false;
      const scene = a.movement[0].scene;
      return { ...a, screenplay_needs: [{ scene, quote: 'THE NARRATOR, 40, sits by a window', problem: 'There is no window in this room.', correction: 'Name the wall.', field: 'action' }] };
    });
    const x = await run(app, id, 'prepare');
    expect(x.agents.issues.find((i) => i.title === 'The scene cannot be staged as written')).toMatchObject({ agent: 'design' });
    expect(x.agents.issues.find((i) => i.title === 'The scene cannot be staged as written')!.artifact).toBeUndefined();
    expect(x.status.complete).toBe(true);
  });
});

describe('length', () => {
  it('starts a whole book at feature length, and never stretches a chapter to it', async () => {
    const whole = await drafted(mechanical, { upTo: 'study' });
    await run(whole.app, whole.id, 'bible');
    await whole.app.accept(whole.id, 'bible');
    expect((await run(whole.app, whole.id, 'brief')).brief!.runtime).toBe(100);
    expect(asked(whole.s.seen, 'brief')[0].system).toMatch(/90 to 120 minutes/);

    let first = true;
    const part = await drafted((r) => { const a = mechanical(r) as any; if (kindOf(r) !== 'brief' || !first) return a; first = false; return { ...a, runtime_min: 90, runtime_max: 120, runtime: 100 }; }, { upTo: 'study', only: 'Chapter 1' });
    await run(part.app, part.id, 'bible');
    await part.app.accept(part.id, 'bible');
    const x = await run(part.app, part.id, 'brief');
    expect(asked(part.s.seen, 'brief').length).toBe(2);
    expect(asked(part.s.seen, 'brief')[1].text).toMatch(/Only part of the book is supplied/);
    expect(x.brief!.runtime).toBeLessThan(10);
  });

  it('has a scene that runs far over its planned minutes written shorter, and keeps the draft if it will not shrink', async () => {
    const long = (r: Parameters<typeof mechanical>[0]) => { const a = mechanical(r) as any; return { ...a, elements: [...a.elements, ...Array.from({ length: 6 }, () => a.elements.slice(1)).flat()] }; };
    let n = 0;
    const one = await drafted((r) => (kindOf(r) === 'draft' && !n++ ? long(r) : mechanical(r)), { only: 'Chapter 1' });
    expect(asked(one.s.seen, 'draft')[1].text).toMatch(/runs about [\d.]+ pages, and [\d.]+ (is|are) planned/);
    expect(one.app.snapshot(one.id).drafts.every((d) => d.versions.length === 1)).toBe(true);

    const all = await drafted((r) => (kindOf(r) === 'draft' ? long(r) : mechanical(r)), { only: 'Chapter 1' });
    const x = all.app.snapshot(all.id);
    expect(x.drafts.length).toBe(x.approvedPlan!.scenes.length);
    expect(x.job!.log.map((l) => l.text).join(' ')).toMatch(/runs about .* pages against/);
  });
});

/** What 1.4 left behind when someone clicked through the approvals to see the later pages. */
async function clickedThrough() {
  const old = await drafted(mechanical);
  const root = tmp('older-');
  const dir = path.join(root, 'VistaFlix Screenwriter', 'Harbor');
  cpSync(old.app.project(old.id).dir, dir, { recursive: true });
  const edit = (f: string, change: (x: any) => void) => { const at = path.join(dir, f); const x = JSON.parse(readFileSync(at, 'utf8')); change(x); writeFileSync(at, JSON.stringify(x)); };
  edit('analysis/records.json', (x) => { delete x.settled; });
  edit('agents/state.json', (x) => { x.studies = []; delete x.studiedAt; });
  edit('story/bible.json', (x) => { delete x.purpose; });
  for (const f of ['story/plan.json', 'story/plan.approved.json']) edit(f, (x) => { if (x.approved) delete x.approved.purpose; for (const s of [...x.scenes, ...x.omissions]) { delete s.viaOverride; delete s.beat; delete s.visual; } });
  // The earlier version never asked for a treatment, so there is no saved answer to one.
  for (const f of ['story/handoffs.json', 'jobs/requests.json', 'jobs/checkpoints.json', 'jobs/calls', 'calls']) rmSync(path.join(dir, f), { force: true, recursive: true });
  const { app } = await makeApp(old.s.url, root);
  await app.library();
  return { ...old, app, was: old.app.snapshot(old.id) };
}

describe('a project whose approvals were clicked through in an earlier version', () => {
  it('keeps every scene, calls nothing approved, and has the agents do the reviews that never took place', async () => {
    const { app, id, s, was } = await clickedThrough();
    let x = app.snapshot(id);
    expect(x.drafts).toEqual(was.drafts);
    expect(x.bible!.entries).toEqual(was.bible!.entries);
    expect(x.plan!.scenes.map((y) => y.id)).toEqual(was.plan!.scenes.map((y) => y.id));
    for (const k of ['bible', 'plan'] as const) expect(x.councils[k], k).toMatchObject({ approved: false, approvals: [] });
    expect(x.councils.bible.byUser).toBeTruthy();
    expect(x.status.complete).toBe(false);
    // Nothing is presented as a decision that the user has to make.
    expect(x.agents.questions.filter((q) => !q.answer)).toEqual([]);

    const n = s.seen.length;
    x = await run(app, id, 'prepare');
    expect(x.job!.outcome, JSON.stringify(x.job!.outcome)).toMatchObject({ state: 'finished' });
    const kinds = s.seen.slice(n).map(kindOf);
    for (const k of ['read', 'bible']) expect(kinds).not.toContain(k);
    for (const k of ['mandate', 'outline', 'timeline', 'treatment', 'movement']) expect(kinds).toContain(k);
    for (const k of ['reading', 'bible', 'mandate', 'outline', 'beats', 'treatment', 'plan', 'design', 'guide'] as const) expect(x.councils[k], k).toMatchObject({ approved: true, label: 'Approved by all six agents' });
    // The scenes that were written on the unreviewed plan are still there as earlier versions.
    for (const d of was.drafts) expect(x.drafts.find((y) => y.sceneId === d.sceneId)?.versions.slice(0, d.versions.length)).toEqual(d.versions);
    expect(x.status.complete).toBe(true);
  });

  it('calls a deliberate acceptance an override and never an approval', async () => {
    const { app, id } = await fresh(mechanical);
    await app.setStopAfter(id, 'bible');
    let x = await run(app, id, 'prepare');
    await app.saveEntry(id, { ...structuredClone(x.bible!.entries[0]), summary: 'My own words.' });
    await app.accept(id, 'bible', 'I want it like this.', 'final');
    x = app.snapshot(id);
    expect(x.councils.bible).toMatchObject({ approved: false, label: OVERRIDE_LABEL });
    expect(x.councils.bible.approvals.length).toBeLessThan(KEYS.length);
    await app.setStopAfter(id, null as never);
    x = await run(app, id, 'prepare');
    expect(x.job!.outcome!.text).toMatch(/You accepted .*bible.* yourself/i);
  });
});

