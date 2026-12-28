/**
 * Builds assets/example.zip by running the bundled story through the real engine, from import to export.
 * The only stand-in is the AI service: a local server hands back the prepared answers in this folder.
 * Run with: npm run example
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { REVIEWS } from '../src/shared/labels';
import { askedFor, kindOf } from '../test/support/answers';
import { fakeService } from '../test/support/fakeService';
import { makeApp, root, run } from '../test/support/harness';
import { agents } from './agents';
import { bible, brief, crosscheck, reading, sequences, structure } from './answers';
import { beats, lookbook, mandate, movement, outline, visuals, type Point } from './chain';
import { enrich, panel, settle } from './panel';
import { firstReviews, reviews } from './reviews';
import { scenes } from './scenes';
import { more, settled } from './six';

const NOTICE = 'This example shows the whole workflow on a short public-domain story. Its reading, plan, scenes and reviews, and everything the six editorial agents say, were written by Claude while the app was being built, and Claude also made the choices a user would make. They passed through the app\'s own checks, but they did not come from a live AI service. The result is a short film, because the story does not hold a feature.';

const six = panel(agents, false);
const readings = settle(reading.interpretations, crosscheck, settled);
/** The plan was written against titles in this order. The ids they get depend on how the bible is built. */
const TITLES = ['engine', 'premise', 'themes', 'characters', 'chronology', 'world', 'places', 'conflicts', 'secrets', 'knowledge', 'ending'].flatMap((k) => bible[k].map((e) => (e as { title: string }).title)).filter((t) => t !== 'Farquhar\'s children');
const withIds = <T extends { serves: string[] }>(list: T[], text: string) => list.map((x) => ({ ...x, serves: x.serves.map((id) => {
  const title = TITLES[Number(id.slice(1)) - 1];
  const now = [...text.matchAll(/^(E\d+) \[[^\]]*\] ([^:\n]+):/gm)].find((m) => m[2] === title)?.[1];
  if (!now) throw new Error(`No entry "${title}"`);
  return now;
}) }));
/** Titles of bible entries become the ids they have in this project. */
const entryIds = (text: string, titles: string[]) => titles.map((t) => { const id = [...text.matchAll(/^(E\d+) \[[^\]]*\] ([^:\n]+):/gm)].find((m) => m[2] === t)?.[1]; if (!id) throw new Error(`No entry "${t}"`); return id; });
const carried = <T extends { carries: string[] }>(text: string) => ({ carries, ...x }: T) => ({ ...x, entries: entryIds(text, carries) });
/** Scenes with the same heading are told apart by their order in the film. */
let planned: { heading: string }[] = [];
const nth = <T,>(by: Record<string, T[]>, id: string) => { const i = Number(id.slice(2)) - 1; const { heading } = planned[i]; return by[heading][planned.slice(0, i).filter((x) => x.heading === heading).length]; };
const service = await fakeService((s) => {
  const k = kindOf(s);
  const last = s.text.slice(-6000);
  switch (k) {
    case 'read': return reading;
    case 'crosscheck': return crosscheck;
    case 'bible': return { entries: Object.entries(bible).filter(([key]) => new RegExp(`^- ${key} \\(`, 'm').test(s.text.split('Sections to write now')[1])).flatMap(([, v]) => v).map((e) => enrich(e as Record<string, unknown>, more)) };
    case 'brief': return brief;
    case 'structure': return structure;
    case 'sequence': { const q = sequences[s.text.match(/Plan sequence Q\d+, "([^"]+)"/)![1]]; const at = Object.values(sequences).findIndex((x) => x === q);
      planned = Object.values(sequences).flatMap((x) => x.scenes as { heading: string }[]);
      const first = Object.values(sequences).slice(0, at).reduce((n, x) => n + x.scenes.length, 0);
      return { beats: withIds(q.scenes as { serves: string[]; inner_to_outer: string; design: string }[], s.text).map(({ inner_to_outer: _, design: __, ...x }, i) => ({ ...x, beat: nth(beats, `SC${first + i + 1}`) })) };
    }
    case 'mandate': return { ...mandate, points: mandate.points.map(carried<Point>(s.text)) };
    case 'outline': return { points: outline.points.map(carried<Point>(s.text)), decisions: outline.decisions.map(carried(s.text)) };
    case 'treatment': return { treatment: askedFor(s).map((scene) => { const x = planned[Number(scene.slice(2)) - 1] as unknown as { inner_to_outer: string; design?: string }; return { scene, inner_to_outer: x.inner_to_outer, looks: x.design ?? '', ...nth(visuals, scene) }; }) };
    case 'lookbook': return { lookbook };
    case 'movement': return { movement: askedFor(s).map((id) => movement.find((m) => m.scene === id)), screenplay_needs: [] };
    case 'resolve': return readings(s);
    case 'answer': return six.answer(s);
    case 'techniques': return six.techniques(s);
    case 'cast': return six.cast(s);
    case 'looks': return six.looks(s);
    case 'guide': return six.guide(s);
    case 'council': return six.council(s);
    case 'mend': return six.mend(s);
    case 'draft': return scenes[s.text.match(/Write (SC\d+) now/)![1]];
    case 'review': {
      const r = REVIEWS.find((x) => x.key !== 'formatting' && last.includes(LENS[x.key]))!;
      return s.text.includes('I must get home to my wife') ? firstReviews[r.key] ?? reviews[r.key] : reviews[r.key];
    }
    case 'study': return six.study(s);
    case 'challenge': return six.challenge(s);
    case 'ruling': return six.ruling(s);
    case 'agentReview': return six.review(s);
    case 'fix': return six.fix(s);
    default: throw new Error(`Nothing prepared for "${k}"`);
  }
});
/** Words that pick out each review in the request. */
const LENS: Record<string, string> = {
  fidelity: 'Compare the screenplay with the book', character: 'Follow each character', logic: 'Trace cause and effect', continuity: 'Check time of day', payoffs: 'List what is planted', emotion: 'Follow the feeling',
  pacing: 'Judge length', filmability: 'Find anything that cannot be seen', dialogue: 'Find exposition', appearance: 'Follow each person through the script',
};

