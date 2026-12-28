import type { AgentKey, ArtifactKey, Checkpoint, InputKey, JobKind, ProviderSettings, Recovery, Step } from '../shared/types';
import { AGENTS, DECISION_LABEL } from '../shared/agents';
import { ARTIFACT_LABEL, REVIEWS, TECHNIQUES } from '../shared/labels';
import { ADAPTERS } from './agents/artifacts';
import { artifactReview, presentOf } from './agents/council';
import { usedSkills } from './skills/library';
import { changesSince, consensus, lastReview, presentRevision, reviewOf } from './agents/state';
import type { Ctx } from './ai/ask';
import { promptHash } from './ai/prompts';
import { bibleScope, bibleText, GROUPS, recordsText, staleBible } from './pipeline/bible';
import { active, missingCast, missingLooks, staleLooks, staleProfiles } from './pipeline/design';
import { guideId, staleGuide } from './pipeline/guide';
import { madeBefore, passed, staleIn, staleVisuals, untimed } from './pipeline/handoffs';
import { staleMovement, wantsPackage } from './pipeline/package';
import { ownerOf, unresolved } from './pipeline/interpret';
import { staleTechniques } from './pipeline/techniques';
import { needsDraft } from './pipeline/draft';
import { briefText, stalePlan } from './pipeline/plan';
import { hashText } from './pipeline/read';
import { reviewIsCurrent } from './pipeline/review';
import type { Project } from './project';
import { uncertain } from './requests';
import { currentVersion } from './screenplay/script';
import { now, sha, stable } from './util';

