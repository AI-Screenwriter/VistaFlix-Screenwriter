import type { AgentKey, AreaKey, Finding, ReviewKind, RevisionProposal, ScriptElement } from '../../shared/types';
import { REVIEWS } from '../../shared/labels';
import { applyFix } from '../agents/consensus';
import { roleText } from '../agents/roles';
import { designItems } from './design';
import { ask, inputBudget, type Ctx } from '../ai/ask';
import { block, bookText, EDITOR, learn } from '../ai/prompts';
import { list, obj, oneOf, str } from '../ai/schema';
import { finish } from '../checkpoints';
import type { Project } from '../project';
import { currentScript, currentVersion, sceneText, scriptHash, scriptStats, type ScriptScene } from '../screenplay/script';
import { elementProblems, scriptProblems } from '../screenplay/validate';
import { fold, now, tokens, uniq, UserError } from '../util';
import { addVersion, clearFlags, filmContext, ledger, needsDraft, sourceFor, toContinuity, type ContinuityAnswer } from './draft';
import { continuitySchema, CRAFT, elementSchema } from '../screenplay/schema';

const LENS: Record<Exclude<ReviewKind, 'formatting'>, string> = {
  fidelity: 'Compare the screenplay with the book, the story bible and the approved plan. Look for contradicted facts, missing must-preserve elements, invented behavior nobody approved, lost voice, and interpretations stated more firmly than the book allows. Departures that were approved are not faults.',
  character: 'Follow each character through the script. Does every important action have a motive the audience can find? Do people act against what is established without cause? Could you tell who is speaking with the names covered?',
  logic: 'Trace cause and effect. Where does something happen only because the plot needs it? What question would an attentive viewer ask that the film neither answers nor deliberately leaves open?',
  continuity: 'Check time of day, elapsed time, geography, injuries, costume, props, who is present, and who knows what when. Read across scene boundaries.',
  payoffs: 'List what is planted and what is paid off. Find setups that go nowhere, payoffs nobody prepared, reveals that arrive too early or too late, and clues that are unfair or too loud.',
  emotion: 'Follow the feeling the audience is meant to have from scene to scene. Where does it stall, repeat, jump, or get announced instead of earned? Is the ending prepared?',
  pacing: 'Judge length, rhythm and repetition against the target runtime. Which scenes start early, end late, or repeat a beat? Where is there no room to breathe?',
  filmability: 'Find anything that cannot be seen or heard: thoughts, backstory, abstractions in action lines. Find voice-over that explains what the image already shows, and demands outside the agreed production scope.',
  dialogue: 'Find exposition, on-the-nose lines, interchangeable voices, speeches that are hard to say aloud, anachronisms, and places where silence would be stronger.',
  appearance: 'Follow each person through the script beside the character designs and the wardrobe records. Find clothes, hair, dirt, damage, injuries and carried things that reset or change without a reason, anything on the page that contradicts the records, and a look that gives something away too early. The page carries only what matters dramatically, so a detail that is only in the records is not a fault.',
};
/** The agent whose field a check falls in. It answers for what the check finds. */
export const CHECK_AGENT: Record<ReviewKind, AgentKey> = { fidelity: 'story', character: 'dialogue', logic: 'structure', continuity: 'structure', payoffs: 'structure', emotion: 'tone', pacing: 'structure', filmability: 'cinema', dialogue: 'dialogue', appearance: 'design', formatting: 'structure' };
export const CHECK_AREA: Record<ReviewKind, AreaKey> = { fidelity: 'fidelity', character: 'motivation', logic: 'causality', continuity: 'continuity', payoffs: 'continuity', emotion: 'emotion', pacing: 'pacing', filmability: 'filmability', dialogue: 'dialogue', appearance: 'appearance', formatting: 'completeness' };

const schema = obj({
  summary: str('Two or three candid sentences on how the screenplay does in this respect, weaknesses first'),
  findings: list(obj({
    severity: oneOf(['blocker', 'major', 'minor', 'note'], 'blocker: the film does not work until this is fixed. major: a viewer would notice. minor: a polish. note: worth knowing'),
    title: str(), scenes: list(str(), 'Ids of the scenes with the problem'), problem: str(), impact: str('What it does to the audience, in one sentence'),
    evidence: list(obj({ scene: str(), quote: str('Words copied exactly from that scene') })),
    correction: str('The smallest change that solves it'), affected: list(str(), 'Other scenes that would have to change with it'),
  })),
});
interface Answer { summary: string; findings: { severity: Finding['severity']; title: string; scenes: string[]; problem: string; impact: string; evidence: { scene: string; quote: string }[]; correction: string; affected: string[] }[] }

