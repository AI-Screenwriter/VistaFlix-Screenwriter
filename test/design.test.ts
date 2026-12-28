import { afterEach, expect, it } from 'vitest';
import { anywhere, councilOn, kindOf, mechanical, outfitAnswer, toJudge } from './support/answers';
import { asked, closeAll, complaint, fresh, KEYS, objectsTo } from './support/drafted';
import type { Responder } from './support/fakeService';
import { run } from './support/harness';

afterEach(closeAll);

const told = (text: string) => text.split('did not pass')[1] ?? text.slice(-2500);
/** Changes what the stand-in says about someone's look in one scene. */
const looks = (change: (l: any, i: number, a: any, text: string) => void): Responder => (r) => {
  const a = mechanical(r) as any;
  if (kindOf(r) === 'looks') a.looks.forEach((l: any, i: number) => change(l, Number(l.scene.slice(2)) - 1 || i, a, r.text));
  return a;
};

it('keeps the book, a reading of it and a choice for the film apart, and checks the words it cites', async () => {
  let n = 0;
  const { app, id, s } = await fresh((r) => {
    const a = mechanical(r) as any;
    if (kindOf(r) !== 'cast') return a;
    const c = a.characters[0];
    c.source = [{ feature: 'Hair', value: 'Red', origin: 'source', refs: [n++ ? anywhere(r) : { pid: 'c01.p0002', quote: 'her flaming red hair' }], why: '' }];
    return a;
  });
  await app.setStopAfter(id, 'plan');
  const x = await run(app, id, 'prepare');
  const cast = asked(s.seen, 'cast');
  expect(cast[1].text).toContain('her flaming red hair');
  const c = x.design!.characters[0];
  expect(c.source[0]).toMatchObject({ origin: 'source', refs: [{ verified: true }] });
  expect(c.film.every((f) => f.origin === 'choice' && f.why)).toBe(true);
  // One profile for one person, tied to the bible, and one wardrobe record of a real garment.
  expect(x.design!.characters.filter((y) => y.name === c.name).length).toBe(1);
  expect(x.design!.outfits.some((o) => o.character === c.id && o.garments.length)).toBe(true);
});

it('follows a wound and dirt from scene to scene, and refuses a record in which they vanish', async () => {
  let once = false;
  const { app, id, s } = await fresh(looks((l, i) => {
    if (i === 0) l.leaving = ['cut on the left hand', 'mud on the hem'];
    if (i > 0) { l.entering = once ? ['cut on the left hand'] : []; l.leaving = l.entering; }
    if (i === 1 && once) l.cleared = [{ mark: 'mud on the hem', how: 'She brushes it off at the door.' }];
    if (i === 1) once = true;
  }), '', 12);
  const x = await run(app, id, 'prepare');
  expect(x.job!.outcome!.state).toBe('finished');
  expect(asked(s.seen, 'looks').some((r) => /"cut on the left hand" was there at the end of SC001 and is gone, with no reason given/.test(r.text))).toBe(true);
  const mine = x.design!.looks;
  expect(mine.slice(1).every((l) => l.entering.includes('cut on the left hand'))).toBe(true);
  expect(mine[1].cleared[0].how).toMatch(/brushes/);
  // The same clothes go on. Nobody changes because a scene does.
  expect(new Set(mine.map((l) => l.outfit)).size).toBe(1);
  // The Editor Guide carries it to the people who cut the film.
  expect(x.guide!.sections[1].continuity[0].note).toContain('cut on the left hand');
});

it('asks for the reason when someone changes clothes', async () => {
  let n = 0;
  const { app, id, s } = await fresh(looks((l, i, a, text) => {
    const later = text.match(/^(OF\d+) .*"Night clothes"/m)?.[1];
    if (i > 1 && later) l.outfit = later;
    if (i !== 1) return;
    a.outfits = [{ label: 'NEW1', ...outfitAnswer(l.character, 'Night clothes') }];
    l.outfit = 'NEW1';
    l.reason = n++ ? 'A night has passed and she has slept.' : '';
  }), '', 12);
  await app.setStopAfter(id, 'plan');
  await run(app, id, 'prepare');
  await app.setStopAfter(id, null);
  const x = await run(app, id, 'prepare');
  expect(asked(s.seen, 'looks').some((r) => /the outfit is different from SC001, with no reason given/.test(told(r.text)))).toBe(true);
  expect(x.design!.outfits.map((o) => o.name)).toContain('Night clothes');
  // The wardrobe is worked out again from the written scenes. The same outfit does not become a second one.
  expect(x.design!.outfits.filter((o) => o.name === 'Night clothes').length).toBe(1);
  expect(x.design!.looks[1].reason).toMatch(/slept/);
});