/** What each kind of step is made from. Scenes and reviews are traced more finely, through plan items and revisions. */
const MADE_FROM: Record<string, InputKey[]> = {
  study: ['source', 'readings'], challenge: ['source', 'readings'], brief: ['bible'],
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
  const skills = usedSkills(p);
  const print = fingerprints(p);
  p.checkpoints[step] = {
    at: now(), model: ctx.settings.model, effort: ctx.settings.effort, prompt: promptHash(kindOf(step)),
    inputs: Object.fromEntries((MADE_FROM[kindOf(step)] ?? []).map((k) => [k, print(k)])),
    ...(skills.length ? { skills } : {}),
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

  const rec = p.records;
  if (!p.book) return { steps, uncertain: uncertain(p), open: p.requests.open };
  if (!rec.units.length) add('read', 'reading', 'Reading the book', { done: false });
  for (const u of rec.units) {
    const ps = u.pids.map((id) => p.paragraph(id)).filter((x) => x && !x.p.excluded && !x.ch.excluded).map((x) => x!.p);
    if (!ps.length) continue;
    add(`read:${u.id}`, 'reading', `Reading: ${u.label}`, { done: !!u.readAt, at: u.readAt, out: u.readAt && hashText(ps) !== u.textHash ? 'The text of this passage changed after it was read.' : undefined, rerun: ['read', { unit: u.id }] });
  }
  add('crosscheck', 'reading', 'Checking the readings against the whole book', { done: !!rec.crossCheckedAt, at: rec.crossCheckedAt, detail: rec.units.length && !rec.crossCheckedAt ? `${rec.interpretations.filter((i) => i.checked || i.userDecision).length} of ${rec.interpretations.length} readings are checked.` : undefined, rerun: ['crosscheck', {}] });

  const changed = (id: string) => { const s = stale(p.checkpoints[id]); return s.length ? `Since it was made, ${s.join(' and ')} changed.` : undefined; };
  /** Six separate reviews of whatever is to be approved, and the corrections that follow. */
  const council = (k: ArtifactKey) => {
    // The four documents before the scenes are stages of the planning.
    const stage: Step['stage'] = k === 'mandate' || k === 'outline' || k === 'beats' || k === 'treatment' ? 'plan' : k;
    const A = ADAPTERS[k];
    const here = A.exists(p);
    const rev = here ? presentOf(p, A) : null;
    // What the user accepted as it stands needs no reviews, and any that exist speak for themselves.
    const own = here ? A.accepted?.(p) : undefined;
    if (own) add(`accepted-${k}`, stage, own.purpose === 'final' ? 'Accepted by you as it stands' : 'Accepted by you before the agents had finished. They still review it', { done: true, at: own.at });
    if (own?.purpose === 'final' && !p.agents.artifactReviews.some((r) => r.artifact === k)) return;
    const whole = (k === 'beats' || k === 'treatment') && passed(p, k);
    if (whole && !p.agents.artifactReviews.some((r) => r.artifact === k)) return;
    for (const x of AGENTS) {
      const cur = rev ? artifactReview(p, k, x.key, rev.id) : undefined;
      const last = p.agents.artifactReviews.filter((r) => r.artifact === k && r.agent === x.key).at(-1);
      add(`council-${k}:${x.key}`, stage, `Review of the ${ARTIFACT_LABEL[k].toLowerCase()}${rev ? `, ${rev.id}` : ''}`, {
        agent: x.key, done: !!last, at: (cur ?? last)?.at, out: !cur && last && here && !whole ? last.superseded ?? `It read ${last.revision}. Only what changed since is reviewed again.` : undefined,
        detail: cur ? DECISION_LABEL[cur.decision] : whole && last ? 'Later changes are reviewed with the plan as a whole.' : undefined, ...(cur ? { rerun: ['council', { artifact: k, agent: x.key }] as [JobKind, Record<string, unknown>] } : {}),
      });
    }
    const id = `mend-${k}`;
    const todo = p.agents.issues.filter((i) => i.artifact === k && ['open', 'decided'].includes(i.status) && (i.severity === 'critical' || i.severity === 'major')).length;
    if (todo || p.requests.open.some((r) => r.step === id) || (live && job!.step === id)) add(id, stage, 'Corrections', { done: false, detail: todo ? `${todo} ${todo === 1 ? 'point' : 'points'} to correct.` : undefined });
  };
  const few = (ids: string[]) => `${ids.slice(0, 6).join(', ')}${ids.length > 6 ? ` and ${ids.length - 6} more` : ''}`;

  const open = unresolved(p);
  if (rec.crossCheckedAt && !ADAPTERS.reading.accepted?.(p)) for (const x of AGENTS.filter((y) => p.checkpoints[`resolve:${y.key}`] || open.some((i) => ownerOf(i) === y.key))) {
    const left = open.filter((i) => ownerOf(i) === x.key).map((i) => i.id);
    const c = p.checkpoints[`resolve:${x.key}`];
    add(`resolve:${x.key}`, 'reading', 'Settling what the passages mean', { agent: x.key, done: !!c, at: c?.at, out: c && left.length ? `${few(left)} ${left.length === 1 ? 'has' : 'have'} changed or been added since.` : undefined, detail: left.length ? `${left.length} to settle.` : undefined });
  }
  council('reading');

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
  const scope = p.bible?.scope && p.bible.scope !== bibleScope(p) ? 'The text the work covers has changed since it was built.' : undefined;
  const oldEntries = p.bible ? staleBible(p) : [];
  for (const g of GROUPS) add(`bible:${g.key}`, 'bible', g.label, { agent: g.lead, done: !!p.bible, at: p.checkpoints[`bible:${g.key}`]?.at ?? p.bible?.builtAt, out: scope, rerun: ['bible', { groups: [g.key] }] });
  if (oldEntries.length) add('refresh-bible', 'bible', 'Entries to bring up to date', { done: false, detail: `${few(oldEntries)}. Only these are asked about again.` });
  council('bible');
  add('brief', 'plan', 'Recommended brief', { done: !!p.brief, at: p.checkpoints.brief?.at, out: p.brief && !p.brief.confirmedAt ? changed('brief') : undefined, rerun: ['brief', {}], keep: true });
  const hurt = p.flags.filter((f) => !f.cleared && [...(p.plan?.scenes ?? []), ...(p.plan?.omissions ?? [])].some((s) => s.id === f.target));
  const cast = active(p.design);
  const oldCast = [...missingCast(p).map((c) => c.name), ...staleProfiles(p).map((c) => c.name)];
  add('design', 'design', 'Character designs', { agent: 'design', done: cast.length > 0, at: p.design?.builtAt, out: cast.length && oldCast.length ? `${few(oldCast)} ${oldCast.length === 1 ? 'is' : 'are'} new or rest${oldCast.length === 1 ? 's' : ''} on something that changed.` : undefined, rerun: ['design', { characters: cast.map((c) => c.id) }] });
  const ordered = !madeBefore(p);
  const doc = (k: 'mandate' | 'outline', agent: AgentKey) => {
    const x = p.handoffs[k];
    const old = x ? staleIn(p, k) : [];
    add(k, 'plan', ARTIFACT_LABEL[k], { agent, done: !!x, at: x?.builtAt, out: old.length ? `${few(old)} ${old.length === 1 ? 'rests' : 'rest'} on something that changed. Only ${old.length === 1 ? 'it is' : 'they are'} weighed again.` : undefined, rerun: ['handoff', { artifact: k }] });
    council(k);
  };
  if (ordered) doc('mandate', 'tone');
  const oldTech = staleTechniques(p);
  for (const lead of [...new Set(TECHNIQUES.map((t) => t.lead))]) {
    const mine = TECHNIQUES.filter((t) => t.lead === lead);
    const out = mine.filter((t) => oldTech.includes(t.id)).map((t) => t.id);
    const done = mine.every((t) => (p.plan?.techniques ?? p.handoffs.outline?.techniques)?.some((x) => x.key === t.key));
    add(`techniques:${lead}`, 'plan', `Craft techniques: ${mine.map((t) => t.label.toLowerCase()).join(', ')}`, { agent: lead, done, at: p.checkpoints[`techniques:${lead}`]?.at, out: done && out.length ? `${out.join(', ')} rest${out.length === 1 ? 's' : ''} on something that changed.` : undefined });
  }
  if (ordered) doc('outline', 'story');
  const oldPlan = p.plan ? stalePlan(p).filter((x) => !x.startsWith('CT')) : [];
  add('plan', 'plan', ordered ? ARTIFACT_LABEL.beats : 'Scenes and what is left out', { agent: 'structure', done: !!p.plan, at: p.plan?.builtAt, out: oldPlan.length ? `${few(oldPlan)} ${oldPlan.length === 1 ? 'rests' : 'rest'} on something that changed. Only ${oldPlan.length === 1 ? 'it is' : 'they are'} weighed again.` : undefined, detail: hurt.length && !p.drafts.length ? `Check ${[...new Set(hurt.map((f) => f.target))].join(', ')}: ${hurt[0].reason}` : undefined, rerun: ['plan', {}] });
  if (ordered) {
    const oldBeats = untimed(p).map((x) => x.id);
    if (p.plan && oldBeats.length) add('timeline', 'plan', 'Timeline of the scenes', { agent: 'structure', done: false, detail: `${few(oldBeats)} ${oldBeats.length === 1 ? 'has' : 'have'} no place in the timeline yet.` });
    council('beats');
    const oldLook = staleVisuals(p);
    for (const q of p.plan?.sequences ?? []) {
      const mine = p.plan!.scenes.filter((x) => x.sequence === q.id);
      const old = mine.filter((x) => oldLook.includes(x)).map((x) => x.id);
      if (mine.length) add(`treatment:${(old[0] ?? mine[0].id)}`, 'plan', `Visual treatment of ${q.title}`, { agent: 'cinema', done: mine.some((x) => x.visual), at: p.checkpoints[`treatment:${mine[0].id}`]?.at, out: old.length && mine.some((x) => x.visual) ? `${few(old)} changed since.` : undefined, rerun: ['handoff', { artifact: 'treatment' }] });
    }
    council('treatment');
  }
  council('plan');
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
    add(`check:${r.key}`, 'review', r.label, { done: !!run, at: run?.at, out: run && !cur && !c.approved ? 'The screenplay changed after this review. The next review by the six agents covers it, or do this one again.' : undefined, detail: run && !cur ? `Changes since then were reviewed by the six agents in ${c.revision}.` : undefined, rerun: ['review', { kinds: [r.key] }] });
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
    add(`review:${x.key}`, 'agents', rev ? `Review of ${rev.id}` : 'Review of the screenplay', { agent: x.key, done: !!cur || !!last, at: (cur ?? last)?.at, out, detail: cur ? DECISION_LABEL[cur.decision] : undefined, ...(cur ? { rerun: ['agentReview', { agent: x.key }] as [JobKind, Record<string, unknown>] } : {}) });
  }
  const todo = a.issues.filter((i) => ['open', 'decided'].includes(i.status) && (i.severity === 'critical' || i.severity === 'major')).length;
  if (todo || p.requests.open.some((r) => r.step === 'fix') || (live && job!.step === 'fix')) add('fix', 'agents', 'Corrections', { done: false, detail: todo ? `${todo} critical or major ${todo === 1 ? 'issue' : 'issues'} to correct.` : undefined });

  for (const q of p.plan?.sequences ?? []) {
    const ids = p.plan!.scenes.filter((s) => s.sequence === q.id).map((s) => s.id);
    const old = staleLooks(p).filter((l) => ids.includes(l.scene)).map((l) => l.scene);
    const gone = missingLooks(p).filter((x) => ids.includes(x.s.id)).map((x) => x.s.id);
    const have = (p.design?.looks ?? []).some((l) => ids.includes(l.scene));
    if (!ids.length || (!have && !gone.length)) continue;
    add(`looks:${q.id}`, 'design', `Wardrobe through ${q.title}`, { agent: 'design', done: have, at: p.checkpoints[`looks:${q.id}`]?.at, out: have && (old.length || gone.length) ? `${few([...new Set([...old, ...gone])])} changed since.` : undefined, rerun: ['design', { looks: ids }] });
  }
  if (wantsPackage(p) || (ordered && c.approved)) {
    const oldMove = staleMovement(p).map((x) => x.id);
    add('lookbook', 'design', 'Lookbook', { agent: 'design', done: !!p.design?.lookbook?.length, at: p.checkpoints.lookbook?.at });
    add(`movement:${oldMove[0] ?? 'all'}`, 'design', 'Movement notes', { agent: 'design', done: !!p.design?.movement?.length, at: p.design?.movement?.[0]?.history.at(-1)?.at, out: p.design?.movement?.length && oldMove.length ? `${few(oldMove)} changed since.` : undefined });
  }
  if (cast.length) council('design');

  const oldGuide = staleGuide(p);
  if (!p.guide?.sections.length) add('guide', 'guide', 'Writing the Editor Guide', { done: false });
  else for (const s of p.approvedPlan?.scenes ?? []) {
    const x = p.guide.sections.find((y) => y.scene === s.id);
    add(`guide:${s.id}`, 'guide', `${guideId(s.id)} ${s.heading}`, { agent: 'cinema', done: !!x, at: x?.history.at(-1)?.at, out: x && oldGuide.includes(x.id) ? 'The scene or its wardrobe changed after this was written.' : undefined, rerun: ['guide', { scenes: [s.id] }] });
  }
  if (p.guide?.sections.length) council('guide');

  // The first thing that is not finished is what comes next.
  if (!live) {
    const n = steps.find((s) => s.state !== 'done' && !(s.state === 'outdated' && s.keep));
    if (n?.state === 'todo') n.state = 'next';
  }
  return { steps, uncertain: uncertain(p), open: p.requests.open };
}
