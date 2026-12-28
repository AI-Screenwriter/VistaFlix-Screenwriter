import type { PlanItem, SourceRef } from '../../shared/types';
import { BASIS_LABEL, BIBLE_SECTIONS, KIND_LABEL, REVIEWS, TREATMENT_LABEL } from '../../shared/labels';
import { AGENTS, agentName, areaLabel, DECISION_LABEL, ENTRY_LABEL, GROUND_LABEL, ISSUE_STATUS_LABEL, raisedBy, SEVERITY_LABEL, unsettled } from '../../shared/agents';
import { consensus, reviewOf } from '../agents/state';
import type { Project } from '../project';
import { currentScript, scriptStats } from '../screenplay/script';
import { cueName } from '../screenplay/validate';
import { uniq, UserError } from '../util';
import { beatBlocks, lookbookBlocks, mandateBlocks, movementBlocks, outlineBlocks, recordBlocks, sheetBlocks, treatmentBlocks } from './handoffs';
import { unpreserved } from '../pipeline/plan';
import { markdownBrand } from './brand';
import { costumeSheet, councilHistory, csv, decisions, designBible, visualNotes, wardrobe } from './documents';

export type Block =
  | { t: 'h1' | 'h2' | 'li'; text: string }
  | { t: 'p'; text: string; label?: string; quiet?: boolean }
  /** The name of a part of a scene, such as Sound. */
  | { t: 'label'; text: string }
  /** One action, with its own written mark. */
  | { t: 'step'; tag: string; text: string }
  /** Exact spoken words under the speaker's name, with how to say them kept apart. */
  | { t: 'line'; speaker: string; heard: string; text: string; delivery: string }
  | { t: 'break' }
  | { t: 'table'; head: string[]; rows: string[][]; widths: number[] };

export type ReportKey = 'mandate' | 'outline' | 'beats' | 'treatment' | 'lookbook' | 'movement' | 'sheets' | 'handoffs' | 'bible' | 'plan' | 'decisions' | 'design' | 'wardrobe' | 'costume' | 'continuity' | 'issues' | 'agents' | 'breakdown' | 'companion';
export const REPORT_TITLE: Record<ReportKey, string> = {
  mandate: 'Creative Mandate and Lens Brief', outline: 'Story Outline and Adaptation Decision Register', beats: 'Beat Sheet and Timeline', treatment: 'Visual Scene Treatment', lookbook: 'Lookbook', movement: 'Movement Notes', sheets: 'Scene Continuity Sheets', handoffs: 'Handoff Records',
  bible: 'Story Bible', plan: 'Adaptation Plan and Source Map', decisions: 'Included and Left Out', design: 'Character Design Bible', wardrobe: 'Wardrobe and Outfit Catalog', costume: 'Costume Continuity Sheet', continuity: 'Continuity Report', issues: 'Outstanding Editorial Issues', agents: 'Editorial Agents Report', breakdown: 'Production Breakdown', companion: 'Visual Production Notes',
};

const h1 = (text: string): Block => ({ t: 'h1', text });
const h2 = (text: string): Block => ({ t: 'h2', text });
const p = (label: string, text: string): Block[] => (text.trim() ? [{ t: 'p', label, text }] : []);
const refsText = (r: SourceRef[]) => r.map((x) => `${x.pid} "${x.quote}"${x.verified ? '' : ' (not verified)'}`).join('; ');

export function report(project: Project, key: ReportKey): Block[] {
  switch (key) {
    case 'mandate': return mandateBlocks(project);
    case 'outline': return outlineBlocks(project);
    case 'beats': return beatBlocks(project);
    case 'treatment': return treatmentBlocks(project);
    case 'lookbook': return lookbookBlocks(project);
    case 'movement': return movementBlocks(project);
    case 'sheets': return sheetBlocks(project);
    case 'handoffs': return recordBlocks(project);
    case 'bible': return bible(project);
    case 'plan': return plan(project);
    case 'continuity': return continuity(project);
    case 'issues': return issues(project);
    case 'agents': return agents(project);
    case 'breakdown': return breakdown(project);
    case 'companion': return visualNotes(project);
    case 'decisions': return decisions(project);
    case 'design': return designBible(project);
    case 'wardrobe': return wardrobe(project);
    case 'costume': return costumeSheet(project);
  }
}

