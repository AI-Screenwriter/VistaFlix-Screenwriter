import type { HandoffPoint, SourceRef } from '../../shared/types';
import { agentName, agentShort, DECISION_LABEL } from '../../shared/agents';
import { ARTIFACT_LABEL, BEAT_ROLE, KIND_OF_DECISION, LOOKBOOK_KIND, MANDATE_POINTS, ORIGIN_LABEL, OUTLINE_POINTS } from '../../shared/labels';
import { ADAPTERS } from '../agents/artifacts';
import { councilOf } from '../agents/council';
import { laterChanges } from '../pipeline/handoffs';
import { continuitySheets, documentsCheck, packageGaps } from '../pipeline/package';
import type { Project } from '../project';
import { UserError } from '../util';
import type { Block } from './reports';

const h1 = (text: string): Block => ({ t: 'h1', text });
const h2 = (text: string): Block => ({ t: 'h2', text });
const li = (text: string): Block => ({ t: 'li', text });
const p = (label: string, text: string): Block[] => (text.trim() ? [{ t: 'p', label, text }] : []);
const refs = (r: SourceRef[]): Block[] => (r.length ? [{ t: 'p', quiet: true, text: r.map((x) => `${x.pid} "${x.quote}"${x.verified ? '' : ' (not verified)'}`).join('; ') }] : []);
const standing = (P: Project, k: keyof typeof ADAPTERS): Block[] => { const c = councilOf(P, ADAPTERS[k]); return p('Status', `${c.label}${c.revision ? `, ${c.revision}` : ''}`); };
const yours = (x: { byUser?: boolean; locked?: boolean }) => `${x.byUser ? ', written by you' : ''}${x.locked ? ', locked' : ''}`;
const none = (what: string) => new UserError(`There is no ${what} yet.`, 'It is written when the work reaches that expert. A project planned by an earlier version of the app can be complete without it.');
const points = (all: HandoffPoint[], names: { key: string; label: string }[]): Block[] => names.flatMap((n) => { const x = all.find((y) => y.key === n.key); return x ? [h2(n.label), { t: 'p', text: x.text } as Block, { t: 'p', quiet: true, text: `${x.id}. ${ORIGIN_LABEL[x.origin]}${yours(x)}` } as Block, ...refs(x.refs)] : []; });

