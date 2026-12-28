import type { AgentKey, AgentProposal, Alternative, Basis, SourceRef } from '../../shared/types';
import { AGENTS, agentName, agentShort } from '../../shared/agents';
import { ask, inputBudget, type Ctx } from '../ai/ask';
import { block, bookText, EDITOR, learn } from '../ai/prompts';
import { BASES, bool, list, num, obj, oneOf, refs, str } from '../ai/schema';
import { finish } from '../checkpoints';
import { recordsText } from '../pipeline/bible';
import { around } from '../pipeline/crosscheck';
import { honest, unreadParagraphs } from '../pipeline/read';
import { scopeNote, type Project } from '../project';
import { now, tokens, uniq, UserError } from '../util';
import { PANEL, roleText } from './roles';
import { decisionsText } from './state';
import { methods } from '../skills/library';
import { researchText } from '../skills/research';

type R = { pid: string; quote: string }[];

const studySchema = obj({
  summary: str('Two or three sentences: what your specialty sees in this material'),
  findings: list(obj({ point: str(), basis: oneOf(BASES), refs, matters: str('Why it matters for the film') })),
  proposals: list(obj({
    topic: str('The choice in a few words'), choice: str('What the film should do'), reason: str(), refs, gained: str(), lost: str('What it costs. Say "Nothing significant" only if true'),
    preserved_by: str('How the emotional or narrative function survives'), book_scenes: list(str(), 'Ids such as B004'),
    significant: bool('True if a reader of the book would notice the change'), alternatives: list(obj({ title: str(), approach: str(), gain: str(), loss: str() })),
  })),
  questions: list(obj({ question: str(), why: str(), refs, needs_later_source: bool('True if only text the user has not supplied could answer it') })),
});
interface StudyAnswer {
  summary: string; findings: { point: string; basis: Basis; refs: R; matters: string }[];
  proposals: { topic: string; choice: string; reason: string; refs: R; gained: string; lost: string; preserved_by: string; book_scenes: string[]; significant: boolean; alternatives: Alternative[] }[];
  questions: { question: string; why: string; refs: R; needs_later_source: boolean }[];
}

const replySchema = obj({
  replies: list(obj({
    proposal: str(), stance: oneOf(['agree', 'concern', 'object'], 'object: the film would be worse, or the book does not say this. concern: worth recording, but it can go ahead'),
    kind: oneOf(['fact', 'creative'], 'fact: it rests on a reading the passages can settle. creative: it is a matter of judgment'), reason: str(), refs, alternative: str('What to do instead. Empty if you agree'),
  })),
});
interface ReplyAnswer { replies: { proposal: string; stance: 'agree' | 'concern' | 'object'; kind: 'fact' | 'creative'; reason: string; refs: R; alternative: string }[] }

const badRefs = (p: Project, name: string, r: R) => r.filter((x) => !p.checkRef(x).verified).map((x) => `${name}: the words "${x.quote.slice(0, 80)}" are not in ${x.pid}.`);
const check = (p: Project, r: R): SourceRef[] => r.map((x) => p.checkRef(x));

/** The records and as much of the original text as fits. The same for all six, so the service can cache it. */
function material(ctx: Ctx): { text: string; saw: 'whole' | 'passages' } {
  const { project, settings } = ctx;
  const rec = [recordsText(project.records), researchText(project)].filter(Boolean).join('\n');
  const room = inputBudget(settings) - tokens(rec) - 12_000;
  if (room < 0) throw new UserError(`The records of this book are too long for ${settings.model} to weigh together.`, 'Choose a model with a larger context window in Settings.');
  const all = project.storyParagraphs().map((x) => x.p);
  if (all.reduce((n, x) => n + tokens(x.text) + 8, 0) < room) return { text: `${block('records', rec)}\n\nThe original text:\n${bookText(all)}`, saw: 'whole' };
  let left = room;
  const key = uniq([...project.records.threads, ...project.records.interpretations].flatMap((x) => x.refs.map((r) => r.pid)));
  const some = around(project, key, 1).filter((x) => (left -= tokens(x.text) + 8) > 0);
  return { text: `${block('records', rec)}\n\nSelected original passages. The whole text does not fit in one request:\n${bookText(some)}`, saw: 'passages' };
}