const scriptText = (s: ScriptScene[]) => s.map((x) => `[${x.sceneId}]\n${sceneText(x.elements)}`).join('\n\n');

export function assertFullDraft(p: Project) {
  const missing = p.approvedPlan?.scenes.filter((s) => !p.drafts.some((d) => d.sceneId === s.id)) ?? [];
  if (!p.approvedPlan || !p.drafts.length) throw new UserError('Write the screenplay first.');
  if (missing.length) throw new UserError(`${missing.length === 1 ? 'One scene has' : `${missing.length} scenes have`} not been written yet.`, 'Finish the draft, then review it as a whole.');
}

const CRITIC = () => `${EDITOR}\n\nYou are the critical reader of this screenplay, not its author and not its advocate. Find what is wrong, where, and what it costs the film. Be specific enough that a writer could act on it. Do not invent problems to fill the list, and do not soften real ones. If this aspect works, say so briefly and report few or no findings.`;
learn('check', () => [CRITIC(), schema]);

export async function reviewScreenplay(ctx: Ctx, kinds: ReviewKind[]): Promise<void> {
  const { project, progress } = ctx;
  assertFullDraft(project);
  const script = currentScript(project);
  const hash = scriptHash(script);
  const text = scriptText(script);
  const ids = new Set(script.map((s) => s.sceneId));
  const stats = scriptStats(script);
  const shared = filmContext(project);

  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i];
    progress.step('Reviewing the screenplay', REVIEWS.find((r) => r.key === kind)!.label, i, kinds.length);
    if (kind === 'formatting') {
      formatReview(project, script, hash);
      await project.save('review');
      continue;
    }
    // The screenplay is reviewed whole. If it cannot fit, it is read in long overlapping parts, and that is reported.
    const room = inputBudget(ctx.settings) - tokens(shared) - 4000;
    const parts = split(script, room);
    if (parts.length > 1) progress.log(`The screenplay is too long for one request, so this review read it in ${parts.length} overlapping parts. Links between distant scenes may be missed.`, 'warn');
    const found: Answer['findings'] = [];
    const notes: string[] = [];
    for (const part of parts) {
      const refs = kind === 'fidelity' && tokens(text) + tokens(shared) < inputBudget(ctx.settings) * 0.5
        ? uniq(project.approvedPlan!.scenes.filter((s) => part.some((x) => x.sceneId === s.id)).flatMap((s) => sourceFor(project, s))) : [];
      let left = Math.min(150_000, room - tokens(scriptText(part)));
      const passages = refs.filter((p) => (left -= tokens(p.text) + 8) > 0);
      const a = await ask<Answer>(ctx, {
        stage: 'review', step: `check:${kind}`, agent: CHECK_AGENT[kind], label: REVIEWS.find((r) => r.key === kind)!.label, schema, maxTokens: 24_000,
        system: CRITIC(),
        parts: [
          { text: shared, cache: true },
          ...(passages.length ? [{ text: `Original passages:\n${bookText(passages)}` }] : []),
          { text: `In the screenplay, # marks a scene heading, @ a character cue, ( a parenthetical, " dialogue, and > a transition. It runs about ${stats.pages} pages against a target of ${project.brief!.runtime} minutes.\n${block('screenplay', scriptText(part))}` },
          ...(project.design?.looks.length && (kind === 'appearance' || kind === 'continuity') ? [{ text: block('character_design_and_wardrobe', designItems(project.design)) }] : []),
          { text: `${roleText(CHECK_AGENT[kind])}\n\nReview this one aspect only.\n${LENS[kind]}` },
        ],
        check: (v) => v.findings.flatMap((f) => [
          ...(f.scenes.length ? [] : [`"${f.title}" names no scene.`]),
          ...[...f.scenes, ...f.affected, ...f.evidence.map((e) => e.scene)].filter((s) => !ids.has(s)).map((s) => `"${f.title}": there is no scene ${s}.`),
        ]),
      });
      found.push(...a.findings);
      notes.push(a.summary);
    }
    store(project, kind, hash, notes.join(' '), found.map((f) => ({
      severity: f.severity, title: f.title, problem: f.problem, impact: f.impact, correction: f.correction, scenes: uniq(f.scenes),
      affected: uniq(f.affected).filter((s) => !f.scenes.includes(s)),
      evidence: f.evidence.map((e) => ({ sceneId: e.scene, quote: e.quote, verified: quoted(script, e.scene, e.quote) })),
    })));
    finish(ctx, `check:${kind}`);
    await project.save('review', 'checkpoints', 'requests');
  }
  progress.step('Reviewing the screenplay', 'Finished', kinds.length, kinds.length);
}

