import type { AgentKey, Checkpoint, InputKey, JobKind, ProviderSettings, Recovery, Step } from '../shared/types';
import { AGENTS } from '../shared/agents';
import { REVIEWS } from '../shared/labels';
import { changesSince, consensus, lastReview, presentRevision, reviewOf } from './agents/state';
import type { Ctx } from './ai/ask';
import { promptHash } from './ai/prompts';
import { bibleText, recordsText } from './pipeline/bible';
import { needsDraft } from './pipeline/draft';
import { briefText } from './pipeline/plan';
import { hashText } from './pipeline/read';
import { reviewIsCurrent } from './pipeline/review';
import type { Project } from './project';
import { uncertain } from './requests';
import { currentVersion } from './screenplay/script';
import { now, sha, stable } from './util';

/** What each kind of step is made from. Scenes and reviews are traced more finely, through plan items and revisions. */
const MADE_FROM: Record<string, InputKey[]> = {
  study: ['source', 'readings'], challenge: ['source', 'readings'], bible: ['source', 'readings', 'findings'], brief: ['bible'], plan: ['brief', 'decisions'],
};
const CALLED: Record<InputKey, string> = {
  source: 'the book text', readings: 'the readings of the book', findings: 'the agents\' first findings', bible: 'the story bible', brief: 'the brief', decisions: 'one of your decisions',
};
const kindOf = (step: string) => step.split(':')[0];

function fingerprints(p: Project) {
  const known: Partial<Record<InputKey, string>> = {};
  const work: Record<InputKey, () => string> = {
    source: () => p.storyParagraphs().map((x) => `${x.p.id}:${x.p.text}`).join('\n'),
    readings: () => recordsText(p.records),
    findings: () => stable(p.agents.studies.map((s) => [s.agent, s.summary, s.findings.map((f) => f.point)])),
    bible: () => (p.bible ? bibleText(p.bible) : ''),
    brief: () => (p.brief ? briefText(p.brief) : ''),
    decisions: () => stable(p.agents.questions.filter((q) => q.stage === 'study' && q.answer).map((q) => [q.id, q.answer!.text, q.answer!.note])),
  };
  return (k: InputKey) => (known[k] ??= sha(work[k](), 24));
}

/** Records that a step is finished and what it was made from. Save 'checkpoints' together with the result. */
export function finish(ctx: Ctx, step: string) {
  const p = ctx.project;
  const print = fingerprints(p);
  p.checkpoints[step] = {
    at: now(), model: ctx.settings.model, effort: ctx.settings.effort, prompt: promptHash(kindOf(step)),
    inputs: Object.fromEntries((MADE_FROM[kindOf(step)] ?? []).map((k) => [k, print(k)])),
  };
  delete p.requests.saved[step];
  p.requests.open = p.requests.open.filter((r) => r.step !== step || (r.status === 'interrupted' && !r.cleared));
}

/** The user has looked at what changed and keeps the result. */
export function keep(p: Project, step: string) {
  const c = p.checkpoints[step];
  if (!c) return;
  const print = fingerprints(p);
  c.inputs = Object.fromEntries((MADE_FROM[kindOf(step)] ?? []).map((k) => [k, print(k)]));
  c.kept = now();
}