const STUDY = () => `${EDITOR}\n\n${PANEL}\n\nThe book has been read in full and nothing has been planned yet. Study it from your own specialty. Report what you find, propose the adaptation choices your specialty calls for, and say what stays open. Give at least one proposal, and real alternatives for every significant one. A proposal is an idea for the film and never a fact about the book.`;
learn('study', () => [STUDY(), studySchema]);

const CHALLENGE = () => `${EDITOR}\n\nYou are one of six specialist editors working on the same adaptation. Each of you studied the book alone. You are now shown what the other five propose. Test every proposal against the original passages and against your own specialty. Object where the film would be worse or the reading is wrong. Do not object for form's sake, and do not agree to keep the peace. This is not the vote on the plan. A well-supported objection has to be answered by the agent that made the proposal, and what is left open is weighed when the plan is made.`;
learn('challenge', () => [CHALLENGE(), replySchema]);

/**
 * Step one of the panel. Each agent studies the book alone and its answer is saved before the next is asked,
 * and no request carries another agent's view. Only when all six are in does each see the others' proposals.
 */
export async function studyBook(ctx: Ctx): Promise<void> {
  const { project, progress } = ctx;
  if (unreadParagraphs(project).length || !project.records.crossCheckedAt) throw new UserError('The book has not been fully read and cross-checked yet.', 'Finish reading the book first.');
  const st = project.agents;
  const redo = (id: string) => !!st.redo?.includes(id);
  const did = (id: string) => {
    if (st.redo) st.redo = st.redo.filter((x) => x !== id);
    finish(ctx, id);
  };
  // What the user has already settled is shown to an agent that studies the book again. A first study has none.
  const settled = st.questions.some((q) => q.answer) ? `\n\n${decisionsText(project)}\nThese are settled. Do not propose the opposite unless you can quote a passage that nobody has considered.` : '';
  const total = AGENTS.length * 2;
  const m = material(ctx);
  if (m.saw === 'passages') progress.log('The whole text does not fit in one request, so the agents work from the records and selected passages.', 'warn');
  for (const [i, a] of AGENTS.entries()) {
    const id = `study:${a.key}`;
    if (st.studies.some((s) => s.agent === a.key) && !redo(id)) continue;
    progress.step('Independent first findings', a.name, i, total);
    const v = await ask<StudyAnswer>(ctx, {
      stage: 'study', step: id, agent: a.key, label: `First findings: ${a.short}`, schema: studySchema, maxTokens: 24_000,
      system: STUDY(),
      parts: [
        { text: m.text, cache: true },
        { text: `${roleText(a.key)}${methods(project, a.key)}\n\n${scopeNote(project) ? 'Only part of the book is supplied. Judge this part. For anything that depends on chapters you have not been given, such as the whole structure, the arc or the ending, do not guess: list it under questions with needs_later_source true.' : 'The whole book is supplied, so needs_later_source is false throughout.'}${settled}\n\nGive your findings now.` },
      ],
      check: (x) => [
        ...(x.findings.length ? [] : ['There are no findings.']), ...(x.proposals.length ? [] : ['There are no proposals.']),
        ...x.findings.flatMap((f) => [...(f.refs.length ? [] : [`"${f.point.slice(0, 60)}" has no reference.`]), ...badRefs(project, `"${f.point.slice(0, 60)}"`, f.refs)]),
        ...x.proposals.flatMap((q) => [...badRefs(project, `"${q.topic}"`, q.refs), ...(q.refs.length ? [] : [`"${q.topic}" has no reference.`]), ...(q.significant && !q.alternatives.length ? [`"${q.topic}" is significant and needs an alternative.`] : []), ...q.book_scenes.filter((b) => !project.records.scenes.some((s) => s.id === b)).map((b) => `"${q.topic}": there is no book scene ${b}.`)]),
        ...x.questions.flatMap((q) => badRefs(project, `"${q.question.slice(0, 60)}"`, q.refs)),
      ],
    });
    // Only now do the agent's earlier findings give way, together with its proposals that nobody has decided on.
    const kept = new Set(st.questions.filter((q) => q.answer && q.proposal).map((q) => q.proposal));
    const gone = st.proposals.filter((x) => x.agent === a.key && !kept.has(x.id)).map((x) => x.id);
    st.proposals = st.proposals.filter((x) => !gone.includes(x.id));
    st.questions = st.questions.filter((q) => q.answer || !q.proposal || !gone.includes(q.proposal));
    st.studies = st.studies.filter((x) => x.agent !== a.key);
    st.studies.push({
      agent: a.key, at: now(), summary: v.summary, saw: m.saw,
      findings: v.findings.map((f) => { const r = check(project, f.refs); return { point: f.point, basis: honest(f.basis, r), refs: r, matters: f.matters }; }),
      questions: v.questions.map((q) => ({ question: q.question, why: q.why, refs: check(project, q.refs), later: q.needs_later_source })),
    });
    for (const q of v.proposals) st.proposals.push({
      id: project.nextId('AP'), agent: a.key, topic: q.topic, choice: q.choice, reason: q.reason, refs: check(project, q.refs), gained: q.gained, lost: q.lost, preservedBy: q.preserved_by,
      bookScenes: uniq(q.book_scenes), significant: q.significant, alternatives: q.alternatives, replies: [], status: 'open',
    });
    st.studies.sort((x, y) => AGENTS.findIndex((k) => k.key === x.agent) - AGENTS.findIndex((k) => k.key === y.agent));
    did(id);
    await project.save('agents', 'checkpoints', 'requests');
  }

  // Now, and only now, each agent is shown what the other five propose.
  for (const [i, a] of AGENTS.entries()) {
    const id = `challenge:${a.key}`;
    const decided = new Set(st.questions.filter((q) => q.answer && q.proposal).map((q) => q.proposal));
    // Only proposals this agent has not answered yet, unless the user asked for all of its replies again.
    const others = st.proposals.filter((x) => x.agent !== a.key && !decided.has(x.id) && (redo(id) ? x.status !== 'withdrawn' : x.status === 'open' && !x.replies.some((r) => r.agent === a.key)));
    if (!others.length) {
      if (!st.challenged.includes(a.key)) st.challenged.push(a.key);
      if (redo(id)) did(id);
      continue;
    }
    progress.step('Challenging each other\'s proposals', a.name, AGENTS.length + i, total);
    const v = await ask<ReplyAnswer>(ctx, {
      stage: 'study', step: id, agent: a.key, label: `Challenge: ${a.short}`, schema: replySchema, maxTokens: 16_000,
      system: CHALLENGE(),
      parts: [
        { text: m.text, cache: true },
        { text: `${roleText(a.key)}${methods(project, a.key)}\n\n${block('proposals', others.map((x) => `${x.id} by ${agentName(x.agent)}, on ${x.topic}: ${x.choice} Because: ${x.reason} (${x.refs.map((r) => `${r.pid} "${r.quote}"`).join('; ')}) Gained: ${x.gained} Lost: ${x.lost} Preserved by: ${x.preservedBy}`).join('\n'))}\n\nReply to every proposal once.` },
      ],
      check: (x) => [
        ...others.filter((o) => !x.replies.some((r) => r.proposal === o.id)).map((o) => `There is no reply to ${o.id}.`),
        ...x.replies.filter((r) => !others.some((o) => o.id === r.proposal)).map((r) => `${r.proposal} is not one of the proposals.`),
        ...x.replies.filter((r) => r.stance === 'object').flatMap((r) => [...(r.alternative.trim() ? [] : [`${r.proposal}: say what to do instead.`]), ...(r.kind === 'fact' && !r.refs.length ? [`${r.proposal}: an objection about a fact needs the passage that shows it.`] : [])]),
        ...x.replies.flatMap((r) => badRefs(project, r.proposal, r.refs)),
      ],
    });
    for (const r of v.replies) {
      const x = st.proposals.find((y) => y.id === r.proposal)!;
      const before = x.replies.find((y) => y.agent === a.key);
      x.replies = [...x.replies.filter((y) => y !== before), { agent: a.key, stance: r.stance, kind: r.kind, reason: r.reason, refs: check(project, r.refs), alternative: r.alternative }];
      // A changed mind reopens the matter. An answer that stays the same does not.
      if (x.status !== 'open' && before?.stance !== r.stance) {
        x.status = 'open';
        delete x.outcome;
        st.questions = st.questions.filter((q) => q.answer || q.proposal !== x.id);
      }
    }
    if (!st.challenged.includes(a.key)) st.challenged.push(a.key);
    did(id);
    await project.save('agents', 'checkpoints', 'requests');
  }
  for (const x of st.proposals.filter((y) => y.status === 'open')) {
    await settleProposal(ctx, x);
    await project.save('agents');
  }
  await answerObjections(ctx);
  st.studiedAt = now();
  delete st.redo;
  await project.save('agents');
  progress.step('Independent first findings', 'Finished', total, total);
}