it('does not let clothes give a secret away before its scene', async () => {
  let n = 0;
  const { app, id, s } = await fresh((r) => {
    const a = mechanical(r) as any;
    if (kindOf(r) === 'cast') for (const c of a.characters) c.withhold = [{ what: 'wedding ring', until: '' }];
    if (kindOf(r) === 'looks' && !n++) a.looks[0].carries = 'A wedding ring on a chain';
    return a;
  });
  const x = await run(app, id, 'prepare');
  expect(asked(s.seen, 'looks').some((r) => /it shows "wedding ring", which must not be seen/.test(r.text))).toBe(true);
  expect(JSON.stringify(x.design!.looks)).not.toContain('wedding ring');
});

it('keeps what the user locks and does not offer again what the user turned down', async () => {
  let redo = false;
  const { app, id, s } = await fresh((r) => {
    const a = mechanical(r) as any;
    if (kindOf(r) === 'cast' && redo) for (const f of a.characters.flatMap((y: any) => y.film)) f.value = `New ${f.feature}`;
    return a;
  });
  await run(app, id, 'prepare');
  // People of the book who are not in the film are kept aside.
  const c = app.snapshot(id).design!.characters.find((y) => !y.absent)!;
  const hair = c.film.find((f) => f.feature === 'Hair')!.value;
  await app.saveFeature(id, c.id, { feature: 'Face', value: 'A broken nose', why: '' });
  expect(app.snapshot(id).councils.design.state).toBe('changed');
  await expect(app.saveFeature(id, c.id, { feature: 'Face', value: 'Scarred', why: '', origin: 'source', refs: [{ pid: 'c01.p0002', quote: 'a scar on her face' } as never] })).rejects.toThrow(/not in that paragraph/);
  await app.rejectFeature(id, c.id, 'Hair', 'Too plain.');
  redo = true;
  const x = await run(app, id, 'design', { characters: [c.id] });
  const now = x.design!.characters.find((y) => y.id === c.id)!;
  expect(now.id).toBe(c.id);
  expect(now.film.find((f) => f.feature === 'Face')).toMatchObject({ value: 'A broken nose', locked: true });
  expect(now.film.find((f) => f.feature === 'Hair')!.value).toBe('New Hair');
  expect(asked(s.seen, 'cast').at(-1)!.text).toContain(`Hair "${hair}" (Too plain.)`);
});

it('says at once what no longer fits when the user changes a wardrobe record, and keeps the record', async () => {
  const { app, id } = await fresh(mechanical, '', 12);
  const x = await run(app, id, 'prepare');
  const first = x.design!.looks[0];
  const bad = await app.saveLook(id, first.id, { leaving: ['a torn sleeve'] });
  expect(bad.join()).toMatch(/"a torn sleeve" was there at the end of SC001 and is gone/);
  const y = app.snapshot(id);
  expect(y.design!.looks[0]).toMatchObject({ leaving: ['a torn sleeve'], locked: true });
  expect(y.councils.design.approved).toBe(false);
  expect(y.status.complete).toBe(false);
  // The scenes of the screenplay were not touched. The guide names what is out of date.
  expect(y.drafts).toEqual(x.drafts);
});

it('needs all six for the designs too, and judges only the person who changed', async () => {
  let target = '';
  const { app, id, s } = await fresh(objectsTo('design', 'cinema', (r) => complaint([(target = toJudge(r).find((i) => i.startsWith('CH'))!)], { area: 'appearance' }), (r) => {
    const a = mechanical(r) as any;
    if (kindOf(r) === 'mend') for (const y of a.answers) y.text = 'The plain coat is the point: nobody notices her.';
    return a;
  }));
  const x = await run(app, id, 'prepare');
  const all = asked(s.seen, 'council').filter((r) => councilOn(r).key === 'design');
  expect(all.slice(0, 6).length).toBe(6);
  expect(all.length).toBe(7);
  expect(toJudge(all[6])).toEqual([target]);
  expect(x.agents.issues.find((i) => i.artifact === 'design')).toMatchObject({ status: 'resolved' });
  expect(x.councils.design).toMatchObject({ approved: true, approvals: KEYS });
});