/** Every step of the work, in order, with where it really stands. Worked out from the saved records each time. */
export function recovery(p: Project, settings?: ProviderSettings): Recovery {
  const steps: Step[] = [];
  const print = fingerprints(p);
  const job = p.job;
  const live = !!job && ['running', 'pausing'].includes(job.status);
  const stale = (c?: Checkpoint) => (c ? (Object.entries(c.inputs) as [InputKey, string][]).filter(([k, v]) => print(k) !== v).map(([k]) => CALLED[k]) : []);
  const older = (id: string) => {
    const c = p.checkpoints[id];
    if (!c) return undefined;
    const why = [
      ...(settings && (c.model !== settings.model || c.effort !== settings.effort) ? [`Made with ${c.model} at ${c.effort} effort. Settings now say ${settings.model} at ${settings.effort}.`] : []),
      ...(c.prompt !== promptHash(kindOf(id)) ? ['The app has since been given new instructions for this step.'] : []),
    ];
    return why.length ? `${why.join(' ')} The result is still valid and still used.` : undefined;
  };
  /** `done` says whether a result exists, `out` why it no longer fits. */
  const add = (id: string, stage: Step['stage'], label: string, x: { done: boolean; at?: string; out?: string | null; detail?: string; agent?: AgentKey; rerun?: [JobKind, Record<string, unknown>]; keep?: boolean }) => {
    const req = p.requests.open.find((r) => r.step === id && (r.status !== 'sent' || !live));
    const parts = p.requests.saved[id]?.length ?? 0;
    const failed = job?.status === 'failed' && job.step === id;
    const state: Step['state'] = live && job!.step === id ? 'running'
      : req?.status === 'interrupted' ? 'interrupted'
      : failed ? 'failed'
      : x.out ? 'outdated' : x.done ? 'done' : 'todo';
    const detail = state === 'interrupted' ? `${req!.why ?? ''} ${x.done ? 'The earlier result is still in place.' : 'It has to be asked again.'}`.trim()
      : state === 'failed' ? `${job!.error?.message ?? ''}`
      : x.out ?? x.detail;
    const more = !x.done && parts ? `${parts} ${parts === 1 ? 'part of it is' : 'parts of it are'} finished and saved.` : '';
    const old = x.done && !x.out ? older(id) : undefined;
    steps.push({
      id, stage, label, state, ...(x.agent ? { agent: x.agent } : {}), ...(x.done && x.at ? { at: x.at } : {}),
      ...(detail || more ? { detail: [detail, more].filter(Boolean).join(' ') } : {}), ...(old ? { older: old } : {}),
      ...(x.done && x.rerun ? { rerun: { kind: x.rerun[0], args: { ...x.rerun[1], fresh: true } } } : {}), ...(state === 'outdated' && x.keep && p.checkpoints[id] ? { keep: true } : {}),
    });
  };
  const changed = (id: string) => { const s = stale(p.checkpoints[id]); return s.length ? `Since it was made, ${s.join(' and ')} changed.` : undefined; };

  const rec = p.records;
  if (!p.book) return { steps, uncertain: uncertain(p), open: p.requests.open };
  if (!rec.units.length) add('read', 'reading', 'Reading the book', { done: false });
  for (const u of rec.units) {
    const ps = u.pids.map((id) => p.paragraph(id)).filter((x) => x && !x.p.excluded && !x.ch.excluded).map((x) => x!.p);
    if (!ps.length) continue;
    add(`read:${u.id}`, 'reading', `Reading: ${u.label}`, { done: !!u.readAt, at: u.readAt, out: u.readAt && hashText(ps) !== u.textHash ? 'The text of this passage changed after it was read.' : undefined, rerun: ['read', { unit: u.id }] });
  }
  add('crosscheck', 'reading', 'Checking the readings against the whole book', { done: !!rec.crossCheckedAt, at: rec.crossCheckedAt, detail: rec.units.length && !rec.crossCheckedAt ? `${rec.interpretations.filter((i) => i.checked || i.userDecision).length} of ${rec.interpretations.length} readings are checked.` : undefined, rerun: ['crosscheck', {}] });

  const a = p.agents;
  const redo = (id: string) => (a.redo?.includes(id) ? 'You asked for this step again.' : undefined);
  for (const x of AGENTS) {
    const id = `study:${x.key}`;
    const s = a.studies.find((y) => y.agent === x.key);
    add(id, 'study', 'First findings', { agent: x.key, done: !!s, at: s?.at, out: redo(id) ?? changed(id), rerun: ['study', { steps: [id] }], keep: !redo(id) });
  }
  for (const x of AGENTS) {
    const id = `challenge:${x.key}`;
    const left = a.proposals.filter((y) => y.agent !== x.key && y.status === 'open' && !y.replies.some((r) => r.agent === x.key)).length;
    const done = a.challenged.includes(x.key);
    add(id, 'study', 'Replies to the others\' proposals', { agent: x.key, done, at: p.checkpoints[id]?.at, out: redo(id) ?? (done && left ? `${left} new ${left === 1 ? 'proposal has' : 'proposals have'} no reply from it yet.` : changed(id)), rerun: ['study', { steps: [id] }], keep: !redo(id) && !left });
  }
  add('bible', 'bible', 'Story bible', { done: !!p.bible, at: p.bible?.builtAt, out: p.bible && changed('bible'), rerun: ['bible', {}], keep: true });
  add('brief', 'plan', 'Recommended brief', { done: !!p.brief, at: p.checkpoints.brief?.at, out: p.brief && !p.brief.confirmedAt ? changed('brief') : undefined, rerun: ['brief', {}], keep: true });
  const hurt = p.flags.filter((f) => !f.cleared && [...(p.plan?.scenes ?? []), ...(p.plan?.omissions ?? [])].some((s) => s.id === f.target));
  add('plan', 'plan', 'Adaptation plan', { done: !!p.plan, at: p.plan?.builtAt, out: p.plan && changed('plan'), detail: hurt.length && !p.drafts.length ? `Check ${[...new Set(hurt.map((f) => f.target))].join(', ')}: ${hurt[0].reason}` : undefined, rerun: ['plan', {}], keep: true });

  const scenes = p.approvedPlan?.scenes ?? [];
  if (!scenes.length) add('draft', 'draft', 'Writing the scenes', { done: false });
  for (const s of scenes) {
    const d = p.drafts.find((x) => x.sceneId === s.id);
    const flag = p.flags.find((f) => f.target === s.id && !f.cleared);
    add(`draft:${s.id}`, 'draft', `${s.id} ${s.heading}`, {
      done: !!d, at: d && currentVersion(d).at, ...(d && currentVersion(d).agent ? { agent: currentVersion(d).agent } : {}),
      out: d ? (needsDraft(p, s) ? 'The approved plan for this scene changed after it was written.' : flag?.reason) : undefined, detail: d ? `Version ${d.current}` : undefined, rerun: ['draft', { only: [s.id] }],
    });
    if (d && d.notesFromVersion !== d.current) add(`continuity:${s.id}`, 'draft', `${s.id} continuity notes`, { done: true, out: `The notes describe version ${d.notesFromVersion}. The scene is at version ${d.current}.`, rerun: ['continuity', { scenes: [s.id] }] });
  }

  const c = consensus(p);
  for (const r of REVIEWS) {
    const run = p.review.runs.find((x) => x.review === r.key);
    const cur = !!run && p.drafts.length > 0 && reviewIsCurrent(p, r.key);
    add(`check:${r.key}`, 'review', r.label, { done: !!run, at: run?.at, out: run && !cur && !c.approved ? 'The screenplay changed after this review. The next review by the five agents covers it, or do this one again.' : undefined, detail: run && !cur ? `Changes since then were reviewed by the five agents in ${c.revision}.` : undefined, rerun: ['review', { kinds: [r.key] }] });
  }
  const rev = p.drafts.length ? presentRevision(p) : null;
  for (const x of AGENTS) {
    const cur = rev ? reviewOf(p, x.key, rev.id) : undefined;
    const last = lastReview(p, x.key);
    let out: string | undefined;
    if (!cur && last) {
      const d = changesSince(p, last.revision);
      out = last.superseded && last.revision === rev?.id ? last.superseded : `It read ${last.revision}. ${d ? `Since then ${d.why.join(' ')}${d.kept.length ? ` Its judgment of ${d.kept.join(', ')} is kept.` : ''}` : 'What changed since cannot be traced, so it reads everything again.'}`;
    }
    add(`review:${x.key}`, 'agents', rev ? `Review of ${rev.id}` : 'Review of the screenplay', { agent: x.key, done: !!cur || !!last, at: (cur ?? last)?.at, out, detail: cur ? { approved: 'Approved', revision: 'Revision required', 'needs-input': 'Needs source or your input' }[cur.decision] : undefined, ...(cur ? { rerun: ['agentReview', { agent: x.key }] as [JobKind, Record<string, unknown>] } : {}) });
  }
  const todo = a.issues.filter((i) => ['open', 'decided'].includes(i.status) && (i.severity === 'critical' || i.severity === 'major')).length;
  if (todo || p.requests.open.some((r) => r.step === 'fix') || (live && job!.step === 'fix')) add('fix', 'agents', 'Corrections', { done: false, detail: todo ? `${todo} critical or major ${todo === 1 ? 'issue' : 'issues'} to correct.` : undefined });

  // The first thing that is not finished is what comes next.
  if (!live) {
    const n = steps.find((s) => s.state !== 'done' && !(s.state === 'outdated' && s.keep));
    if (n?.state === 'todo') n.state = 'next';
  }
  return { steps, uncertain: uncertain(p), open: p.requests.open };
}