async function settleProposal(ctx: Ctx, x: AgentProposal) {
  const { progress } = ctx;
  const against = x.replies.filter((r) => r.stance === 'object');
  if (!against.length) { x.status = 'agreed'; return; }
  const facts = against.filter((r) => r.kind === 'fact');
  let creative = against.filter((r) => r.kind === 'creative');
  if (facts.length) {
    progress.step('Checking a dispute against the book', `${x.id}: ${x.topic}`, AGENTS.length * 2 - 1, AGENTS.length * 2);
    const c = await sourceCheck(ctx, { owner: x.agent, claim: `${x.choice} Because: ${x.reason}`, objection: facts.map((f) => `${agentName(f.agent)}: ${f.reason}`).join('\n'), refs: [...x.refs, ...facts.flatMap((f) => f.refs)] });
    x.outcome = c.reason;
    if (c.ruling === 'withdrawn') { x.status = 'withdrawn'; return; }
    if (c.ruling === 'unsettled') creative = [...creative, ...facts];
    else if (!creative.length) { x.status = 'upheld'; return; }
  }
  // Nothing is voted on here, because there is no revision to vote on yet. The proposer answers it once, and the plan has to weigh both.
  x.status = 'contested';
}

const ANSWER = () => `${EDITOR}\n\nYou proposed something for the film, and colleagues hold a different view. Weigh each objection on its merits. Keep the proposal if it is still right, and say why the objection does not outweigh it. Revise it if part of the objection is right. Withdraw it if the film is better without it. The adaptation plan will be made with your answer and the objections side by side, and all six of you vote on that plan.`;
const answerSchema = obj({ answers: list(obj({ proposal: str(), outcome: oneOf(['keep', 'revise', 'withdraw']), choice: str('What the film should do now. For keep, the same as before'), reason: str('Your answer to the objections'), gained: str(), lost: str(), preserved_by: str() })) });
interface ObjectionAnswer { answers: { proposal: string; outcome: 'keep' | 'revise' | 'withdraw'; choice: string; reason: string; gained: string; lost: string; preserved_by: string }[] }
learn('answer', () => [ANSWER(), answerSchema]);

