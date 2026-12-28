import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bookIn } from '../src/engine/skills/research';
import { councilApproval, councilOn, kindOf, mechanical, roleOf } from './support/answers';
import { asked, closeAll, fresh } from './support/drafted';
import { Fail, Looked, type Responder } from './support/fakeService';
import { makeApp, run } from './support/harness';

afterEach(closeAll);

const Q = 'What did it mean to keep a vigil lamp burning in a harbor town?';
const PAGES = [
  { url: 'https://museum.example.org/lamps', title: 'Harbor lamps', text: 'A lamp was kept burning in the window until every boat had come home.' },
  { url: 'https://archive.example.edu/customs', title: 'Coastal customs', text: 'Putting the lamp out meant that the family had given up hope.' },
];
const found = (over: Record<string, unknown> = {}, skill: Record<string, unknown> = {}) => new Looked({
  answered: true, limits: 'Northern coasts only.', findings: [{ statement: 'A burning lamp meant that someone was still expected.', kind: 'fact', sources: PAGES.map((p) => ({ url: p.url, title: p.title, publisher: 'Museum', quote: p.text.slice(0, 40) })) }],
  skill: { worth_keeping: false, name: '', agents: [], problem: '', applies: '', exceptions: '', instructions: [], examples: [], confidence: 'low', limits: '', changes_how_everyone_works: false, ...skill }, ...over,
}, PAGES);
const METHOD = {
  worth_keeping: true, name: 'Show waiting through an object', agents: ['cinema'], problem: 'Waiting is internal and hard to film.', applies: 'A character waits for someone over a long time.', exceptions: 'The wait lasts only minutes.', instructions: ['Give the wait an object that has to be tended.'],
  examples: [{ situation: 'A father waits years for a letter.', applies: true, why: 'Long wait' }, { situation: 'A nurse waits all winter for a thaw.', applies: true, why: 'Long wait' }, { situation: 'A man waits for a bus.', applies: false, why: 'Short' }, { situation: 'A cook waits for water to boil.', applies: false, why: 'Short' }], confidence: 'moderate', limits: 'Drama only.',
};
/** One agent finds a gap in what it knows while it reads the interpretation. */
const service = (answer: () => unknown, o: { cases?: (n: string) => boolean; judge?: (r: Parameters<Responder>[0]) => object; question?: string } = {}): Responder => (r) => {
  const k = kindOf(r);
  if (k === 'council' && councilOn(r).key === 'reading' && roleOf(r) === 'story' && !r.text.includes('<looked_up>')) return { ...councilApproval(r), gaps: [{ question: o.question ?? Q, evidence: 'A museum or an archive', topic: 'culture', items: [] }] };
  if (k === 'research') return answer();
  if (k === 'cases') return { cases: [...r.text.split('<cases>')[1].matchAll(/^(\d+)\. (.*)$/gm)].map((m) => ({ number: m[1], applies: o.cases ? o.cases(m[2]) : /father|nurse/.test(m[2]), why: 'As written.' })) };
  if (k === 'judge') return o.judge?.(r) ?? { approves: true, note: 'The evidence supports it.', conflicts_with: [] };
  return mechanical(r);
};
const start = async (r: Responder) => { const d = await fresh(r); await d.app.consent(d.id, true); await d.app.setStopAfter(d.id, 'bible'); return d; };

describe('looking things up', () => {
  it('asks a general question, keeps the sources, and never searches the same thing twice', async () => {
    const { app, id, s, dir } = await start(service(() => found()));
    const x = await run(app, id, 'prepare');
    const sent = s.seen.filter((r) => r.web);
    expect(sent.length).toBe(1);
    // Neither the book nor its people go into a search.
    for (const word of ['Marta', 'Harbor.txt', 'letter she had burned']) expect(sent[0].text + sent[0].system).not.toContain(word);
    expect(x.research[0]).toMatchObject({ id: 'W001', status: 'answered', askedBy: 'story' });
    expect(x.research[0].findings[0].sources).toMatchObject([{ url: PAGES[0].url, verified: true }, { url: PAGES[1].url, verified: true }]);
    expect(x.councils.reading.approved).toBe(true);
    // A second project with the same question uses the answer that is already here.
    const again = await makeApp(s.url, dir);
    await again.app.library();
    const second = await again.app.createProject('Second');
    await again.app.consent(second, true);
    await run(again.app, second, 'research', { question: Q, evidence: '', topic: 'culture' });
    expect(s.seen.filter((r) => r.web).length).toBe(1);
    expect(again.app.snapshot(second).research[0].reused).toMatch(/Nothing was sent again/);
  });

  it('does not rely on a quotation that is not on the page', async () => {
    const { app, id } = await start(service(() => found({ findings: [{ statement: 'Lamps were blue.', kind: 'fact', sources: [{ url: PAGES[0].url, title: 'x', publisher: 'x', quote: 'every lamp was painted blue' }] }] })));
    const x = await run(app, id, 'prepare');
    expect(x.research[0].status).toBe('unanswered');
    expect(x.research[0].findings[0].sources[0].verified).toBe(false);
  });

  it('keeps back a question that would name the book or its people', async () => {
    const { app, id, s } = await start(service(() => found(), { question: 'Why would someone count the 10 lamps along the harbor wall?' }));
    const x = await run(app, id, 'prepare');
    expect(s.seen.filter((r) => r.web)).toEqual([]);
    expect(x.research[0]).toMatchObject({ status: 'withheld' });
    expect(x.councils.bible.approved).toBe(true);
    const p = app.project(id);
    p.records.characters.push({ ...p.records.characters[0], name: 'Marta Vane', aliases: [] });
    expect(bookIn(p, 'What would Marta wear?')).toMatch(/names someone in the book/);
    expect(bookIn(p, 'What did Harbor mean to its readers?')).toMatch(/names the book/);
    expect(bookIn(p, 'What did a harbor master wear?')).toBe('');
  });

  it('says it is not available, without stopping the work, when it is not allowed or refused', async () => {
    const a = await start(service(() => found()));
    await a.app.allowWeb(a.id, false);
    const x = await run(a.app, a.id, 'prepare');
    expect(a.s.seen.filter((r) => r.web)).toEqual([]);
    expect(x.research[0]).toMatchObject({ status: 'unavailable', why: expect.stringMatching(/not allowed/) });
    const b = await start(service(() => new Fail(400, 'web search is not enabled for this organization')));
    const y = await run(b.app, b.id, 'prepare');
    expect(y.research[0].status).toBe('unavailable');
    expect(y.councils.bible.approved).toBe(true);
  });
});