function bible(P: Project): Block[] {
  if (!P.bible) throw new UserError('There is no story bible yet.');
  return BIBLE_SECTIONS.flatMap((s) => {
    const es = P.bible!.entries.filter((e) => e.section === s.key);
    if (!es.length) return [];
    return [h1(s.label), ...es.flatMap((e) => [
      h2(`${e.title}${e.mustPreserve ? ' (must preserve)' : ''}${e.locked ? ' (locked)' : ''}`),
      ...p('', e.summary), ...e.details.flatMap((d) => p(d.label, d.value)),
      ...p('Why it matters', e.matters ?? ''), ...p('At risk in an adaptation', e.risk ?? ''), ...(e.preserve ? p('What has to survive', `${e.preserve.what} ${e.preserve.why} If it is lost: ${e.preserve.loss} What else could carry it: ${e.preserve.alternatives}`) : []), ...p('Not certain', e.uncertainty ?? ''), ...p('Related', (e.related ?? []).join(', ')),
      ...(e.filmChange ? p(e.filmChange.approved ? 'Approved change for the film' : 'Proposed change for the film', e.filmChange.text) : []),
      { t: 'p', quiet: true, text: `${e.id}. ${e.kind ? `${KIND_LABEL[e.kind]}. ` : ''}${BASIS_LABEL[e.basis]}${e.editedByUser ? ', edited by you' : ''}. ${refsText(e.refs)}` } as Block,
    ])];
  });
}

function plan(P: Project): Block[] {
  const pl = P.approvedPlan ?? P.plan;
  if (!pl) throw new UserError('There is no adaptation plan yet.');
  const item = (x: PlanItem): Block[] => [
    h2(`${x.id}  ${x.heading}`),
    ...p('Treatment', `${TREATMENT_LABEL[x.treatment]}${x.major ? ', major change' : ''}${x.minutes ? `, about ${x.minutes} min` : ''}`),
    ...p('What happens', x.whatHappens), ...p('Dramatic purpose', x.dramaticPurpose), ...p('Emotional purpose', x.emotionalPurpose), ...p('Inner life made visible', x.innerToOuter),
    ...p('What the audience feels', x.experience ?? ''), ...p('Appearance and wardrobe', x.design ?? ''), ...p('What it did in the book', x.omission?.function ?? ''), ...p('Where that survives', x.omission?.survives ?? ''), ...p('What is at risk', x.omission?.risks ?? ''), ...p('Smaller substitute considered', x.omission?.substitute ?? ''),
    ...p('Why', x.explanation), ...p('Gained', x.gained ?? ''), ...p('Cost', x.cost), ...p('Continuity', x.consequences.continuity), ...p('Pacing', x.consequences.pacing), ...p('Character', x.consequences.character), ...p('Later payoffs', x.consequences.payoffs),
    ...x.alternatives.flatMap((a) => p(`Alternative: ${a.title}`, `${a.approach} Gain: ${a.gain} Loss: ${a.loss}`)),
    { t: 'p', quiet: true, text: `Book scenes: ${x.bookScenes.join(', ') || 'none'}. ${refsText(x.refs)}` },
  ];
  const where = new Map<string, string[]>();
  for (const x of [...pl.scenes, ...pl.omissions]) for (const b of x.bookScenes) where.set(b, [...(where.get(b) ?? []), x.id]);
  return [
    ...p('Status', P.plan?.approved ? `Approved, version ${P.approvedPlan!.approved!.version}` : P.approvedPlan ? 'This is the last approved version. Later changes are waiting for approval.' : 'Not approved'),
    ...p('Shape of the film', pl.structureNote),
    ...pl.sequences.flatMap((q) => [h1(q.title), ...p('', q.purpose), ...pl.scenes.filter((s) => s.sequence === q.id).flatMap(item)]),
    ...(pl.omissions.length ? [h1('Left out of the film'), ...pl.omissions.flatMap(item)] : []),
    h1('Source-to-scene map'),
    { t: 'table', head: ['Book scene', 'Paragraphs', 'In the book', 'In the film'], widths: [1, 2, 4, 2], rows: P.records.scenes.map((s) => [s.id, `${s.from} to ${s.to}`, s.title, (where.get(s.id) ?? ['Not accounted for']).map((w) => (w.startsWith('OM') ? `${w} (left out)` : w)).join(', ')]) },
  ];
}