/** One request for each agent that has something to answer. */
async function answerObjections(ctx: Ctx) {
  const { project, progress } = ctx;
  const all = project.agents.proposals;
  for (const a of AGENTS) {
    const mine = all.filter((x) => x.agent === a.key && x.status === 'contested' && !x.outcome?.startsWith('Its maker'));
    if (!mine.length) continue;
    const step = `answer:${a.key}`;
    progress.step('Answering objections', a.name, AGENTS.length * 2 - 1, AGENTS.length * 2);
    const v = await ask<ObjectionAnswer>(ctx, {
      stage: 'study', step, agent: a.key, label: `Answers to objections: ${a.short}`, schema: answerSchema, maxTokens: 12_000, system: ANSWER(),
      parts: [{ text: `${roleText(a.key)}${methods(project, a.key)}\n\n${block('proposals', mine.map((x) => `${x.id} on ${x.topic}: ${x.choice} Because: ${x.reason} (${x.refs.map((r) => `${r.pid} "${r.quote}"`).join('; ')}) Gained: ${x.gained} Lost: ${x.lost} Preserved by: ${x.preservedBy}${x.outcome ? ` Source check: ${x.outcome}` : ''}${x.replies.filter((r) => r.stance !== 'agree').map((r) => ` ${agentName(r.agent)} ${r.stance === 'object' ? 'objects' : 'has a concern'}: ${r.reason}${r.alternative ? ` Instead: ${r.alternative}` : ''}${r.refs.length ? ` (${r.refs.map((q) => `${q.pid} "${q.quote}"`).join('; ')})` : ''}`).join('')}`).join('\n'))}\n\nAnswer for every proposal once.` }],
      check: (x) => [
        ...mine.filter((m) => x.answers.filter((y) => y.proposal === m.id).length !== 1).map((m) => `Give exactly one answer for ${m.id}.`),
        ...x.answers.filter((y) => !mine.some((m) => m.id === y.proposal)).map((y) => `${y.proposal} is not one of your proposals.`), ...x.answers.filter((y) => !y.reason.trim()).map((y) => `${y.proposal}: give your reason.`),
      ],
    });
    for (const y of v.answers) {
      const x = all.find((z) => z.id === y.proposal)!;
      if (y.outcome === 'withdraw') { x.status = 'withdrawn'; x.outcome = `Its maker withdrew it. ${y.reason}`; continue; }
      if (y.outcome === 'revise') Object.assign(x, { choice: y.choice, gained: y.gained, lost: y.lost, preservedBy: y.preserved_by });
      x.outcome = `Its maker ${y.outcome === 'keep' ? 'keeps' : 'revised'} it: ${y.reason}`;
    }
    finish(ctx, step);
    await project.save('agents', 'checkpoints', 'requests');
  }
}

