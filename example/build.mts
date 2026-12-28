/**
 * Builds assets/example.zip by running the bundled story through the real engine, from import to export.
 * The only stand-in is the AI service: a local server hands back the prepared answers in this folder.
 * Run with: npm run example
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { REVIEWS } from '../src/shared/labels';
import { kindOf } from '../test/support/answers';
import { fakeService } from '../test/support/fakeService';
import { makeApp, root, run } from '../test/support/harness';
import { agents } from './agents';
import { bible, brief, crosscheck, leftOut, reading, sequences, structure } from './answers';
import { panel } from './panel';
import { reviews } from './reviews';
import { scenes } from './scenes';

const NOTICE = 'This example shows the whole workflow on a short public-domain story. Its reading, plan, scenes and reviews, and everything the five editorial agents say, were written by Claude while the app was being built, and Claude also made the choices a user would make. They passed through the app\'s own checks, but they did not come from a live AI service. The result is a short film, because the story does not hold a feature.';

const five = panel(agents, false);
const service = await fakeService((s) => {
  const k = kindOf(s);
  const last = s.text.slice(-6000);
  switch (k) {
    case 'read': return reading;
    case 'crosscheck': return crosscheck;
    case 'bible': return { entries: Object.entries(bible).filter(([key]) => new RegExp(`^- ${key} \\(`, 'm').test(s.text.split('Sections to write now')[1])).flatMap(([, v]) => v) };
    case 'brief': return brief;
    case 'structure': return structure;
    case 'sequence': return sequences[s.text.match(/Plan sequence Q\d+, "([^"]+)"/)![1]];
    case 'leftout': return leftOut;
    case 'draft': return scenes[s.text.match(/Write (SC\d+) now/)![1]];
    case 'review': {
      const r = REVIEWS.find((x) => x.key !== 'formatting' && last.includes(LENS[x.key]))!;
      return reviews[r.key];
    }
    case 'study': return five.study(s);
    case 'challenge': return five.challenge(s);
    case 'ruling': return five.ruling(s);
    case 'agentReview': return five.review(s);
    case 'fix': return five.fix(s);
    default: throw new Error(`Nothing prepared for "${k}"`);
  }
});
/** Words that pick out each review in the request. */
const LENS: Record<string, string> = {
  fidelity: 'Compare the screenplay with the book', character: 'Follow each character', logic: 'Trace cause and effect', continuity: 'Check time of day', payoffs: 'List what is planted', emotion: 'Follow the feeling',
  pacing: 'Judge length', filmability: 'Find anything that cannot be seen', dialogue: 'Find exposition',
};

const { app } = await makeApp(service.url);
app.settings.provider.priceInput = app.settings.provider.priceOutput = 0;
const id = await app.createProject('Owl Creek Bridge');
await run(app, id, 'ingest', { file: path.join(root, 'example/source/An Occurrence at Owl Creek Bridge.txt') });
await run(app, id, 'read');

await app.decideInterpretation(id, 'I010', { reading: 'The scout may be baiting a trap, or only keeping up his disguise. Nobody can tell which, and the film should not either.', basis: 'uncertain', note: 'Leave it open. He must be playable both ways.' });
await app.decideInterpretation(id, 'I013', { reading: 'The heightened senses are joy and evidence at once. Clues may appear from the first moment of the escape, but nothing on screen may point at them.', basis: 'interpretation', note: 'Fair clues from the start, never underlined.' });

let s = await run(app, id, 'study');
const open = s.agents.questions.filter((q) => !q.answer);
if (open.length !== 1) throw new Error(`One disputed choice was expected, and there are ${open.length}`);
await app.answerQuestion(id, open[0].id, open[0].options[0].label, 'He may only say what is safe for him to say, and Farquhar must not hear it.');

s = await run(app, id, 'bible');
const entry = (title: string) => structuredClone(s.bible!.entries.find((e) => e.title === title)!);
for (const t of ['The plank', 'The watch', 'The escape is not happening']) await app.saveEntry(id, { ...entry(t), mustPreserve: true });
s = app.snapshot(id);
await app.saveEntry(id, { ...entry('Peyton Farquhar'), filmChange: { text: 'In the film we see him ignore Isom, a man he holds in slavery, who tries to tell him what the rider is. Isom is not in the book.', approved: true, at: new Date().toISOString() } });
await app.accept(id, 'bible');

s = await run(app, id, 'brief');
await app.saveBrief(id, s.brief!);
s = await run(app, id, 'plan');
await app.decide(id, [...s.plan!.scenes, ...s.plan!.omissions].map((x) => x.id), 'approved');
await app.accept(id, 'plan');
s = await run(app, id, 'draft');
console.log(`${s.stats!.pages} pages, ${s.stats!.minutesLow} to ${s.stats!.minutesHigh} minutes`, s.stats!.scenePages.map((x) => `${x.sceneId} ${x.eighths}/8`).join(', '));

s = await run(app, id, 'agents');
console.log(s.agents.runs.at(-1)!.outcome);
if (!s.consensus.approved || s.agents.revisions.length !== 2) throw new Error('The five agents were expected to agree on the second revision');
s = await run(app, id, 'review', { kinds: REVIEWS.map((r) => r.key) });
console.log(s.status.headline, s.status.outstanding);
for (const f of s.review.findings) console.log(f.id, f.review, f.severity, f.status, f.title, f.evidence.every((e) => e.verified) ? '' : 'QUOTE NOT FOUND');

await run(app, id, 'export', { script: ['pdf', 'docx', 'fountain', 'fdx'], reports: ['bible', 'plan', 'continuity', 'issues', 'agents', 'breakdown', 'companion'], sourceMap: true, sceneNumbers: false, writer: '', contact: '' });
const last = (await app.lastExport(id))!;
const out = path.join(root, 'example/output');
await fs.rm(out, { recursive: true, force: true });
await fs.cp(last.folder, out, { recursive: true });

// The bundled copy carries no consent, no usage and no saved requests: whoever opens it starts clean.
const p = app.project(id);
p.meta.notice = NOTICE;
delete p.meta.consent;
p.job = null;
p.usage = [];
await fs.rm(path.join(p.dir, 'usage.jsonl'), { force: true });
await fs.rm(path.join(p.dir, 'calls'), { recursive: true, force: true });
await p.save('meta', 'job');
await fs.copyFile(await p.backup('example'), path.join(root, 'assets/example.zip'));
await service.close();
console.log('Wrote assets/example.zip');