function continuity(P: Project): Block[] {
  const s = currentScript(P);
  if (!s.length) throw new UserError('No scenes have been written yet.');
  const pl = P.approvedPlan!;
  return s.flatMap(({ sceneId }) => {
    const d = P.drafts.find((x) => x.sceneId === sceneId)!;
    const c = d.continuity;
    return [
      h2(`${sceneId}  ${pl.scenes.find((x) => x.id === sceneId)!.heading}`),
      ...(d.notesFromVersion !== d.current ? [{ t: 'p', quiet: true, text: `These notes describe version ${d.notesFromVersion}. The scene is now at version ${d.current}.` } as Block] : []),
      ...p('Time since the last scene', c.timeElapsed), ...c.changes.flatMap((x) => p(x.subject, x.change)), ...c.knowledge.map((k): Block => ({ t: 'li', text: `${k.who} knows: ${k.knows}` })),
      ...p('Planted', c.planted.join('; ')), ...p('Paid off', c.paidOff.join('; ')),
      ...P.flags.filter((f) => f.target === sceneId && !f.cleared).map((f): Block => ({ t: 'p', label: 'Check needed', text: f.reason })),
    ];
  });
}

function issues(P: Project): Block[] {
  const st = P.snapshot().status;
  const out: Block[] = [h1('Where the project stands'), { t: 'p', text: st.complete ? `Every paragraph of the chosen text was read, the plan is approved, every scene is written, the reviews leave no serious finding open, the council approved the same present revision (${consensus(P).label.toLowerCase()}), and the Editor Guide for that revision is approved. Smaller points that are still open are listed below.` : 'The project is not complete.' }, ...p('', st.partOnly ?? ''), ...st.outstanding.map((t): Block => ({ t: 'li', text: t }))];
  const src = P.issues.filter((i) => !i.resolution || i.resolution.action === 'accepted');
  if (src.length) out.push(h1('Source text'), ...src.map((i): Block => ({ t: 'li', text: `${i.message}${i.resolution ? ` Accepted: ${i.resolution.note || 'no note'}` : ''}` })));
  const unsure = P.records.interpretations.filter((i) => i.question || i.basis === 'uncertain' || i.basis === 'conflicting');
  if (unsure.length) out.push(h1('Unsettled interpretations'), ...unsure.flatMap((i): Block[] => [{ t: 'p', label: `${i.id}, ${BASIS_LABEL[i.basis].toLowerCase()}`, text: `${i.reading}${i.alternatives ? ` Other readings: ${i.alternatives}` : ''}${i.question ? ` Question: ${i.question}` : ''}` }]));
  const lost = P.plan ? unpreserved(P) : [];
  if (lost.length) out.push(h1('Must-preserve elements without a scene'), ...lost.map((e): Block => ({ t: 'li', text: e.title })));
  const ai = P.agents.issues.filter((i) => unsettled(i) || i.status === 'later');
  if (ai.length) out.push(h1('Raised by the editorial agents'), ...ai.flatMap((i) => [h2(`${i.id}  ${i.title}`), ...p('Status', `${SEVERITY_LABEL[i.severity]}. ${ISSUE_STATUS_LABEL[i.status]}. ${raisedBy(i).map(agentName).join(' and ')}`), ...p('Scenes', i.scenes.join(', ')), ...p('Problem', i.problem), ...p('Suggested correction', i.correction)]));
  for (const r of REVIEWS) {
    const fs = P.review.findings.filter((f) => f.review === r.key && f.status !== 'dismissed');
    if (!fs.length) continue;
    out.push(h1(r.label), ...fs.flatMap((f) => [h2(`${f.title}`), ...p('Severity', `${f.severity}${f.status === 'revised' ? `. ${f.statusNote ?? 'Revised'}` : ''}`), ...p('Scenes', f.scenes.join(', ')), ...p('Problem', f.problem), ...p('Impact', f.impact), ...p('Suggested correction', f.correction), ...p('Also affects', f.affected.join(', '))]));
  }
  return out;
}