export function mandateBlocks(P: Project): Block[] {
  const m = P.handoffs.mandate;
  if (!m) throw none('creative mandate');
  return [...standing(P, 'mandate'), ...p('Primary lens', m.lens), ...points(m.points, MANDATE_POINTS)];
}
export function outlineBlocks(P: Project): Block[] {
  const o = P.handoffs.outline;
  if (!o) throw none('story outline');
  const later = laterChanges(P);
  return [
    ...standing(P, 'outline'), h1('Story outline'), ...points(o.points, OUTLINE_POINTS), h1('Adaptation decision register'),
    ...(later.length ? [{ t: 'p', label: 'Changed since', text: 'The plan was corrected after this register was approved. The plan has the last word.' } as Block, ...later.map(li)] : []),
    ...o.decisions.flatMap((d) => [
      h2(`${d.id}  ${d.title}: ${KIND_OF_DECISION[d.kind].toLowerCase()}`), ...p('What the film does', d.what), ...p('Why', d.why), ...p('What it does in the book', d.function), ...p('Gained', d.gained), ...p('Lost', d.lost), ...p('Effect elsewhere', d.effects), ...p('What carries it', d.preservedBy), ...p('Smaller substitute', d.substitute),
      ...d.alternatives.flatMap((a) => p(`Alternative: ${a.title}`, `${a.approach} Gain: ${a.gain} Loss: ${a.loss}`)), { t: 'p', quiet: true, text: `${d.major ? 'Major change. ' : ''}Book scenes: ${d.bookScenes.join(', ') || 'none'}${yours(d)}` } as Block, ...refs(d.refs),
    ]),
  ];
}
const film = (P: Project) => (P.approvedPlan ?? P.plan)?.scenes ?? [];
export function beatBlocks(P: Project): Block[] {
  const all = film(P);
  if (!all.some((s) => s.beat)) throw none('beat sheet');
  let run = 0;
  return [
    ...standing(P, 'beats'), ...p('Planned length', `${Math.round(all.reduce((n, s) => n + s.minutes, 0) * 10) / 10} minutes in ${all.length} scenes`), h1('Timeline'),
    { t: 'table', head: ['Scene', 'Beat', 'Starts at', 'Story day', 'Since the last scene'], widths: [4, 3, 2, 3, 4], rows: all.map((s) => { const at = run; run += s.minutes; return [`${s.id} ${s.heading}`, s.beat ? BEAT_ROLE[s.beat.role] : 'Not placed yet', `${Math.round(at * 10) / 10} min`, s.beat?.day ?? '', s.beat?.elapsed ?? '']; }) },
    h1('Scene by scene'), ...all.flatMap((s) => [h2(`${s.id}  ${s.heading}`), ...p('What happens', s.whatHappens), ...(s.beat ? [...p('Because of', s.beat.cause), ...p('Who knows what', s.beat.knowledge), ...p('Sets up, pays off', s.beat.threads), ...p('Time shortened', s.beat.compression)] : [])]),
  ];
}
export function treatmentBlocks(P: Project): Block[] {
  const all = film(P);
  if (!all.some((s) => s.visual)) throw none('visual treatment');
  return [...standing(P, 'treatment'), ...all.flatMap((s) => { const v = s.visual; return [
    h1(`${s.id}  ${s.heading}`), ...(v ? [...v.actions.map(li), ...p('Setting', v.setting), ...p('Props', v.props.join('; ')), ...v.sound.flatMap((x) => p('Sound', `${x.cue}. ${x.purpose}`)), ...v.inner.flatMap((x) => p('Inner made visible', `${x.state}: ${x.shown}`)), ...p('Scene partner', v.partners), ...p('Left unsaid', v.silence), ...p('What speech has to do', v.speech.join('; ')), ...p('Not in the book', v.inventions.join('; ')), ...refs(v.refs)] : [{ t: 'p', text: 'Not written yet.' } as Block]),
  ]; })];
}
export function lookbookBlocks(P: Project): Block[] {
  const all = P.design?.lookbook ?? [];
  if (!all.length) throw none('lookbook');
  return [...standing(P, 'design'), ...(['setting', 'motif', 'palette'] as const).flatMap((k) => { const mine = all.filter((x) => x.kind === k); return mine.length ? [h1(`${LOOKBOOK_KIND[k]}`), ...mine.flatMap((x) => [h2(`${x.id}  ${x.name}`), { t: 'p', text: x.text } as Block, { t: 'p', quiet: true, text: `${x.scenes.join(', ') || 'The whole film'}. ${ORIGIN_LABEL[x.origin]}${yours(x)}` } as Block, ...refs(x.refs)])] : []; })];
}
export function movementBlocks(P: Project): Block[] {
  const all = P.design?.movement ?? [];
  if (!all.length) throw none('set of movement notes');
  const old = new Set(packageGaps(P));
  return [...standing(P, 'design'), ...all.flatMap((x) => [h2(`${x.scene}  ${film(P).find((s) => s.id === x.scene)?.heading ?? ''}`), ...(old.has(x.id) ? p('Out of date', 'The scene changed after this was written.') : []), ...p('Where people are and how they move', x.blocking), ...p('Who comes and goes', x.entrances), ...p('Between people', x.interactions), ...p('To rehearse', x.choreography), ...p('Camera, where the story depends on it', x.camera), ...p('Has to match', x.required.join('; ')), ...p('May be left out', x.optional.join('; '))])];
}
export function sheetBlocks(P: Project): Block[] {
  if (!P.design?.looks.length) throw none('set of continuity sheets');
  const faults = documentsCheck(P);
  return [
    ...standing(P, 'design'), ...(faults.length ? [h1('To correct'), ...faults.map(li)] : []),
    ...continuitySheets(P).flatMap((s): Block[] => [
      h2(`${s.scene}  ${s.heading}`), { t: 'p', quiet: true, text: `${s.day || 'Story day not stated'}. Since the scene before: ${s.elapsed || 'not stated'}` },
      ...(s.people.length ? [{ t: 'table', head: ['Person', 'Wears', 'At the start', 'At the end', 'Hair', 'Carries'], widths: [3, 3, 4, 4, 3, 3], rows: s.people.map((x) => [x.name, x.outfit, x.entering, `${x.leaving}${x.cleared ? `. Gone: ${x.cleared}` : ''}`, x.hair, x.carries]) } as Block] : [{ t: 'p', text: 'Nobody is dressed for this scene.' } as Block]),
      ...p('Props', s.props.join('; ')), ...p('Has to match', s.required.join('; ')), ...p('May be left out', s.optional.join('; ')), ...p('Changes in the scene', s.changes.join('; ')), ...p('Who knows what afterwards', s.knowledge.join('; ')),
    ]),
  ];
}
export function recordBlocks(P: Project): Block[] {
  const all = P.handoffs.records;
  if (!all.length) throw none('handoff record');
  return all.flatMap((r) => [
    h2(`${r.id}  ${r.position ? `${r.position}. ` : ''}${r.title}`), ...p('Status', `${r.label}. ${r.revision ?? 'No revision'}, ${agentName(r.expert)}, ${r.at.slice(0, 16).replace('T', ' ')} UTC`), ...p('Scope', r.scope),
    ...p('Made from', r.inputs.map((x) => `${x.artifact === 'screenplay' ? 'Screenplay' : ARTIFACT_LABEL[x.artifact]} ${x.revision ?? ''} (${x.label})`).join('; ')),
    ...(r.votes ? p('Votes', `For: ${r.votes.for.map(agentShort).join(', ') || 'nobody'}. Against: ${r.votes.against.map(agentShort).join(', ') || 'nobody'}.`) : []),
    ...(r.outcomes ?? []).flatMap((x) => p(agentShort(x.agent), `${DECISION_LABEL[x.decision]}${/\.$/.test(DECISION_LABEL[x.decision]) ? '' : '.'}${x.checked ? ` Checked: ${x.checked}` : ''}`)),
    ...r.findings.flatMap((x) => p('Finding', x)), ...r.decisions.flatMap((x) => p('Your decision', x)), ...r.reservations.flatMap((x) => p('Reservation', x)), ...r.blockers.flatMap((x) => p('In the way', x)),
    ...p('Scenes', r.affected.scenes.join(', ')), ...p('People', r.affected.characters.join(', ')), ...p('Outfits', r.affected.outfits.join(', ')), ...p('Passages', r.sources.join(', ')), ...p('Next', r.next),
  ]);
}