// ---------- Going back to the source ----------

const rulingSchema = obj({
  ruling: oneOf(['stands', 'withdrawn', 'unsettled'], 'stands: the passages support your point. withdrawn: they do not. unsettled: the text supports both readings'),
  reason: str('What the passages show, in two or three sentences'), refs, confidence: num('0 to 1'),
});
export interface Ruling { ruling: 'stands' | 'withdrawn' | 'unsettled'; reason: string; refs: SourceRef[] }

/** Puts a factual dispute back to the agent that made the claim, with the original passages in front of it. */
export async function sourceCheck(ctx: Ctx, d: { owner: AgentKey; claim: string; objection: string; refs: R }): Promise<Ruling> {
  const { project } = ctx;
  const cited = uniq(d.refs.map((r) => r.pid));
  const passages = uniq([...around(project, cited, 3), ...project.search(`${d.claim} ${d.objection}`, 8)]).sort((a, b) => project.position(a.id) - project.position(b.id));
  const a = await ask<{ ruling: Ruling['ruling']; reason: string; refs: R; confidence: number }>(ctx, {
    stage: 'agents', step: 'source-check', agent: d.owner, label: `Source check: ${agentShort(d.owner)}`, schema: rulingSchema, maxTokens: 8000,
    system: `${EDITOR}\n\nYou made a claim about this book and a colleague disputes it. Read the original passages again and decide only on what they say. Withdraw the claim if they do not support it. Keep it if they do, however many people disagree. If the text honestly supports both, say it is unsettled.`,
    parts: [{ text: `${roleText(d.owner)}\n\nThe original passages:\n${bookText(passages)}\n\n${block('your_claim', d.claim)}\n${block('the_objection', d.objection)}` }],
    check: (v) => [...badRefs(project, 'The ruling', v.refs), ...(v.ruling !== 'unsettled' && !v.refs.length ? ['Quote the passage that decides it.'] : [])],
  });
  return { ruling: a.ruling, reason: a.reason, refs: check(project, a.refs) };
}