/** The panel's whole record: who read which revision, what they said, what was disputed and who decided. */
function agents(P: Project): Block[] {
  const a = P.agents;
  if (!a.studies.length && !a.reviews.length) throw new UserError('The editorial agents have not worked on this project yet.');
  const c = consensus(P);
  const out: Block[] = [h1('Agreement')];
  out.push({ t: 'p', text: c.approved ? `${c.label}: ${c.revision}. Each of the six reviewed it separately. The app withdraws an approval when the screenplay, plan, brief, story bible or one of your decisions changes. Agreement means these checks found nothing serious. It does not prove that the screenplay is perfect.` : `${c.label}. The council has not approved the present screenplay.` }, ...c.why.map((t): Block => ({ t: 'li', text: t })));
  out.push({ t: 'table', head: ['Agent', 'Last revision reviewed', 'Decision'], widths: [4, 2, 3], rows: AGENTS.map((x) => { const r = (c.revision && reviewOf(P, x.key, c.revision)) || a.reviews.filter((y) => y.agent === x.key).at(-1); return [x.name, r?.revision ?? 'None', r ? `${DECISION_LABEL[r.decision]}${r.revision === c.revision ? '' : ' (out of date)'}` : 'Not reviewed']; }) });
  const run = a.runs.at(-1);
  if (run?.outcome) out.push(...p('Last run', `${run.outcome.text} ${run.outcome.next}`));
  const left = a.issues.filter((i) => unsettled(i));
  const later = a.issues.filter((i) => i.status === 'later');
  const openQ = a.studies.flatMap((s) => s.questions.filter((q) => q.later).map((q) => ({ s, q })));
  if (left.length) out.push(h1('Still open'), ...left.map((i): Block => ({ t: 'li', text: `${i.id}, ${SEVERITY_LABEL[i.severity].toLowerCase()}, ${agentName(i.agent)}, ${i.scenes.join(', ')}: ${i.title}. ${i.problem}` })));
  if (later.length || openQ.length) out.push(h1('Needs later source material'), ...later.map((i): Block => ({ t: 'li', text: `${agentName(i.agent)}: ${i.title}. ${i.problem}` })), ...openQ.map(({ s, q }): Block => ({ t: 'li', text: `${agentName(s.agent)}: ${q.question} ${q.why}` })));
  const done = a.questions.filter((q) => q.answer);
  if (done.length) out.push(h1('Your decisions'), ...done.flatMap((q) => [h2(`${q.id}  ${q.question}`), ...p('Why it was asked', q.why), ...p('Decided', `${q.answer!.text}${q.answer!.note ? ` ${q.answer!.note}` : ''}`), ...q.earlier.flatMap((e) => p('Before that', e.text))]));
  const fixes = P.review.proposals.filter((x) => x.agent);
  if (fixes.length) out.push(h1('Changes to the screenplay'), ...fixes.map((x): Block => ({ t: 'li', text: `${x.id} on ${x.revision}, by ${agentName(x.agent!)}, ${x.status}${x.automatic ? ' within the approved plan' : ''}: ${x.scenes.map((s) => `${s.sceneId}. ${s.changeNote}`).join(' ')}` })));
  const who = (x: string) => (x === 'user' ? 'You' : x === 'app' ? 'The app' : agentName(x as Parameters<typeof agentName>[0]));
  if (a.issues.length) out.push(h1('Review ledger'), { t: 'p', quiet: true, text: 'Every issue once, with what was tried, how it was settled and why. All six agents are given this record before they object to a later revision or correct a scene.' });
  for (const i of a.issues) out.push(
    h2(`${i.id}  ${i.title}`), ...p('Status', `${SEVERITY_LABEL[i.severity]}. ${ISSUE_STATUS_LABEL[i.status]}. Raised by ${raisedBy(i).map(agentName).join(', and separately by ')} on ${i.revision}`), ...p('Problem', i.problem),
    ...p('Scenes', i.scenes.join(', ')), ...p('On the page', i.evidence.map((e) => `${e.sceneId} "${e.quote}"`).join('; ')), ...p('In the book', refsText(i.refs)), ...p('Effect', i.effect), ...p('Suggested correction', i.correction),
    ...(i.resolution ? p('Settled', `On ${i.resolution.revision} by ${who(i.resolution.by).replace('You', 'you').replace('The app', 'the app')}. ${i.resolution.text}`) : []), ...(i.reopened ?? []).flatMap((r) => p(`Reopened on ${r.revision}`, `${agentName(r.by)}: ${GROUND_LABEL[r.ground].toLowerCase()}. ${r.changed} ${refsText(r.refs)}`)),
    ...i.history.map((h): Block => ({ t: 'li', text: `${h.revision ? `${h.revision}. ` : ''}${who(h.by)}${h.kind ? `, ${ENTRY_LABEL[h.kind].toLowerCase()}` : ''}: ${h.text}` })),
  );
  if (a.reviews.length) out.push(h1('Reviews'));
  for (const v of [...a.revisions].reverse()) {
    const rs = a.reviews.filter((r) => r.revision === v.id);
    if (!rs.length) continue;
    out.push(h1(`${v.id}. ${v.why}`));
    for (const r of rs) {
      out.push(h2(`${agentName(r.agent)}: ${DECISION_LABEL[r.decision]}`), { t: 'p', text: r.summary }, ...p('Checked against its own field', r.checked ?? ''), ...p('Dissent', r.dissent ?? ''), ...p('Not counted', r.superseded ?? ''), ...p('Corrected by the app', r.overruled ?? ''), ...p('Judged again', r.scope ? `${r.scope.scenes.join(', ')}. The judgment of ${r.scope.kept.join(', ')} was kept from ${r.scope.base}, because nothing in or behind them had changed.` : ''));
      out.push(...r.areas.map((x): Block => ({ t: 'li', text: `${areaLabel(x.area)}: ${x.works ? 'works' : 'does not work yet'}. ${x.note}${x.from ? ` Kept from ${x.from}.` : ''}` })));
      out.push(...p('Raised', r.issues.map((x) => `${x} ${a.issues.find((y) => y.id === x)?.title ?? ''}`).join('; ')));
    }
  }
  if (a.studies.length) out.push(h1('First findings, made separately'));
  for (const s of a.studies) {
    out.push(h2(agentName(s.agent)), { t: 'p', text: s.summary }, ...s.findings.map((f): Block => ({ t: 'li', text: `${BASIS_LABEL[f.basis]}: ${f.point} ${refsText(f.refs)}` })));
    for (const x of a.proposals.filter((y) => y.agent === s.agent)) out.push({ t: 'p', label: `${x.id}, a proposal for the film`, text: `${x.topic}: ${x.choice}` }, ...p('Gained', x.gained), ...p('Lost', x.lost), ...p('Kept alive by', x.preservedBy), ...x.replies.filter((r) => r.stance !== 'agree').flatMap((r) => p(`${agentName(r.agent)} ${r.stance === 'object' ? 'objected' : 'had a concern'}`, r.reason)), ...p('Outcome', x.outcome ?? ''));
  }
  out.push(...councilHistory(P));
  if (P.usage.some((u) => u.agent)) {
    const use = P.snapshot().agentUse;
    out.push(h1('Use of the AI service'), { t: 'table', head: ['Agent', 'Requests', 'Tokens in', 'Tokens out', 'Cost'], widths: [4, 1, 2, 2, 1], rows: AGENTS.filter((x) => use[x.key]).map((x) => { const u = use[x.key]!; return [x.name, String(u.calls), u.input.toLocaleString('en-US'), u.output.toLocaleString('en-US'), `$${u.cost.toFixed(2)}`]; }) });
  }
  return out;
}

