import { afterEach, describe, expect, it } from 'vitest';
import { approvalLabel, blocking, deference, OVERRIDE_LABEL, settledLabel, tally, type Vote } from '../src/shared/approval';
import { AGENTS, DECISION_LABEL } from '../src/shared/agents';
import type { AgentIssue, AgentKey, Ballot } from '../src/shared/types';
import { approval, councilApproval, councilOn, kindOf, mechanical, roleOf, toJudge } from './support/answers';
import { asked, closeAll, complaint, drafted, firstScene, fresh, issue, KEYS, shown } from './support/drafted';
import type { Responder } from './support/fakeService';
import { run } from './support/harness';

afterEach(closeAll);

const votes = (...b: (Ballot | undefined)[]): Vote[] => AGENTS.map((a, i) => ({ agent: a.key, decision: b[i], policy: 2 }));

describe('the one rule for every approval', () => {
  it('needs four of six, and all six on record', () => {
    expect(tally(votes('approved', 'acceptable', 'supports', 'approved', 'revision', 'revision'), 'X')).toMatchObject({ carried: true, against: ['dialogue', 'design'] });
    expect(tally(votes('approved', 'approved', 'approved', 'revision', 'revision', 'revision'), 'X').carried).toBe(false);
    // Five yes and one that never answered: the silence is neither a yes nor a reason to ask fewer.
    const five = tally(votes('approved', 'approved', 'approved', 'approved', 'approved', undefined), 'X');
    expect(five).toMatchObject({ carried: false, missing: ['design'] });
    expect(five.why[0]).toMatch(/All six outcomes/);
    expect(tally(votes('approved', 'approved', 'approved', 'needs-input', 'needs-input', 'needs-input'), 'X').carried).toBe(false);
  });
  it('does not turn an old split into a majority', () => {
    const old = votes('approved', 'approved', 'approved', 'approved', 'revision', 'approved').map((v) => ({ ...v, policy: undefined }));
    expect(tally(old, 'X')).toMatchObject({ carried: false, earlier: ['dialogue'] });
    expect(tally(old.map((v) => ({ ...v, decision: 'approved' as const })), 'X').carried).toBe(true);
  });
  it('names an approval by the votes it had', () => {
    expect(approvalLabel(4)).toBe('Approved by majority — 4/6');
    expect(approvalLabel(5)).toBe('Approved by majority — 5/6');
    expect(approvalLabel(6)).toBe('Approved by all six agents');
    expect(settledLabel({ by: 'user' })).toBe(OVERRIDE_LABEL);
    expect(settledLabel({ by: 'agents', team: 5 })).toMatch(/five/);
    expect(settledLabel({ by: 'agents', team: 6, votes: { for: KEYS.slice(0, 4), against: KEYS.slice(4), policy: 2 } })).toBe('Approved by majority — 4/6');
  });
  it('lets only a proven defect in a requirement hold up a majority', () => {
    const i = (o: Partial<AgentIssue>) => ({ severity: 'major', status: 'open', refs: [], evidence: [], ...o }) as unknown as AgentIssue;
    const ref = { pid: 'c1.p1', quote: 'x', verified: true };
    expect(blocking(i({ requirement: 'continuity', refs: [ref] }))).toBe(true);
    expect(blocking(i({ requirement: 'continuity' }))).toBe(false);
    expect(blocking(i({ requirement: 'continuity', refs: [{ ...ref, verified: false }] }))).toBe(false);
    expect(blocking(i({ requirement: 'preference', refs: [ref] }))).toBe(false);
    expect(blocking(i({ requirement: 'continuity', refs: [ref], severity: 'minor' }))).toBe(false);
    expect(blocking(i({ requirement: 'continuity', refs: [ref], status: 'resolved' }))).toBe(false);
    // What the app found itself, what the user asked for, and what an earlier version recorded keep their weight.
    expect(blocking(i({}))).toBe(true);
  });
});

