import { afterEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { flow } from '../src/shared/guide';
import { guideProblems, linesOf, fieldsOf } from '../src/engine/pipeline/guide';
import { councilOn, kindOf, mechanical, scenesIn, toJudge } from './support/answers';
import { asked, closeAll, fresh } from './support/drafted';
import type { Responder } from './support/fakeService';
import { run } from './support/harness';

afterEach(closeAll);

const SAID = ['I counted them twice — once for you, once for me.', 'Don\u2019t open it. Not tonight.', 'The dead keep better time than we do.'];
/** The first scene has two people, a voice from another room, a voice-over and a direction. */
const SCENE = [
  { type: 'character', text: 'NARRATOR' }, { type: 'parenthetical', text: '(barely audible)' }, { type: 'dialogue', text: SAID[0] },
  { type: 'action', text: 'A knock at the door. She does not move.' },
  { type: 'character', text: 'OLD MAN (O.S.)' }, { type: 'dialogue', text: SAID[1] },
  { type: 'character', text: 'NARRATOR (V.O.)' }, { type: 'dialogue', text: SAID[2] },
];
const staged = (then: Responder = mechanical): Responder => (r, n) => {
  if (kindOf(r) !== 'draft') return then(r, n);
  const a = mechanical(r) as any;
  if (r.text.includes('Write SC001 now')) a.elements.splice(2, 0, ...SCENE);
  return a;
};

describe('the Editor Guide', () => {
  it('copies scene numbers, speakers and words exactly, and keeps delivery, action and sound apart from them', async () => {
    const { app, id, s } = await fresh(staged(), '', 12);
    const x = await run(app, id, 'prepare');
    expect(x.guide!.sections.map((g) => g.scene)).toEqual(x.plan!.scenes.map((y) => y.id));
    for (const g of x.guide!.sections) {
      const d = x.drafts.find((y) => y.sceneId === g.scene)!;
      const els = d.versions.find((v) => v.v === d.current)!.elements;
      expect(g.lines.map((l) => l.text)).toEqual(els.filter((e) => e.type === 'dialogue').map((e) => e.text));
      expect(g.version).toBe(d.current);
      // Following the guide from top to bottom gives the scene in its own order.
      const order = flow(g).map((f) => (f.kind === 'line' ? `say ${f.line.n}` : 'act'));
      const real = els.flatMap((e) => (e.type === 'action' ? ['act'] : e.type === 'dialogue' ? ['say'] : []));
      expect(order.map((o) => o.split(' ')[0])).toEqual(real);
    }
    const g = x.guide!.sections[0];
    expect(g.lines.slice(0, 3)).toMatchObject([
      { speaker: 'NARRATOR', heard: 'on-screen', text: SAID[0], delivery: 'Speak quietly.' }, { speaker: 'OLD MAN', heard: 'off-screen', text: SAID[1], delivery: '' }, { speaker: 'NARRATOR', heard: 'voice-over', text: SAID[2] },
    ]);
    expect(g.characters).toEqual(expect.arrayContaining(['OLD MAN']));
    expect(g.place).toBe('Inside: Room Sc001');
    expect(g.time).toBe('Day');
    // How time moves on is said in every scene after the first.
    expect(x.guide!.sections[1].day).toContain('Time since the scene before: a day');
    // The writer of the guide never returns what people say, so it cannot change it.
    expect(asked(s.seen, 'guide')[0].schema.properties.scenes.items.properties).not.toHaveProperty('lines');
  });

  it('sends back anything made up, reworded, left out or written in jargon', async () => {
    const { app, id } = await fresh(staged());
    await run(app, id, 'prepare');
    const p = app.project(id);
    const g = p.guide!.sections[0];
    const ok = fieldsOf(g);
    expect(guideProblems(p, g.scene, ok)).toEqual([]);
    const bad = (over: object) => guideProblems(p, g.scene, { ...ok, ...over }).join(' ');
    expect(bad({ actions: [...ok.actions, { text: 'She starts to cry.', from: [] }] })).toMatch(/names no part of the scene/);
    expect(bad({ actions: ok.actions.slice(1) })).toMatch(/is not covered/);
    expect(bad({ actions: [...ok.actions].reverse() })).toMatch(/not in the order/);
    expect(bad({ show: [{ text: 'INT. a room, seen in POV', from: [1] }] })).toMatch(/Say it in plain words/);
    expect(bad({ delivery: [] })).toMatch(/has the direction "barely audible"/);
    expect(bad({ delivery: [...ok.delivery, { line: 2, text: 'He says "please keep the letter closed tonight" softly.' }] })).toMatch(/Never reword what is said/);
    expect(bad({ sound: [{ what: 'A knock', kind: 'effect', starts: 'After line 1', stops: '', from: [6] }] })).toMatch(/needs a start and a stop/);
    // Changed words can only come from outside, and are found.
    const els = p.drafts[0].versions.at(-1)!.elements;
    expect(linesOf(els)[0].text).toBe(SAID[0]);
    g.lines[0].text = 'I counted them two times.';
    expect(app.snapshot(id).councils.guide.approved).toBe(false);
  });

  it('writes again only the scene that changed, and does not count an approval for older words', async () => {
    const { app, id, s } = await fresh(staged(), '', 12);
    let x = await run(app, id, 'prepare');
    const before = x.guide!.sections;
    expect(x.councils.guide.approved).toBe(true);
    const d = x.drafts[1];
    const els = structuredClone(d.versions.find((v) => v.v === d.current)!.elements);
    els[els.length - 1].text = 'I never burned it.';
    await app.saveScene(id, d.sceneId, els, 'A clearer last line.');
    x = app.snapshot(id);
    expect(x.consensus.approved).toBe(false);
    expect(x.councils.guide.approved).toBe(false);
    const n = s.seen.length;
    x = await run(app, id, 'prepare');
    const again = s.seen.slice(n);
    expect(asked(again, 'guide').flatMap(scenesIn).map((y) => y.id)).toEqual([d.sceneId]);
    for (const r of again.filter((y) => kindOf(y) === 'council' && councilOn(y).key === 'guide')) expect(toJudge(r)).toEqual([`EG-${d.sceneId}`]);
    expect(x.guide!.sections[1].lines.at(-1)!.text).toBe('I never burned it.');
    expect(x.guide!.sections[0]).toEqual(before[0]);
    expect(x.guide!.sections[2]).toEqual(before[2]);
    expect(x.councils.guide).toMatchObject({ approved: true, revision: 'GR002' });
    expect(x.status.complete).toBe(true);
  });

  it('says in every exported copy which screenplay it explains and whether that is approved', async () => {
    const { app, id } = await fresh(staged());
    let x = await run(app, id, 'prepare');
    const word = async () => {
      await run(app, id, 'export', { script: [], reports: [], guide: ['docx'], sourceMap: false, sceneNumbers: true, writer: '', contact: '' });
      const out = (await app.lastExport(id))!;
      const f = out.files.find((y) => y.name.includes('Editor Guide'))!;
      const z = await JSZip.loadAsync(readFileSync(path.join(out.folder, f.name)));
      return { out, text: (await z.file('word/document.xml')!.async('string')).replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '') };
    };
    const a = await word();
    expect(a.out.guide).toMatchObject({ id: 'GR001', screenplay: 'V001', approved: true });
    expect(a.text).toContain('Editor Guide GR001, for screenplay V001. Approved by all six agents');
    for (const t of SAID) expect(a.text).toContain(t);
    // Every kind of information has its own label, in words and not by color alone.
    const labels = ['Scene goal', 'What to show', 'ACTION 1', 'Sound', 'Editing notes', 'Continuity'];
    for (const l of labels) expect(a.text.toLowerCase()).toContain(l.toLowerCase());
    expect(a.text).toContain('None required');
    const g = x.guide!.sections[0];
    await app.saveGuide(id, g.id, { ...fieldsOf(g), goal: 'Show that she is afraid of the letter.' });
    x = app.snapshot(id);
    expect(x.councils.guide.approved).toBe(false);
    const b = await word();
    expect(b.out.guide!.approved).toBe(false);
    expect(b.text).toContain('Not approved by all six agents');
    expect(b.text).toContain('Show that she is afraid of the letter.');
  });

  it('asks before it touches text the user locked', async () => {
    const { app, id, s } = await fresh(staged(), '', 12);
    let x = await run(app, id, 'prepare');
    const g = x.guide!.sections[0];
    await app.saveGuide(id, g.id, { ...fieldsOf(g), goal: 'My own words.' });
    x = await run(app, id, 'prepare');
    expect(x.guide!.sections[0].goal).toBe('My own words.');
    expect(x.councils.guide.approved).toBe(true);
    const d = x.drafts[0];
    const els = structuredClone(d.versions.find((v) => v.v === d.current)!.elements);
    els.push({ type: 'action', text: 'She lights the last lamp.' });
    await app.saveScene(id, d.sceneId, els, '');
    x = await run(app, id, 'prepare');
    expect(x.job!.outcome!.state).toBe('waiting');
    const q = x.agents.questions.find((y) => y.section === g.id && !y.answer)!;
    expect(q.options.map((o) => o.label)).toEqual(['Bring it up to date', 'Keep my text']);
    expect(x.guide!.sections[0].goal).toBe('My own words.');
    await app.answerQuestion(id, q.id, 'Bring it up to date');
    const n = s.seen.length;
    x = await run(app, id, 'prepare');
    expect(asked(s.seen.slice(n), 'guide').flatMap(scenesIn).map((y) => y.id)).toEqual([g.scene]);
    expect(x.guide!.sections[0].goal).toBe('Show that the person is waiting.');
    expect(x.guide!.sections[0].history.some((h) => h.by === 'user')).toBe(true);
    expect(x.status.complete).toBe(true);
  });

  it('takes a part nobody can explain back to the screenplay instead of making something up', async () => {
    let once = false;
    const { app, id } = await fresh(staged((r) => {
      const a = mechanical(r) as any;
      if (kindOf(r) === 'guide' && !once) { once = true; a.scenes[0].unclear = [{ part: 2, question: 'Is she alone in the room?' }]; }
      return a;
    }));
    const x = await run(app, id, 'prepare');
    const i = x.agents.issues.find((y) => y.title === 'An editor cannot tell what to show')!;
    expect(i.artifact).toBeUndefined();
    expect(i.status).not.toBe('open');
    expect(x.agents.revisions.at(-1)!.id).toBe('V002');
    expect(x.guide!.sections[0].version).toBe(x.drafts[0].current);
    expect(x.status.complete).toBe(true);
  });
});