function breakdown(P: Project): Block[] {
  const s = currentScript(P);
  if (!s.length) throw new UserError('No scenes have been written yet.');
  const eighths = new Map(scriptStats(s).scenePages.map((x) => [x.sceneId, x.eighths]));
  const fmt = (e: number) => (e >= 8 ? `${Math.floor(e / 8)}${e % 8 ? ` ${e % 8}/8` : ''}` : `${e}/8`);
  const cast = new Map<string, string[]>();
  const places = new Map<string, string[]>();
  const rows = s.map((x, i) => {
    const speaking = uniq(x.elements.filter((e) => e.type === 'character').map((e) => cueName(e.text)));
    const planned = P.approvedPlan!.scenes.find((y) => y.id === x.sceneId)!.characters.map((c) => c.toUpperCase());
    for (const c of uniq([...speaking, ...planned])) cast.set(c, [...(cast.get(c) ?? []), String(i + 1)]);
    for (const e of x.elements.filter((y) => y.type === 'scene_heading')) {
      const place = e.text.replace(/^(INT|EXT|INT\.?\/EXT|I\/E)[. ]+/i, '').replace(/\s[-\u2013\u2014]\s[^-\u2013\u2014]*$/, '').trim().toUpperCase();
      if (!(places.get(place) ?? []).includes(String(i + 1))) places.set(place, [...(places.get(place) ?? []), String(i + 1)]);
    }
    const c = currentCompanion(P, x.sceneId);
    return { n: i + 1, x, c, len: fmt(eighths.get(x.sceneId) ?? 1) };
  });
  const map = (t: string, m: Map<string, string[]>): Block[] => [h1(t), { t: 'table', head: [t.replace(/s$/, ''), 'Scenes'], widths: [3, 2], rows: [...m].map(([a, b]) => [a, b.join(', ')]) }];
  return [
    { t: 'p', quiet: true, text: 'Drawn from the present draft and its production notes. Check it against a proper script breakdown before you budget.' },
    ...map('Characters', cast), ...map('Locations', places), h1('Scene by scene'),
    ...rows.flatMap((r) => [h2(`${r.n}  ${r.x.elements[0].text.toUpperCase()}  (${r.len} page)`), ...p('Props', r.c.props.join('; ')), ...p('Sound and music', r.c.sound.join('; ')), ...p('Visual and practical needs', r.c.production.join('; '))]),
  ];
}