describe('deference to the responsible specialist', () => {
  const g = (o: object) => ({ title: 'A point', area: 'dialogue' as const, requirement: 'preference' as const, shown: true, ...o });
  it('lets an agent oppose only with a problem in its own field that it can show', () => {
    // Design judges the outline, which is the story expert's.
    expect(deference('design', 'story', 'revision', [g({})])[0]).toMatch(/answer supports/);
    expect(deference('design', 'story', 'revision', [g({ requirement: 'continuity', shown: false })])).toHaveLength(1);
    expect(deference('design', 'story', 'revision', [g({ requirement: 'continuity' })])).toHaveLength(1);
    expect(deference('design', 'story', 'revision', [g({ area: 'appearance' })])).toHaveLength(1);
    expect(deference('design', 'story', 'revision', [g({ area: 'appearance', requirement: 'continuity', shown: false })])).toHaveLength(1);
    expect(deference('design', 'story', 'revision', [g({ area: 'appearance', requirement: 'continuity' })])).toEqual([]);
    expect(deference('story', 'story', 'revision', [g({})])).toEqual([]);
  });
  it('takes support only from someone else, and only where no conflict is named', () => {
    expect(deference('story', 'story', 'supports', [])).toHaveLength(1);
    expect(deference('design', 'story', 'supports', [])).toEqual([]);
    expect(deference('design', 'story', 'supports', [g({ area: 'appearance', requirement: 'continuity', conflict: true })])[0]).toMatch(/no conflict/);
    expect(deference('design', 'story', 'supports', [g({ requirement: 'continuity', conflict: true })])).toEqual([]);
    expect(DECISION_LABEL.supports).toBe('Approve — supporting the responsible specialist; no conflict found within my expertise.');
  });
  it('asks again when an agent opposes over taste outside its field, and records the support it then gives', async () => {
    const { app, id, s } = await fresh((r) => {
      if (kindOf(r) !== 'council' || councilOn(r).key !== 'bible' || roleOf(r) !== 'design') return mechanical(r);
      const a = councilApproval(r);
      if (r.text.includes('nothing you name is a problem in your own field')) return { ...a, decision: 'supports', own_field: 'Compared every appearance with the text.' };
      return { ...a, decision: 'revision', issues: [complaint([toJudge(r)[0]], { requirement: 'preference' })] };
    });
    await app.setStopAfter(id, 'bible');
    const x = await run(app, id, 'prepare');
    const on = s.seen.filter((r) => kindOf(r) === 'council' && councilOn(r).key === 'bible');
    expect(on.filter((r) => roleOf(r) === 'design')).toHaveLength(2);
    expect(on.find((r) => roleOf(r) === 'design')!.text).toMatch(/The responsible specialist for this work is the Core Story/);
    expect(on.find((r) => roleOf(r) === 'story')!.text).toMatch(/You are the responsible specialist/);
    expect(x.councils.bible.label).toBe('Approved by all six agents');
    expect(x.agents.artifactReviews.find((r) => r.artifact === 'bible' && r.agent === 'design')).toMatchObject({ decision: 'supports', supporting: 'story', checked: 'Compared every appearance with the text.' });
    expect(x.handoffs.records.find((r) => r.artifact === 'bible')!.outcomes).toContainEqual({ agent: 'design', decision: 'supports', checked: 'Compared every appearance with the text.' });
    expect(x.agents.issues).toEqual([]);
  });
  it('counts the support, and still stops at a defect that an agent proved in another field', async () => {
    const { app, id } = await fresh((r) => {
      if (kindOf(r) !== 'council' || councilOn(r).key !== 'bible' || roleOf(r) !== 'design') return mechanical(r);
      const a = councilApproval(r);
      return { ...a, decision: 'supports', earlier_issues: a.earlier_issues.map((e) => ({ ...e, status: 'stands', reason: 'Still so.' })), issues: a.earlier_issues.length ? [] : [shown(r, complaint([toJudge(r)[0]]))] };
    });
    await app.setStopAfter(id, 'bible');
    const x = await run(app, id, 'prepare');
    expect(x.councils.bible.approvals).toEqual(KEYS);
    expect(x.councils.bible.approved).toBe(false);
    expect(x.councils.bible.why.join(' ')).toMatch(/No majority can pass over it/);
    expect(x.plan).toBeNull();
  });
  it('does not take support without a check, and never turns a no into a yes', async () => {
    let blank = 0;
    const { app, id } = await fresh((r) => {
      if (kindOf(r) !== 'council' || councilOn(r).key !== 'bible') return mechanical(r);
      const a = councilApproval(r);
      if (roleOf(r) === 'cinema' && !blank++) return { ...a, decision: 'supports', own_field: ' ' };
      if (roleOf(r) === 'design') return { ...a, decision: 'revision', issues: [complaint([toJudge(r)[0]], { requirement: 'preference' })] };
      return a;
    });
    await app.setStopAfter(id, 'bible');
    const x = await run(app, id, 'prepare');
    expect(blank).toBe(2);
    expect(x.councils.bible).toMatchObject({ approved: true, against: ['design'], label: 'Approved by majority — 5/6' });
    expect(x.agents.artifactReviews.find((r) => r.artifact === 'bible' && r.agent === 'design')!.dissent).toMatch(/recorded as dissent/);
  });
});

/** These agents object to the first revision of the bible, and to every later one. */
const against = (who: AgentKey[], make: (items: string[]) => object): Responder => (r) => {
  if (kindOf(r) !== 'council' || councilOn(r).key !== 'bible' || !who.includes(roleOf(r) as AgentKey)) return mechanical(r);
  const a = councilApproval(r);
  return { ...a, decision: 'revision', earlier_issues: a.earlier_issues.map((e) => ({ ...e, status: 'stands', reason: 'Still so.' })), issues: a.earlier_issues.length ? [] : [make(toJudge(r))] };
};