export const quoted = (script: ScriptScene[], id: string, q: string) => {
  const s = script.find((x) => x.sceneId === id);
  return !!s && !!q.trim() && fold(s.elements.map((e) => e.text).join(' ')).includes(fold(q).replace(/^["'.\s#@>(]+|["'.\s)]+$/g, ''));
};

export function split(script: ScriptScene[], room: number): ScriptScene[][] {
  const out: ScriptScene[][] = [];
  let i = 0;
  while (i < script.length) {
    let n = 0;
    let j = i;
    while (j < script.length && (j === i || n + tokens(sceneText(script[j].elements)) < room)) n += tokens(sceneText(script[j++].elements)) + 6;
    out.push(script.slice(i, j));
    if (j >= script.length) break;
    // Each part repeats the last scenes of the one before, so boundaries are read too.
    i = Math.max(i + 1, j - 3);
  }
  return out;
}

type NewFinding = Pick<Finding, 'severity' | 'title' | 'problem' | 'impact' | 'correction' | 'scenes' | 'affected' | 'evidence'>;

/** Replaces the open findings of this review. Findings the user dismissed stay dismissed. */
function store(p: Project, kind: ReviewKind, hash: string, summary: string, found: NewFinding[]) {
  const key = (f: { title: string; scenes: string[] }) => `${f.title.toLowerCase()}|${[...f.scenes].sort().join()}`;
  const again = new Set(found.map(key));
  const was = new Map(p.review.findings.filter((f) => f.review === kind && f.issue).map((f) => [key(f), f.issue!]));
  // A revised finding that does not come back stays on record as solved.
  const kept = p.review.findings.filter((f) => f.review !== kind || f.status === 'dismissed' || (f.status === 'revised' && !again.has(key(f))));
  for (const f of kept) if (f.review === kind && f.status === 'revised') f.statusNote = 'Revised. The review was run again afterwards and did not report it.';
  const known = new Set(kept.filter((f) => f.review === kind).map(key));
  const fresh = found.filter((f) => !known.has(key(f)))
    .map((f): Finding => ({ id: p.nextId('R'), review: kind, status: 'open', at: now(), ...f, ...(was.has(key(f)) ? { issue: was.get(key(f))! } : {}) }));
  p.review.findings = [...kept, ...fresh];
  p.review.runs = [...p.review.runs.filter((r) => r.review !== kind), { review: kind, at: now(), scriptHash: hash, summary }];
}

/** Format, completeness and length, checked by rules rather than by a model. */
export const LENGTH = 'The length is far from the target runtime';
export function formatReview(p: Project, script: ScriptScene[], hash: string) {
  const found: NewFinding[] = [];
  const byProblem = new Map<string, { scenes: string[]; evidence: NewFinding['evidence']; severity: 'major' | 'minor' }>();
  for (const x of scriptProblems(script)) {
    const g = byProblem.get(x.problem) ?? { scenes: [], evidence: [], severity: x.severity };
    g.scenes = uniq([...g.scenes, x.sceneId]);
    if (x.quote) g.evidence.push({ sceneId: x.sceneId, quote: x.quote, verified: true });
    byProblem.set(x.problem, g);
  }
  for (const [problem, g] of byProblem) found.push({ severity: g.severity, title: problem.length > 70 ? `${problem.slice(0, 67)}…` : problem, problem, impact: 'Readers expect standard format, and other screenwriting programs rely on it.', correction: 'Correct the scene in the editor.', scenes: g.scenes, affected: [], evidence: g.evidence });
  for (const s of p.approvedPlan!.scenes) {
    if (needsDraft(p, s)) found.push({ severity: 'major', title: `${s.id} does not match the approved plan`, problem: 'The plan for this scene changed after the scene was written.', impact: 'The script no longer tells the story that was approved.', correction: 'Write the scene again, or check it and confirm it still fits.', scenes: [s.id], affected: [], evidence: [] });
  }
  for (const d of p.drafts) for (const x of d.departures) {
    if (!p.approvedPlan!.scenes.some((s) => s.id === d.sceneId)) continue;
    found.push({ severity: 'note', title: `Addition in ${d.sceneId}: ${x.what.slice(0, 80)}`, problem: x.what, impact: `This is in neither the book nor the approved plan. The reason given: ${x.why}`, correction: 'Dismiss this if you accept the addition, or revise the scene.', scenes: [d.sceneId], affected: [], evidence: [] });
  }
  const st = scriptStats(script);
  const target = p.brief!.runtime;
  if (st.minutesHigh < target * 0.85 || st.minutesLow > target * 1.15) {
    // The scenes that are furthest from their planned length in that direction.
    const long = st.minutesLow > target * 1.15;
    const off = st.scenePages.map((x) => ({ id: x.sceneId, by: (x.eighths / 8 - (p.approvedPlan!.scenes.find((s) => s.id === x.sceneId)?.minutes ?? 0)) * (long ? 1 : -1) })).sort((a, b) => b.by - a.by).slice(0, 3).map((x) => x.id);
    found.push({ severity: 'major', title: LENGTH, problem: `The script is ${st.pages} pages, roughly ${st.minutesLow} to ${st.minutesHigh} minutes. The target is ${target}.`, impact: 'Runtime affects budget, scheduling and pace.', correction: 'Change the target in the brief, or revise the scenes that are furthest from their planned length.', scenes: off, affected: [], evidence: [] });
  }
  store(p, 'formatting', hash, `${st.scenes} scenes, ${st.pages} pages, estimated ${st.minutesLow} to ${st.minutesHigh} minutes. ${found.length ? `${found.length} ${found.length === 1 ? 'point' : 'points'} to look at.` : 'No format problems found.'}`, found);
}

export const reviewIsCurrent = (p: Project, kind: ReviewKind) => p.review.runs.some((r) => r.review === kind && r.scriptHash === scriptHash(currentScript(p)));

// ---------- Revision ----------

const reviseSchema = obj({
  scenes: list(obj({ scene: str(), change_note: str('What changed and why, in one or two sentences'), elements: list(elementSchema) })),
  affected: list(str(), 'Scenes not rewritten here that should be checked because of this change'),
});
interface ReviseAnswer { scenes: { scene: string; change_note: string; elements: ScriptElement[] }[]; affected: string[] }

/** Proposes new versions of the named scenes only. Nothing changes until the user accepts. */
export async function proposeRevision(ctx: Ctx, req: { findingId?: string; scenes: string[]; instruction: string }): Promise<void> {
  const { project, progress } = ctx;
  if (!project.approvedPlan) throw new UserError('There is no approved plan.');
  const f = project.review.findings.find((x) => x.id === req.findingId);
  const script = currentScript(project);
  const targets = script.filter((s) => req.scenes.includes(s.sceneId));
  if (!targets.length) throw new UserError('Choose at least one written scene to revise.');
  progress.step('Proposing a revision', targets.map((t) => t.sceneId).join(', '), 0, 1);
  const around = uniq(targets.flatMap((t) => {
    const i = script.indexOf(t);
    return [script[i - 1], script[i + 1]].filter((s): s is ScriptScene => !!s && !targets.includes(s));
  }));
  const plans = project.approvedPlan.scenes.filter((s) => req.scenes.includes(s.id));
  const a = await ask<ReviseAnswer>(ctx, {
    stage: 'revise', label: `Revise ${targets.map((t) => t.sceneId).join(', ')}`, schema: reviseSchema, maxTokens: 48_000,
    system: `${EDITOR}\n\nYou are revising named scenes of a screenplay to correct one problem. Change what the correction needs and leave every other line exactly as it is. Do not rewrite for taste. Return the complete text of each scene you change. If a scene needs no change, leave it out. The approved plan still applies.\n\n${CRAFT}`,
    parts: [
      { text: filmContext(project), cache: true },
      { text: `${block('continuity_before', ledger(project, targets[0].sceneId))}\nThe book's own text for these scenes:\n${bookText(uniq(plans.flatMap((s) => sourceFor(project, s))))}` },
      { text: `${around.length ? `Neighbouring scenes, for reference only:\n${block('screenplay_nearby', scriptText(around))}\n` : ''}Scenes to revise:\n${block('screenplay', JSON.stringify(targets))}` },
      { text: `${f ? `The problem (${f.id}): ${f.problem}\nWhy it matters: ${f.impact}\nSuggested correction: ${f.correction}\n` : ''}${req.instruction ? `The user's instruction: ${req.instruction}` : ''}` },
    ],
    check: (v) => [
      ...(v.scenes.length ? [] : ['No scene was changed.']),
      ...v.scenes.filter((s) => !targets.some((t) => t.sceneId === s.scene)).map((s) => `${s.scene} was not one of the scenes to revise.`),
      ...v.scenes.flatMap((s) => elementProblems(s.elements).map((p) => `${s.scene}: ${p}`)),
    ],
  });
  const known = new Set(script.map((s) => s.sceneId));
  const proposal: RevisionProposal = {
    id: project.nextId('P'), ...(f ? { findingId: f.id } : {}), instruction: req.instruction, at: now(), status: 'proposed',
    scenes: a.scenes.map((s) => ({ sceneId: s.scene, baseVersion: project.drafts.find((d) => d.sceneId === s.scene)!.current, elements: s.elements, changeNote: s.change_note })),
    affected: uniq([...(f?.affected ?? []), ...a.affected]).filter((s) => known.has(s) && !a.scenes.some((x) => x.scene === s)),
  };
  project.review.proposals.push(proposal);
  await project.save('review');
  progress.step('Proposing a revision', 'Ready for you to compare', 1, 1);
}

export async function acceptRevision(p: Project, id: string): Promise<void> {
  const r = p.review.proposals.find((x) => x.id === id);
  if (!r || r.status !== 'proposed') throw new UserError('That revision is no longer open.');
  if (r.scenes.some((s) => p.drafts.find((d) => d.sceneId === s.sceneId)?.current !== s.baseVersion)) {
    r.status = 'stale';
    await p.save('review');
    throw new UserError('A scene in this revision has changed since it was proposed.', 'Ask for the revision again so it starts from the present version.');
  }
  if (r.agent) {
    if (r.changesApproved?.length) p.agents.questions.push({ id: p.nextId('D'), stage: 'review', kind: 'change', question: `${r.id} changes something you had approved: ${r.changesApproved.map((c) => c.what).join(' ')}`, why: r.changesApproved.map((c) => c.why).join(' '), raisedBy: [r.agent], scenes: r.scenes.map((s) => s.sceneId), refs: [], options: [], recommended: 0, issues: r.issues ?? [], at: r.at, earlier: [], answer: { at: now(), text: 'You accepted the change.', note: '' } });
    applyFix(p, r, 'user');
    await p.save('drafts', 'review', 'flags', 'agents');
    return;
  }
  for (const s of r.scenes) {
    addVersion(p, s.sceneId, 'revision', s.elements, s.changeNote);
    clearFlags(p, s.sceneId, 'The scene was revised.');
  }
  for (const s of r.affected) p.flags.push({ id: p.nextId('X'), target: s, reason: `Check against the revision of ${r.scenes.map((x) => x.sceneId).join(', ')}: ${r.scenes[0].changeNote}`.slice(0, 240), at: now() });
  r.status = 'accepted';
  const f = p.review.findings.find((x) => x.id === r.findingId);
  if (f) {
    f.status = 'revised';
    f.statusNote = `Revised in ${r.scenes.map((x) => x.sceneId).join(', ')}. Run this review again to confirm it is solved.`;
  }
  await p.save('drafts', 'review', 'flags');
}

/** Reads a hand-edited scene again so later scenes work from what it now says. */
export async function refreshContinuity(ctx: Ctx, sceneIds: string[]): Promise<void> {
  const { project, progress } = ctx;
  for (let i = 0; i < sceneIds.length; i++) {
    const d = project.drafts.find((x) => x.sceneId === sceneIds[i]);
    if (!d) continue;
    progress.step('Updating continuity notes', d.sceneId, i, sceneIds.length);
    const c = await ask<ContinuityAnswer>(ctx, {
      stage: 'continuity', step: `continuity:${d.sceneId}`, label: `Continuity of ${d.sceneId}`, schema: continuitySchema, maxTokens: 8000,
      system: `${EDITOR}\n\nRecord what this screenplay scene establishes for continuity. Record only what the scene shows or says.`,
      parts: [{ text: `${block('continuity_before', ledger(project, d.sceneId))}\n${block('screenplay', sceneText(currentVersion(d).elements))}` }],
    });
    d.continuity = toContinuity(c);
    d.notesFromVersion = d.current;
    finish(ctx, `continuity:${d.sceneId}`);
    await project.save('drafts', 'checkpoints', 'requests');
  }
  progress.step('Updating continuity notes', 'Finished', sceneIds.length, sceneIds.length);
}
