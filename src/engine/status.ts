import type { ArtifactKey, ProjectStatus, StageStatus } from '../shared/types';
import { ARTIFACT_LABEL, COUNCIL_LABEL, REVIEWS } from '../shared/labels';
import { openBlocking } from './ingest/coverage';
import { ADAPTERS } from './agents/artifacts';
import { councilOf, isCleared, isSettled } from './agents/council';
import { consensus } from './agents/state';
import { active } from './pipeline/design';
import { CHAIN, madeBefore, passed, staleVisuals } from './pipeline/handoffs';
import { scopeNote, type Project } from './project';
import { planBlockers, planIsApproved } from './pipeline/plan';
import { needsDraft } from './pipeline/draft';
import { reviewIsCurrent } from './pipeline/review';
import { unreadParagraphs } from './pipeline/read';

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/** Works out where the project really stands. "Complete" is earned here and nowhere else. */
export function projectStatus(p: Project): ProjectStatus {
  const stages: StageStatus[] = [];
  const add = (key: StageStatus['key'], label: string, state: StageStatus['state'], detail: string, blockers: string[] = []) => stages.push({ key, label, state, detail, blockers });

  /** Approved by the council, taken as it is by the user, or what stands in the way. The three are never mixed up, and opening a later stage to look at it settles nothing. */
  const approval = (k: ArtifactKey, stage: StageStatus['key'], label: string, extra: string[] = []) => {
    const c = councilOf(p, ADAPTERS[k]);
    const whole = [...extra, ...c.why.map((x) => `${ARTIFACT_LABEL[k]}: ${x}`)];
    if (c.approved) return add(stage, label, extra.length ? 'attention' : 'done', extra[0] ?? c.label, extra);
    if (c.byUser && c.purpose === 'final') return add(stage, label, extra.length ? 'attention' : 'done', extra[0] ?? c.label, extra);
    if (c.byUser) return add(stage, label, 'attention', `${c.label}. Opened to look at later stages`, whole);
    add(stage, label, c.state === 'waiting' ? 'partial' : 'attention', c.label, whole);
  };

  const blocking = openBlocking(p.issues);
  const sourceOk = !!p.book && !blocking.length;
  if (!p.book) add('source', 'Source', 'ready', 'Import a book to begin');
  else if (blocking.length) add('source', 'Source', 'attention', n(blocking.length, 'problem to settle', 'problems to settle'), blocking.map((i) => i.message));
  else add('source', 'Source', 'done', 'Text checked');

  const story = p.book ? p.storyParagraphs().length : 0;
  const unread = p.book ? unreadParagraphs(p).length : 0;
  const readOk = sourceOk && story > 0 && unread === 0;
  if (!sourceOk) add('reading', 'Reading', 'locked', 'Waiting for a complete source');
  else if (unread === story) add('reading', 'Reading', 'ready', 'Not started');
  else if (unread) add('reading', 'Reading', 'partial', `${Math.floor(((story - unread) / story) * 100)}% of paragraphs read`, [`${n(unread, 'paragraph')} still to read.`]);
  else if (!p.records.crossCheckedAt) add('reading', 'Reading', 'partial', 'Read once, not yet cross-checked', ['The readings have not been tested against the whole book.']);
  else approval('reading', 'reading', 'Reading and interpretation');
  const crossOk = readOk && !!p.records.crossCheckedAt;

  const studied = !!p.agents.studiedAt;
  if (!crossOk) add('study', 'Agents\' first findings', 'locked', 'Waiting for the full reading');
  else if (!studied) add('study', 'Agents\' first findings', p.agents.studies.length ? 'partial' : 'ready', p.agents.studies.length ? `${p.agents.studies.length} of 6 agents finished` : 'Not started');
  else add('study', 'Agents\' first findings', 'done', `Six separate studies, ${n(p.agents.proposals.length, 'proposal')}`);

  if ((!crossOk || !studied) && !p.bible) add('bible', 'Story bible', 'locked', crossOk ? 'Waiting for the agents\' first findings' : 'Waiting for the full reading');
  else if (!p.bible) add('bible', 'Story bible', 'ready', 'Not started');
  else approval('bible', 'bible', 'Story bible');

  const approved = planIsApproved(p);
  const bibleOk = !!p.bible && isSettled(p, ADAPTERS.bible);
  // The four documents the plan is assembled from come first, in their order. What is waiting on one of them is said by its name.
  const chain = madeBefore(p) ? [] : CHAIN.map((k) => ({ k, there: ADAPTERS[k].exists(p) && (k !== 'treatment' || !staleVisuals(p).length), ok: k === 'mandate' || k === 'outline' ? isCleared(p, ADAPTERS[k]) : passed(p, k) }));
  const next = chain.find((x) => !x.there || !x.ok);
  if (!bibleOk && !p.plan) add('plan', 'Adaptation plan', 'locked', 'Waiting for the story bible');
  else if (next && !next.there) add('plan', 'Adaptation plan', p.handoffs.mandate || p.plan ? 'partial' : 'ready', p.handoffs.mandate || p.plan ? `${ARTIFACT_LABEL[next.k]}: ${COUNCIL_LABEL.none}` : 'Not started', p.handoffs.mandate || p.plan ? [`${ARTIFACT_LABEL[next.k]}: not written yet.${p.plan && !p.handoffs.mandate ? ' The plan was made before there was an order of work. It is kept, and reviewed against the new document.' : ''}`] : []);
  else if (next) {
    const c = councilOf(p, ADAPTERS[next.k]);
    add('plan', 'Adaptation plan', c.state === 'waiting' ? 'partial' : 'attention', `${ARTIFACT_LABEL[next.k]}: ${c.label}`, c.why.map((x) => `${ARTIFACT_LABEL[next.k]}: ${x}`));
  } else if (!p.plan) add('plan', 'Adaptation plan', 'ready', 'Not started');
  else approval('plan', 'plan', 'Adaptation plan', planBlockers(p));

  const film = p.approvedPlan?.scenes ?? [];
  const written = film.filter((s) => p.drafts.some((d) => d.sceneId === s.id));
  const old = written.filter((s) => needsDraft(p, s));
  const drafted = film.length > 0 && written.length === film.length;
  if (!approved && !written.length) add('draft', 'Screenplay', 'locked', 'Waiting for an approved plan');
  else if (!written.length) add('draft', 'Screenplay', 'ready', 'Not started');
  else if (!drafted) add('draft', 'Screenplay', 'partial', `${written.length} of ${film.length} scenes written`, [`${n(film.length - written.length, 'scene')} still to write.`]);
  else if (old.length) add('draft', 'Screenplay', 'attention', `${n(old.length, 'scene')} behind the plan`, [`${old.map((s) => s.id).join(', ')} no longer ${old.length === 1 ? 'matches' : 'match'} the approved plan.`]);
  else add('draft', 'Screenplay', 'done', `All ${film.length} scenes written`);

  const flags = p.flags.filter((f) => !f.cleared && film.some((s) => s.id === f.target));
  const current = REVIEWS.filter((r) => reviewIsCurrent(p, r.key));
  const serious = p.review.findings.filter((f) => f.status === 'open' && (f.severity === 'blocker' || f.severity === 'major'));
  const revised = p.review.findings.filter((f) => f.status === 'revised' && !reviewIsCurrent(p, f.review));
  const todo: string[] = [];
  const panel = consensus(p);
  if (drafted) {
    // Once all of them have been run, the agents' agreement on the present revision covers what changed afterwards.
    const never = REVIEWS.filter((r) => !p.review.runs.some((x) => x.review === r.key));
    const missing = panel.approved ? never.length : REVIEWS.length - current.length;
    if (missing) todo.push(`${n(missing, 'review')} not run${panel.approved ? '' : ' on the present version'}.`);
    if (serious.length) todo.push(`${n(serious.length, 'serious finding')} open.`);
    if (revised.length && !panel.approved) todo.push(`${n(revised.length, 'revision')} not yet confirmed by a fresh review.`);
    if (flags.length) todo.push(`${n(flags.length, 'scene check')} outstanding after changes elsewhere.`);
  }
  if (!drafted) add('review', 'Review', 'locked', 'Waiting for a full draft');
  else if (!p.review.runs.length) add('review', 'Review', 'ready', 'Not started', todo);
  else if (todo.length) add('review', 'Review', 'attention', serious.length ? n(serious.length, 'serious finding') : 'Needs another look', todo);
  else add('review', 'Review', 'done', 'No serious findings open');

  const run = p.agents.runs.filter((r) => !r.artifact).at(-1);
  const waits = run?.status === 'waiting' ? run.outcome!.text : '';
  if (!drafted || old.length || !approved) add('agents', 'Editorial agents', 'locked', drafted ? 'Waiting for the script to match the plan' : 'Waiting for a full draft');
  else if (panel.approved) add('agents', 'Editorial agents', 'done', `${panel.label}, ${panel.revision}`);
  else if (!p.agents.reviews.length) add('agents', 'Editorial agents', 'ready', 'Not started', panel.why);
  else add('agents', 'Editorial agents', 'attention', waits || (panel.revision ? `${panel.label}. ${panel.approvals.length} of 6 approve ${panel.revision}` : 'Changed since the last review'), panel.why);

  // The sixth position. Before the screenplay is approved the designs are preliminary, whatever they contain.
  if (!active(p.design).length) add('design', 'Characters and wardrobe', bibleOk ? 'ready' : 'locked', bibleOk ? 'Not started' : 'Waiting for the story bible');
  else if (p.handoffs.mandate && !panel.approved) add('design', 'Characters and wardrobe', 'locked', 'Preliminary until the screenplay is approved');
  else if (!p.design!.looks.length) add('design', 'Characters and wardrobe', 'partial', 'Preliminary designs', ['What people wear in each scene is not mapped yet.']);
  else approval('design', 'design', 'Characters and wardrobe');

  if (p.guide?.sections.length) approval('guide', 'guide', 'Editor Guide', panel.approved ? [] : ['The screenplay is not approved, so the guide does not describe an approved revision.']);
  else add('guide', 'Editor Guide', panel.approved ? 'ready' : 'locked', panel.approved ? 'Not started' : 'Waiting for an approved screenplay');

  const partOnly = scopeNote(p);
  const complete = stages.every((s) => s.state === 'done');
  const minor = p.review.findings.filter((f) => f.status === 'open').length + p.agents.issues.filter((i) => i.status === 'open').length;
  const at = stages.find((s) => s.state !== 'done');
  const outstanding = stages.flatMap((s) => (s.state === 'done' || s.state === 'locked' ? [] : s.blockers.length ? s.blockers : [`${s.label}: ${s.detail}.`]));
  return { complete, outstanding, stages, ...(partOnly ? { partOnly } : {}), headline: complete ? `Complete${partOnly ? ' for the chosen part' : ''}${minor ? `, ${n(minor, 'smaller finding')} open` : ''}` : drafted ? `Drafted, ${n(outstanding.length, 'matter')} outstanding` : `${at!.label}: ${at!.detail}` };
}