describe('the council under the rule', () => {
  it('passes at four to two when the objections are preferences, and says who dissented', async () => {
    const who: AgentKey[] = ['dialogue', 'design'];
    const { app, id } = await fresh(against(who, (items) => complaint([items[0]], { requirement: 'preference', severity: 'major' })));
    await app.setStopAfter(id, 'bible');
    const x = await run(app, id, 'prepare');
    expect(x.councils.bible).toMatchObject({ approved: true, against: KEYS.filter((k) => who.includes(k)), label: 'Approved by majority — 4/6', state: 'approved' });
    expect(x.bible!.votes).toMatchObject({ for: ['tone', 'story', 'structure', 'cinema'], against: who, policy: 2 });
    expect(x.agents.issues.map((i) => i.status)).toEqual(['reserved']);
    expect(x.agents.questions).toEqual([]);
    expect(x.job!.log.map((l) => l.text).join(' ')).toMatch(/approved by majority — 4\/6/);
  });

  it('does not pass at three to three, and does not call the limit an approval', async () => {
    const { app, id } = await fresh(against(['cinema', 'dialogue', 'design'], (items) => complaint([items[0]], { requirement: 'preference' })));
    await app.setStopAfter(id, 'bible');
    const x = await run(app, id, 'prepare');
    expect(x.councils.bible).toMatchObject({ approved: false, approvals: ['tone', 'story', 'structure'], state: 'limit', label: 'Paused: configured limit reached' });
    expect(x.job!.outcome!.text).toMatch(/3 of 6 votes/);
    // A split over taste is not turned into a list of decisions for the user.
    expect(x.agents.questions).toEqual([]);
    expect(x.plan).toBeNull();
  });

  it('keeps a proven defect in the way whatever the majority says', async () => {
    const { app, id } = await fresh((r, n) => {
      const a = against(['design'], (items) => complaint([items[0]]))(r, n) as any;
      if (a.issues?.length) a.issues = a.issues.map((i: never) => shown(r, i));
      return a;
    });
    await app.setStopAfter(id, 'bible');
    const x = await run(app, id, 'prepare');
    expect(x.councils.bible.approvals.length).toBe(5);
    expect(x.councils.bible.approved).toBe(false);
    expect(x.councils.bible.why.join(' ')).toMatch(/No majority can pass over it/);
    expect(x.councils.bible.label).toBe('Blocked: user instruction required');
    expect(x.agents.questions[0]).toMatchObject({ issues: ['A001'] });
  });

  it('asks for the evidence of a serious objection, and records it without a veto when there is none', async () => {
    const { app, id, s } = await fresh(against(['design'], (items) => complaint([items[0]])));
    await app.setStopAfter(id, 'bible');
    const x = await run(app, id, 'prepare');
    const told = s.seen.filter((r) => kindOf(r) === 'council' && councilOn(r).key === 'bible' && roleOf(r) === 'design');
    expect(told.length).toBe(3);
    expect(told[1].text).toMatch(/has to quote the book or the words that show it/);
    expect(x.councils.bible).toMatchObject({ approved: true, label: 'Approved by majority — 5/6' });
    expect(x.agents.issues[0]).toMatchObject({ status: 'reserved' });
    expect(asked(s.seen, 'mend')).toEqual([]);
  });

  it('does not let an answer to an older text approve the present one', async () => {
    let app!: Awaited<ReturnType<typeof drafted>>['app'];
    let id = '';
    let scene = '';
    let done = false;
    const d = await drafted((r) => {
      if (kindOf(r) === 'agentReview' && roleOf(r) === 'design' && !done) {
        done = true;
        // As if the text had been changed while the last answer was on its way.
        const v = app.project(id).drafts.find((y) => y.sceneId === scene)!.versions.at(-1)!;
        v.elements = [...v.elements, { type: 'action', text: 'A door closes.' }];
      }
      return mechanical(r);
    });
    ({ app, id, scene } = d);
    const x = await run(app, id, 'agents');
    expect(x.agents.reviews.find((r) => r.agent === 'design' && r.revision === 'V001')!.superseded).toMatch(/cannot approve anything/);
    expect(x.consensus).toMatchObject({ approved: true, revision: 'V002' });
  });

  it('applies the same rule to the screenplay', async () => {
    const { app, id } = await drafted((r) => (kindOf(r) === 'agentReview' && ['tone', 'story'].includes(roleOf(r)!) ? { ...approval(r), decision: 'revision', issues: [issue(firstScene(r), { requirement: 'preference', title: `Taste of ${roleOf(r)}`, problem: `${roleOf(r)} would have written ${roleOf(r) === 'tone' ? 'another mood entirely' : 'more plot here'}` })], earlier_issues: approval(r).earlier_issues.map((e) => ({ ...e, status: 'stands', reason: 'Still.' })) } : mechanical(r)));
    const x = await run(app, id, 'agents');
    expect(x.consensus).toMatchObject({ approved: true, revision: 'V001', against: ['tone', 'story'], label: 'Approved by majority — 4/6' });
    expect(x.review.proposals).toEqual([]);
  });
});
