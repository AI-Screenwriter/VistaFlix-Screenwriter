import type { ProjectStatus, StageStatus } from '../shared/types';
import { REVIEWS } from '../shared/labels';
import { openBlocking } from './ingest/coverage';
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

  const blocking = openBlocking(p.issues);
  const sourceOk = !!p.book && !blocking.length;
  if (!p.book) add('source', 'Source', 'ready', 'Import a book to begin');
  else if (blocking.length) add('source', 'Source', 'attention', n(blocking.length, 'problem to settle', 'problems to settle'), blocking.map((i) => i.message));
  else add('source', 'Source', 'done', 'Text checked');

  const story = p.book ? p.storyParagraphs().length : 0;
  const unread = p.book ? unreadParagraphs(p).length : 0;
  const readOk = sourceOk && story > 0 && unread === 0;
  const questions = p.records.interpretations.filter((i) => i.question);
  if (!sourceOk) add('reading', 'Reading', 'locked', 'Waiting for a complete source');
  else if (unread === story) add('reading', 'Reading', 'ready', 'Not started');
  else if (unread) add('reading', 'Reading', 'partial', `${Math.floor(((story - unread) / story) * 100)}% of paragraphs read`, [`${n(unread, 'paragraph')} still to read.`]);
  else if (!p.records.crossCheckedAt) add('reading', 'Reading', 'partial', 'Read once, not yet cross-checked', ['The readings have not been tested against the whole book.']);
  else if (questions.length) add('reading', 'Reading', 'attention', n(questions.length, 'question for you', 'questions for you'), questions.map((q) => q.question!));
  else add('reading', 'Reading', 'done', 'Every paragraph read and cross-checked');
  const crossOk = readOk && !!p.records.crossCheckedAt;

  if (!crossOk && !p.bible) add('bible', 'Story bible', 'locked', 'Waiting for the full reading');
  else if (!p.bible) add('bible', 'Story bible', 'ready', 'Not started');
  else if (!p.bible.confirmedAt) add('bible', 'Story bible', 'attention', 'Waiting for you to confirm it', ['The story bible is not confirmed.']);
  else add('bible', 'Story bible', 'done', n(p.bible.entries.length, 'entry', 'entries'));

  const planned = p.plan?.scenes.length ?? 0;
  const approved = planIsApproved(p);
  if (!p.bible?.confirmedAt && !p.plan) add('plan', 'Adaptation plan', 'locked', 'Waiting for the story bible');
  else if (!p.plan) add('plan', 'Adaptation plan', 'ready', p.brief?.confirmedAt ? 'Brief confirmed' : 'Set the brief first');
  else if (approved) add('plan', 'Adaptation plan', 'done', `${n(planned, 'scene')} approved`);
  else {
    const why = planBlockers(p);
    add('plan', 'Adaptation plan', 'attention', p.approvedPlan ? 'Changed since approval' : 'Waiting for your approval', why.length ? why : ['The plan has not been approved.']);
  }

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
  if (drafted) {
    if (current.length < REVIEWS.length) todo.push(`${n(REVIEWS.length - current.length, 'review')} not run on the present version.`);
    if (serious.length) todo.push(`${n(serious.length, 'serious finding')} open.`);
    if (revised.length) todo.push(`${n(revised.length, 'revision')} not yet confirmed by a fresh review.`);
    if (flags.length) todo.push(`${n(flags.length, 'scene check')} outstanding after changes elsewhere.`);
  }
  if (!drafted) add('review', 'Review', 'locked', 'Waiting for a full draft');
  else if (!p.review.runs.length) add('review', 'Review', 'ready', 'Not started', todo);
  else if (todo.length) add('review', 'Review', 'attention', serious.length ? n(serious.length, 'serious finding') : 'Needs another look', todo);
  else add('review', 'Review', 'done', 'No serious findings open');

  const partOnly = scopeNote(p);
  const complete = stages.every((s) => s.state === 'done');
  const minor = p.review.findings.filter((f) => f.status === 'open').length;
  const at = stages.find((s) => s.state !== 'done');
  const outstanding = stages.flatMap((s) => (s.state === 'done' || s.state === 'locked' ? [] : s.blockers.length ? s.blockers : [`${s.label}: ${s.detail}.`]));
  return { complete, outstanding, stages, ...(partOnly ? { partOnly } : {}), headline: complete ? `Complete${partOnly ? ' for the chosen part' : ''}${minor ? `, ${n(minor, 'smaller finding')} open` : ''}` : drafted ? `Drafted, ${n(outstanding.length, 'matter')} outstanding` : `${at!.label}: ${at!.detail}` };
}