describe('working methods', () => {
  it('are used only after every check, by the agents they are for, and can be rolled back', async () => {
    const { app, id, s, dir } = await start(service(() => found({}, METHOD)));
    let x = await run(app, id, 'prepare');
    const [k] = app.skills();
    expect(k).toMatchObject({ id: 'S001', active: 1 });
    expect(k.versions[0]).toMatchObject({ status: 'active' });
    expect(k.versions[0].checks.map((c) => [c.check, c.passed])).toEqual([['evidence', true], ['general', true], ['cases', true], ['conflicts', true], ['review', true]]);
    // The one who tests it is not told the expected answers.
    expect(asked(s.seen, 'cases')[0].text).not.toContain('Long wait');
    const later = asked(s.seen, 'council').filter((r) => councilOn(r).key === 'bible');
    for (const r of later) expect(r.text.includes('Show waiting through an object')).toBe(roleOf(r) === 'cinema');
    expect(x.skills.map((y) => y.id)).toEqual(['S001']);
    // Nothing about this project is in the library.
    const file = readFileSync(path.join(dir, 'data/skills/library.json'), 'utf8');
    for (const w of ['Marta', 'Harbor"', id]) expect(file).not.toContain(w);
    // Switched off, it is no longer used once the project takes that up. The record stays.
    await app.retireSkill('S001', 1, 'I do not like it.');
    expect(app.snapshot(id).skills.length).toBe(1);
    await app.applySkills(id);
    x = app.snapshot(id);
    expect(x.skills).toEqual([]);
    expect(x.councils.bible.approved).toBe(true);
    expect(app.skills()[0].versions[0]).toMatchObject({ status: 'retired', why: 'I do not like it.' });
    await app.useSkill('S001', 1);
    expect(app.skills()[0].active).toBe(1);
  });

  it('are turned down when a case comes out wrong, a reviewer objects, or the sources are too few', async () => {
    const wrong = await start(service(() => found({}, METHOD), { cases: () => true }));
    await run(wrong.app, wrong.id, 'prepare');
    expect(wrong.app.skills()[0]).toMatchObject({ active: null, versions: [{ status: 'retired' }] });
    await expect(wrong.app.useSkill('S001', 1)).rejects.toThrow(/has not passed its checks/);

    const no = await start(service(() => found({}, METHOD), { judge: (r) => ({ approves: !r.text.includes('You are the Core Story'), note: 'It claims too much.', conflicts_with: [] }) }));
    await run(no.app, no.id, 'prepare');
    expect(no.app.skills()[0].versions[0]).toMatchObject({ status: 'retired', why: expect.stringContaining('It claims too much.') });

    const thin = await start(service(() => { const a = found({}, METHOD); (a.answer as any).findings[0].sources.pop(); return a; }));
    const x = await run(thin.app, thin.id, 'prepare');
    expect(thin.app.skills()[0].versions[0].status).toBe('candidate');
    expect(asked(thin.s.seen, 'cases')).toEqual([]);
    expect(x.skills).toEqual([]);
  });

  it('are dropped when they are really about this book', async () => {
    const { app, id } = await start(service(() => found({}, { ...METHOD, instructions: ['Show someone who counted the 10 lamps along the harbor wall.'] })));
    const x = await run(app, id, 'prepare');
    expect(app.skills()).toEqual([]);
    expect(x.research[0].why).toMatch(/repeats words of the book/);
  });
});
