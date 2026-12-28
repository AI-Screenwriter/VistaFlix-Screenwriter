import { afterEach, describe, expect, it } from 'vitest';
import { anywhere, councilApproval, councilOn, kindOf, mechanical, roleOf, toJudge, within } from './support/answers';
import { asked, closeAll, complaint, shown, fresh, KEYS, objectsTo } from './support/drafted';
import type { Responder, Seen } from './support/fakeService';
import { makeApp, run } from './support/harness';

afterEach(closeAll);

const reviews = (seen: Seen[], key: string) => asked(seen, 'council').filter((x) => councilOn(x).key === key);
const solved = (r: Seen, changes: object[], remove: object[] = []) => ({ ...(mechanical(r) as object), changes, remove, answers: [...within(r, 'issues').matchAll(/^(A\d+) \[/gm)].map((m) => ({ issue: m[1], outcome: 'solved', text: 'Put right.', source: [] })) });
const entry = (r: Seen, over: object) => ({ section: 'themes', title: 'Entry for themes', summary: 'A better summary.', details: ['How it is dramatized', 'Emotional promise'].map((label) => ({ label, value: 'In what she does.' })), kind: 'fact', basis: 'explicit', uncertainty: '', matters: 'It carries the film.', risk: 'It could be lost.', related: [], interpretations: [], preserve: { what: 'The silence', why: 'It is the point.', loss: 'The point.', alternatives: 'A look.' }, refs: [anywhere(r)], importance: 'essential', ...over });
const seq = { shape: [], technique: [], scene: [], omission: [], after: '', sequence: '' };
const mending = (key: string, f: (r: Seen) => unknown): Responder => (r) => (kindOf(r) === 'mend' && r.system.includes({ bible: 'the story bible:', plan: 'the adaptation plan:', design: 'the design of the people', reading: 'the interpretation of the book:', guide: 'the Editor Guide:' }[key]!) ? f(r) : mechanical(r));

describe('six separate approvals of one exact revision', () => {
  it('approves sound work as it is, without a correction for its own sake', async () => {
    const { app, id, s } = await fresh(mechanical);
    await app.setStopAfter(id, 'plan');
    const x = await run(app, id, 'prepare');
    expect(x.job!.outcome).toMatchObject({ state: 'stopped' });
    for (const k of ['reading', 'bible', 'plan'] as const) {
      expect(reviews(s.seen, k).map(roleOf)).toEqual(KEYS);
      expect(x.councils[k]).toMatchObject({ state: 'approved', approvals: KEYS });
    }
    expect(asked(s.seen, 'mend')).toEqual([]);
    // Nothing of the agents is the user's word.
    expect(x.plan!.approved).toMatchObject({ by: 'agents' });
    expect(x.drafts).toEqual([]);
  });

  it('has a weak bible entry corrected, and judges again only what changed', async () => {
    let target = '';
    const { app, id, s } = await fresh(objectsTo('bible', 'tone', (r) => complaint([(target = toJudge(r)[0])]), mending('bible', (r) => solved(r, [{ id: target, ...entry(r, {}) }]))));
    await app.setStopAfter(id, 'bible');
    const x = await run(app, id, 'prepare');
    const all = reviews(s.seen, 'bible');
    expect(all.map((r) => councilOn(r).rev)).toEqual([...KEYS.map(() => 'BR001'), ...KEYS.map(() => 'BR002')]);
    for (const r of all.slice(6)) expect(toJudge(r)).toEqual([target]);
    // While they read the first revision, nobody was told of the objection.
    for (const r of all.slice(0, 6)) expect(r.text).not.toContain('COUNCIL-OBJECTION');
    expect(x.bible!.entries.find((e) => e.id === target)!.summary).toBe('A better summary.');
    expect(x.bible!.entries.find((e) => e.id === target)!.history!.at(-1)).toMatchObject({ issues: ['A001'], before: { summary: 'Summary.' } });
    expect(x.agents.issues[0]).toMatchObject({ artifact: 'bible', status: 'resolved' });
    expect(x.councils.bible).toMatchObject({ approved: true, revision: 'BR002', approvals: KEYS });
  });

  it('settles an unsupported objection with the passage, not with a vote or a change', async () => {
    const { app, id, s } = await fresh(objectsTo('bible', 'story', (r) => complaint([toJudge(r)[0]]), (r) => {
      const a = mechanical(r) as any;
      if (kindOf(r) === 'mend') for (const x of a.answers) Object.assign(x, { outcome: 'contested-fact', text: 'The book says so.', source: [anywhere(r)] });
      if (kindOf(r) === 'ruling') a.ruling = 'withdrawn';
      return a;
    }));
    await app.setStopAfter(id, 'bible');
    const x = await run(app, id, 'prepare');
    expect(x.agents.issues[0]).toMatchObject({ status: 'withdrawn' });
    expect(x.agents.issues[0].history.at(-1)!.text).toMatch(/Source check: withdrawn.*c\d+\.p\d+ "/);
    expect(reviews(s.seen, 'bible').map(roleOf)).toEqual([...KEYS, 'story']);
    expect(x.councils.bible).toMatchObject({ approved: true, revision: 'BR001' });
  });

  it('never calls a limit an agreement, and does not write from work that is not approved', async () => {
    const stubborn: Responder = (r) => {
      if (kindOf(r) !== 'council' || councilOn(r).key !== 'plan' || roleOf(r) !== 'dialogue') return mechanical(r);
      const a = councilApproval(r);
      return a.earlier_issues.length ? { ...a, decision: 'revision', earlier_issues: a.earlier_issues.map((e) => ({ ...e, status: 'stands', reason: 'Still wrong.' })) } : { ...a, decision: 'revision', issues: [shown(r, complaint(['SHAPE']))] };
    };
    const { app, id, s } = await fresh(stubborn);
    const x = await run(app, id, 'prepare');
    expect(x.job!.outcome!.state).not.toBe('finished');
    expect(x.councils.plan.approved).toBe(false);
    expect(x.councils.plan.approvals).not.toContain('dialogue');
    expect(['limit', 'user']).toContain(x.councils.plan.state);
    expect(x.plan!.approved).toBeUndefined();
    expect(x.drafts).toEqual([]);
    expect(x.status.complete).toBe(false);
    // Starting again without anything new asks nothing new.
    const n = s.seen.length;
    await run(app, id, 'prepare');
    expect(s.seen.length).toBe(n);
    // The user may take it as it stands. That is recorded as the user's, and never as the agents'.
    await app.accept(id, 'plan', 'Good enough for me.');
    const y = app.snapshot(id);
    expect(y.councils.plan).toMatchObject({ approved: false, state: 'accepted' });
    expect(y.plan!.approved!.by).not.toBe('agents');
  });

  it('stops at its budget without agreement, and carries on from there', async () => {
    const { app, id, s } = await fresh(mechanical);
    await app.setAgentLimits(id, { maxRounds: 3, spend: 0, requests: 2, revisions: 'automatic', minutes: 0, research: 0 });
    let x = await run(app, id, 'prepare');
    expect(x.job!.outcome!.state).toBe('limit');
    expect(x.councils.reading.approved).toBe(false);
    const n = reviews(s.seen, 'reading').length;
    expect(n).toBeLessThan(6);
    await app.setAgentLimits(id, { maxRounds: 3, spend: 0, requests: 0, revisions: 'automatic', minutes: 0, research: 0 });
    x = await run(app, id, 'prepare');
    expect(x.job!.outcome!.state).toBe('finished');
    expect(reviews(s.seen, 'reading').map(roleOf)).toEqual(KEYS);
  });

  it('carries on after a crash in the middle of a meeting without asking anyone twice', async () => {
    let app!: Awaited<ReturnType<typeof fresh>>['app'];
    let id = '';
    let n = 0;
    const d = await fresh(async (r) => {
      if (kindOf(r) === 'council' && councilOn(r).key === 'plan' && ++n === 4) { app.stopJob(id); await new Promise((ok) => setTimeout(ok, 120)); }
      return mechanical(r);
    });
    ({ app, id } = d);
    await app.startJob(id, 'prepare');
    await app.settle(id);
    expect(app.snapshot(id).agents.artifactReviews.filter((x) => x.artifact === 'plan').map((x) => x.agent)).toEqual(KEYS.slice(0, 3));
    const again = await makeApp(d.s.url, d.dir);
    await again.app.library();
    await again.app.resumeJob(id);
    await again.app.settle(id);
    expect(again.app.snapshot(id).job!.outcome).toMatchObject({ state: 'finished' });
    // The one that was cut off is asked once more. Nobody else is.
    expect(reviews(d.s.seen, 'plan').map(roleOf)).toEqual([...KEYS.slice(0, 4), ...KEYS.slice(3)]);
    expect(asked(d.s.seen, 'study').length).toBe(6);
  });
});

describe('the adaptation plan', () => {
  it('puts back something left out when an agent shows what it did', async () => {
    const { app, id, s } = await fresh((r, n) => {
      const a = mechanical(r) as any;
      if (kindOf(r) === 'structure') { const last = a.sequences.at(-1); a.left_out = [last.book_scenes.pop()]; a.sequences = a.sequences.filter((q: any) => q.book_scenes.length); for (const q of a.sequences) q.minutes = 12 / a.sequences.length; }
      return base(r, n) ?? a;
    }, '', 12);
    const object = objectsTo('plan', 'story', () => complaint(['OM001'], { title: 'The film loses its turn', area: 'emotion' }), mending('plan', (r) => {
      const b = r.text.match(/OM001[^\n]*?\b(B\d+)/)![1];
      return solved(r, [{ ...seq, id: '', after: '', sequence: 'Q1', scene: [{ heading: 'EXT. HARBOR - NIGHT', treatment: 'condensed', what_happens: 'She burns the letter.', dramatic_purpose: 'The turn', emotional_purpose: 'Loss', experience: 'Dread', inner_to_outer: '', design: '', characters: ['Narrator'], serves: [], minutes: 1, book_scenes: [b], refs: [], explanation: 'It is the turn of the story.', gained: 'The turn', cost: 'A minute', consequences: { continuity: '', pacing: '', character: '', payoffs: '' }, major: false, alternatives: [] }] }], [{ id: 'OM001', why: 'It is back in the film.' }]);
    }));
    function base(r: Seen, n: number) { return ['council', 'mend'].includes(kindOf(r)) ? object(r, n) : undefined; }
    await app.setStopAfter(id, 'plan');
    const x = await run(app, id, 'prepare');
    expect(x.plan!.omissions).toEqual([]);
    const back = x.plan!.scenes.find((y) => y.heading === 'EXT. HARBOR - NIGHT')!;
    expect(back.history!.at(-1)!.note).toMatch(/in place of OM001/);
    expect(x.councils.plan).toMatchObject({ approved: true, revision: 'PR002' });
    expect(reviews(s.seen, 'plan').length).toBe(12);
  });

  it('catches a fault of the whole that no single scene shows', async () => {
    const { app, id } = await fresh(objectsTo('plan', 'structure', () => complaint(['SHAPE'], { area: 'causality', title: 'The answer comes before the question' }), mending('plan', (r) => {
      const ids = [...new Set([...within(r, 'all_items').matchAll(/^(SC\d+) /gm)].map((m) => m[1]))];
      const q = [...new Set([...within(r, 'all_items').matchAll(/\b(Q\d+)\b/g)].map((m) => m[1]))];
      return solved(r, [{ ...seq, id: 'SHAPE', shape: [{ structure_note: 'The question first.', sequences: q.map((y) => ({ id: y, title: y, purpose: 'Advance', turning_point: 'A turn', minutes: 4 })), order: [...ids].reverse() }] }]);
    })), '', 12);
    await app.setStopAfter(id, 'plan');
    const x = await run(app, id, 'prepare');
    expect(x.plan!.scenes.map((y) => y.id)).toEqual(['SC003', 'SC002', 'SC001']);
    expect(x.plan!.structureNote).toBe('The question first.');
    expect(x.councils.plan.approved).toBe(true);
  });

  it('keeps what the app itself found open, even when an agent calls it solved', async () => {
    let lost = '';
    const { app, id, s } = await fresh((r, n) => {
      const a = mechanical(r) as any;
      if (kindOf(r) === 'sequence') for (const x of a.scenes) { lost = x.serves[0]; x.serves = x.serves.slice(1); }
      return kindOf(r) === 'sequence' ? a : fix(r, n);
    }, '', 12);
    const fix = mending('plan', (r) => {
      const b = r.text.match(/^SC001 [^\n]*?\b(B\d+)/m)![1];
      return solved(r, [{ ...seq, id: 'SC001', sequence: 'Q1', scene: [{ heading: 'INT. ROOM - DAY', treatment: 'condensed', what_happens: 'She reads the letter.', dramatic_purpose: 'The turn', emotional_purpose: 'Loss', experience: 'Dread', inner_to_outer: '', design: '', characters: ['Narrator'], serves: [lost], minutes: 4, book_scenes: [b], refs: [], explanation: 'It carries what was lost.', gained: 'The turn', cost: 'A minute', consequences: { continuity: '', pacing: '', character: '', payoffs: '' }, major: false, alternatives: [] }] }]);
    });
    await app.setStopAfter(id, 'plan');
    const x = await run(app, id, 'prepare');
    expect(asked(s.seen, 'mend').length).toBe(1);
    const i = x.agents.issues.find((y) => y.title === 'Found by the app' && y.problem.includes(lost))!;
    expect(i.history.some((h) => h.by === 'app' && /still finds it/.test(h.text))).toBe(true);
    expect(i.status).toBe('resolved');
    expect(x.councils.plan).toMatchObject({ approved: true, revision: 'PR002' });
  });

  it('weighs four techniques with evidence, takes "not used" for an answer, and does not weigh them again', async () => {
    const { app, id, s } = await fresh(mechanical);
    await app.setStopAfter(id, 'plan');
    const x = await run(app, id, 'prepare');
    expect(x.plan!.techniques!.map((t) => [t.id, t.decision])).toEqual([['CT1', 'decline'], ['CT2', 'decline'], ['CT3', 'decline'], ['CT4', 'decline']]);
    for (const t of x.plan!.techniques!) expect(t.refs[0].verified).toBe(true);
    const n = asked(s.seen, 'techniques').length;
    await run(app, id, 'prepare');
    expect(asked(s.seen, 'techniques').length).toBe(n);
  });

  it('takes the user\'s decision on a technique as binding, and has the plan follow it', async () => {
    const { app, id, s } = await fresh(mending('plan', (r) => solved(r, [])));
    await app.setStopAfter(id, 'plan');
    await run(app, id, 'prepare');
    await expect(app.setTechnique(id, 'time', { decision: 'use', finding: '' })).rejects.toThrow(/Say what the film should do/);
    await app.setTechnique(id, 'time', { decision: 'use', finding: 'Tell it in one night.' });
    expect(app.snapshot(id).councils.plan.approved).toBe(false);
    const x = await run(app, id, 'prepare');
    expect(asked(s.seen, 'mend').at(-1)!.text).toContain('Tell it in one night.');
    expect(x.plan!.techniques!.find((t) => t.key === 'time')).toMatchObject({ decision: 'use', byUser: true, finding: 'Tell it in one night.' });
  });
});

describe('what the user locks', () => {
  it('is not changed by a correction. The user is asked when an agent quotes a passage against it', async () => {
    let target = '';
    const { app, id, s } = await fresh(mechanical);
    await app.setStopAfter(id, 'bible');
    await run(app, id, 'prepare');
    target = app.snapshot(id).bible!.entries[0].id;
    await app.saveEntry(id, { ...structuredClone(app.snapshot(id).bible!.entries[0]), summary: 'My own words.' });
    await app.lockEntry(id, target, true);
    expect(app.snapshot(id).councils.bible.approved).toBe(false);
    const n = s.seen.length;
    const x = await run(app, id, 'prepare');
    const again = s.seen.slice(n);
    // Only the bible is looked at again, and in it only what the user changed.
    expect(new Set(again.map((r) => councilOn(r).key))).toEqual(new Set(['bible']));
    for (const r of again) { expect(toJudge(r)).toEqual([target]); expect(r.text).toContain(`The user has settled ${target}`); }
    expect(x.bible!.entries.find((e) => e.id === target)!.summary).toBe('My own words.');
    expect(x.councils.bible.approved).toBe(true);
  });

  it('withdraws only the approvals a change touches', async () => {
    const { app, id, s } = await fresh(mechanical, '', 12);
    let x = await run(app, id, 'prepare');
    expect(x.status.complete).toBe(true);
    const e = x.bible!.entries.find((y) => y.section === 'world')!;
    await app.saveEntry(id, { ...structuredClone(e), summary: 'The harbor froze that year.' });
    x = app.snapshot(id);
    expect(x.councils.bible.state).toBe('changed');
    expect(x.councils.reading.state).toBe('approved');
    expect(x.status.complete).toBe(false);
    const n = s.seen.length;
    x = await run(app, id, 'prepare');
    const again = s.seen.slice(n).map(kindOf);
    for (const k of ['read', 'study', 'challenge', 'bible', 'structure', 'sequence', 'cast', 'techniques']) expect(again).not.toContain(k);
    expect(x.job!.outcome!.state).toBe('finished');
    expect(x.status.complete).toBe(true);
  });
});