const currentCompanion = (P: Project, id: string) => P.drafts.find((d) => d.sceneId === id)!.companion;

export function toMarkdown(title: string, subtitle: string, blocks: Block[]): string {
  const c = (t: string) => t.replace(/\|/g, '\\|').replace(/\n/g, ' ');
  return `# ${title}\n\n${subtitle}\n\n${blocks.map((b) => {
    switch (b.t) {
      case 'h1': return `## ${b.text}\n`;
      case 'h2': return `### ${b.text}\n`;
      case 'li': return `- ${b.text}`;
      case 'label': return `\n**${b.text.toUpperCase()}**\n`;
      case 'step': return `**${b.tag}.** ${b.text}\n`;
      case 'line': return `**DIALOGUE. ${b.speaker}**${b.heard ? ` _(${b.heard})_` : ''}\n\n> ${b.text.replace(/\n/g, '\n> ')}\n\n**DELIVERY.** ${b.delivery || 'None required'}\n`;
      case 'p': return `${b.label ? `**${b.label}:** ` : ''}${b.quiet ? `_${b.text}_` : b.text}\n`;
      case 'break': return '---\n';
      case 'table': return `| ${b.head.map(c).join(' | ')} |\n|${b.head.map(() => '---').join('|')}|\n${b.rows.map((r) => `| ${r.map(c).join(' | ')} |`).join('\n')}\n`;
    }
  }).join('\n')}\n${markdownBrand()}`;
}

/** One row per paragraph: which reading, book scene and film scene it went to. */
export function sourceMapCsv(P: Project): string {
  const pl = P.approvedPlan ?? P.plan;
  const rows = P.storyParagraphs().map(({ p: para, ch }) => {
    const at = P.position(para.id);
    const bs = P.records.scenes.filter((s) => P.position(s.from) <= at && P.position(s.to) >= at).map((s) => s.id);
    const film = [...(pl?.scenes ?? []), ...(pl?.omissions ?? [])].filter((x) => x.bookScenes.some((b) => bs.includes(b))).map((x) => x.id);
    const used = P.drafts.filter((d) => d.sourceUse.some((u) => u.pid === para.id)).map((d) => d.sceneId);
    return [para.id, ch.title, para.page ?? '', P.records.units.find((u) => u.pids.includes(para.id))?.readAt ? 'yes' : 'no', bs.join(' '), film.join(' '), used.join(' '), para.text.slice(0, 80)];
  });
  return csv(['Paragraph', 'Chapter', 'Page', 'Read', 'Book scene', 'Planned as', 'Drawn on in the script', 'Opening words'], rows);
}