const { app } = await makeApp(service.url);
app.settings.provider.priceInput = app.settings.provider.priceOutput = 0;
const id = await app.createProject('Owl Creek Bridge');
await run(app, id, 'ingest', { file: path.join(root, 'example/source/An Occurrence at Owl Creek Bridge.txt') });
await run(app, id, 'read');

// The one reading the user settles. The agents settle the rest themselves.
await app.decideInterpretation(id, 'I010', { reading: 'The scout may be baiting a trap, or only keeping up his disguise. Nobody can tell which, and the film should not either.', basis: 'uncertain', note: 'Leave it open. He must be playable both ways.' });
const go = async () => { const s = await run(app, id, 'prepare'); console.log(s.job!.outcome); return s; };

// The user asks to look at the story bible before the film is planned.
await app.setStopAfter(id, 'bible');
let s = await go();
const entry = (title: string) => structuredClone(s.bible!.entries.find((e) => e.title === title)!);
for (const t of ['The plank', 'The watch', 'The escape is not happening']) await app.saveEntry(id, { ...entry(t), mustPreserve: true });
s = app.snapshot(id);
await app.saveEntry(id, { ...entry('Peyton Farquhar'), filmChange: { text: 'In the film we see him ignore Isom, a man he holds in slavery, who tries to tell him what the rider is. Isom is not in the book.', approved: true, at: new Date().toISOString() } });
await app.setStopAfter(id, null);
s = await go();
if (s.job!.outcome!.state !== 'finished') { console.log(JSON.stringify(s.councils, null, 1)); throw new Error('The example did not reach the end'); }
console.log(`${s.stats!.pages} pages, ${s.stats!.minutesLow} to ${s.stats!.minutesHigh} minutes`, s.stats!.scenePages.map((x) => `${x.sceneId} ${x.eighths}/8`).join(', '));
if (!s.consensus.approved || s.agents.revisions.length !== 2) throw new Error('The council was expected to approve the second revision');
// The reviews were made on the first revision. They are run again on the approved one.
s = await run(app, id, 'review', { kinds: REVIEWS.map((r) => r.key) });
console.log(s.status.headline, s.status.outstanding);
for (const f of s.review.findings) console.log(f.id, f.review, f.severity, f.status, f.title, f.evidence.every((e) => e.verified) ? '' : 'QUOTE NOT FOUND');

await run(app, id, 'export', { script: ['pdf', 'docx', 'fountain', 'fdx'], guide: ['pdf', 'docx'], reports: ['mandate', 'outline', 'beats', 'treatment', 'lookbook', 'movement', 'sheets', 'handoffs', 'bible', 'plan', 'decisions', 'design', 'wardrobe', 'costume', 'continuity', 'issues', 'agents', 'breakdown', 'companion'], sourceMap: true, sceneNumbers: false, writer: '', contact: '' });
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
for (const [k, c] of Object.entries(s.councils)) console.log(k, c.state, c.revision, c.why.join(' '));
for (const i of s.agents.issues) console.log(i.id, i.artifact ?? 'screenplay', i.agent, i.severity, i.status, i.title);
console.log('Wrote assets/example.zip');
