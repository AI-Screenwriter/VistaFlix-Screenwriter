import type { CharacterDesign, DesignDetail, GuideSection, Outfit, SourceRef } from '../../shared/types';
import { AGENTS, agentName } from '../../shared/agents';
import { ARTIFACT_LABEL, COUNCIL_LABEL, GUIDE_TERMS, HEARD_LABEL, ORIGIN_LABEL, TECHNIQUE_DECISION, TECHNIQUES, TREATMENT_LABEL } from '../../shared/labels';
import { ADAPTERS } from '../agents/artifacts';
import { councilOf } from '../agents/council';
import { consensus } from '../agents/state';
import type { Project } from '../project';
import { active, lookFaults, nameOf, staleLooks } from '../pipeline/design';
import { flow, guideId, sceneClock, staleGuide } from '../pipeline/guide';
import { techniqueScenes } from '../pipeline/techniques';
import { currentVersion } from '../screenplay/script';
import { UserError } from '../util';
import type { Block } from './reports';

const h1 = (text: string): Block => ({ t: 'h1', text });
const h2 = (text: string): Block => ({ t: 'h2', text });
const li = (text: string): Block => ({ t: 'li', text });
const p = (label: string, text: string): Block[] => (text.trim() ? [{ t: 'p', label, text }] : []);
const quiet = (text: string): Block => ({ t: 'p', quiet: true, text });
const refsText = (r: SourceRef[]) => r.map((x) => `${x.pid} "${x.quote}"${x.verified ? '' : ' (not verified)'}`).join('; ');
const NONE = 'None required';

// ---------- Editor Guide ----------

/** What the guide on this page stands for: which revision it is, which screenplay it explains, and who approved it. */
export function guideStanding(P: Project): { revision: string | null; screenplay: string | null; approved: boolean; text: string } {
  const c = councilOf(P, ADAPTERS.guide);
  const script = consensus(P);
  const old = staleGuide(P).length;
  // It is worked out from the records. An approval only counts for the screenplay it was given for.
  const approved = c.approved && !old && P.guide?.settled?.screenplay === script.revision;
  return {
    revision: c.revision, screenplay: script.revision, approved,
    text: `${c.revision ? `Editor Guide ${c.revision}` : 'Editor Guide, not reviewed in this form'}, for ${script.revision ? `screenplay ${script.revision}` : 'a screenplay that has not been reviewed in its present form'}. ${approved ? 'Approved by all six agents for that screenplay.' : c.byUser ? 'Accepted as it stands, without the approval of all six agents.' : 'Not approved by all six agents.'}${old ? ` ${old} ${old === 1 ? 'section is' : 'sections are'} out of date and marked.` : ''}`,
  };
}

/** The same scenes in plain words. Without `scenes` it is the whole film. */
export function guideBlocks(P: Project, scenes?: string[]): Block[] {
  if (!P.guide?.sections.length) throw new UserError('There is no Editor Guide yet.', 'It is written after all six agents approve the screenplay.');
  const film = (P.approvedPlan?.scenes ?? []).filter((s) => !scenes?.length || scenes.includes(s.id));
  if (!film.length) throw new UserError('None of the chosen scenes is in the film any more.');
  const old = new Set(staleGuide(P));
  const out: Block[] = [
    h1('How to use this guide'),
    { t: 'p', text: 'Each scene below is one part of the approved film. It has the same scene ID as in the screenplay.' },
    { t: 'p', text: 'Follow "What happens, in order" from top to bottom. ACTION tells you what to show. DIALOGUE gives the exact words to use. Do not change them. DELIVERY tells you how the words are spoken. It is never part of the words.' },
    { t: 'p', text: '"None required" means that this part needs nothing special.' },
    { t: 'label', text: 'Words you may see in the screenplay' }, ...GUIDE_TERMS.map(([a, b]) => li(`${a} = ${b}`)),
  ];
  for (const s of film) {
    const g = P.guide.sections.find((x) => x.scene === s.id);
    out.push({ t: 'break' }, h1(`${s.id}${g ? `. ${g.place}` : ''}`));
    if (!g) { out.push({ t: 'p', text: 'This scene has no guide yet.' }); continue; }
    if (old.has(guideId(s.id))) out.push({ t: 'p', label: 'OUT OF DATE', text: `The screenplay or its wardrobe records changed after this was written for version ${g.version} of the scene. Do not work from it until it is brought up to date.` });
    out.push(...sectionBlocks(g));
  }
  return out;
}
export function sectionBlocks(g: GuideSection): Block[] {
  const list = (label: string, all: string[]): Block[] => [{ t: 'label', text: label }, ...(all.length ? all.map(li) : [{ t: 'p', text: NONE } as Block])];
  return [
    { t: 'label', text: 'Scene details' },
    { t: 'table', head: ['Scene ID', 'Place', 'Time', 'People', 'Length'], widths: [2, 4, 5, 4, 2], rows: [[g.scene, g.place, `${g.time}. ${g.day}`, g.characters.join(', ') || 'Nobody', sceneClock(g.seconds)]] },
    { t: 'label', text: 'Scene goal' }, { t: 'p', text: g.goal },
    ...list('What to show', g.show.map((x) => x.text)),
    { t: 'label', text: 'What happens, in order: actions, dialogue and delivery' },
    ...flow(g).map((x): Block => (x.kind === 'action' ? { t: 'step', tag: `ACTION ${x.n}`, text: x.text } : { t: 'line', speaker: x.line.speaker, heard: HEARD_LABEL[x.line.heard], text: x.line.text, delivery: x.line.delivery })),
    ...(g.actions.length || g.lines.length ? [] : [{ t: 'p', text: NONE } as Block]),
    ...list('Sound', g.sound.map((x) => `${{ effect: 'Sound effect', background: 'Background sound', music: 'Music' }[x.kind]}: ${x.what.replace(/\.$/, '')}. Starts: ${x.starts.replace(/\.$/, '')}. Stops: ${x.stops.replace(/\.$/, '')}.`)),
    ...list('Editing notes', g.editing),
    ...list('Continuity', g.continuity.map((c) => `${c.who}${c.outfit ? ` (outfit ${c.outfit})` : ''}: ${c.note}`)),
  ];
}

// ---------- Included and left out ----------

export function decisions(P: Project): Block[] {
  const pl = P.plan;
  if (!pl) throw new UserError('There is no adaptation plan yet.');
  const c = councilOf(P, ADAPTERS.plan);
  const who = (x: (typeof pl.scenes)[number]) => (x.decision === 'pending' ? 'Not decided' : `${x.decision === 'approved' ? 'Agreed' : 'Turned down'} by ${x.decidedBy === 'agents' ? 'the agents' : 'you'}${x.locked ? ', locked' : ''}`);
  const out: Block[] = [
    ...p('Status', `${COUNCIL_LABEL[c.state]}${c.revision ? `, ${c.revision}` : ''}`),
    h1('Scenes in the film'), { t: 'table', head: ['Scene', 'Treatment', 'What it gives the film', 'What it costs', 'Decision'], widths: [4, 2, 4, 4, 3], rows: pl.scenes.map((s) => [`${s.id} ${s.heading}`, `${TREATMENT_LABEL[s.treatment]}${s.major ? ', major' : ''}`, s.gained || s.dramaticPurpose, s.cost || 'Nothing noted', who(s)]) },
    h1('Left out of the film'),
  ];
  if (!pl.omissions.length) out.push({ t: 'p', text: 'Nothing was left out.' });
  for (const o of pl.omissions) out.push(
    h2(`${o.id}  ${o.heading}`), ...p('What is left out', o.whatHappens), ...p('What it did in the book', o.omission?.function ?? ''), ...p('Where that survives', o.omission?.survives ?? ''), ...p('What is at risk', o.omission?.risks ?? ''), ...p('Smaller substitute considered', o.omission?.substitute ?? ''),
    ...p('Why', o.explanation), ...p('Gained', o.gained ?? ''), ...p('Lost', o.cost), ...o.alternatives.flatMap((a) => p(`Alternative: ${a.title}`, `${a.approach} Gain: ${a.gain} Loss: ${a.loss}`)), ...p('Decision', who(o)), quiet(`Book scenes: ${o.bookScenes.join(', ') || 'none'}. ${refsText(o.refs)}`),
  );
  out.push(h1('Craft techniques that were weighed'));
  if (!pl.techniques?.length) out.push({ t: 'p', text: 'They have not been weighed for this plan.' });
  for (const t of pl.techniques ?? []) {
    const at = techniqueScenes(pl, t);
    out.push(
      h2(`${t.id}  ${TECHNIQUES.find((x) => x.key === t.key)!.label}: ${TECHNIQUE_DECISION[t.decision].toLowerCase()}`), ...p('Finding', t.finding), ...p('Gained', t.gained), ...p('Lost', t.lost), ...p('Effects', t.effects), ...p('Film scenes', at.join(', ')),
      ...t.mergers.map((m) => li(`${m.film} is made from ${m.from.join(' and ')}. ${m.why}`)), ...t.inventions.map((x) => li(`Invented for the film: ${x}`)), quiet(`Weighed by ${agentName(t.lead)}. ${refsText(t.refs)}`),
    );
  }
  return out;
}

// ---------- Character design and wardrobe ----------

const needDesign = (P: Project) => { if (!active(P.design).length) throw new UserError('There are no character designs yet.'); return P.design!; };
const standing = (P: Project): Block[] => {
  const c = councilOf(P, ADAPTERS.design);
  return p('Status', `${COUNCIL_LABEL[c.state]}${c.revision ? `, ${c.revision}` : ''}. "Choice for the film" marks everything that the book does not say.`);
};
const details = (all: DesignDetail[]): Block => ({ t: 'table', head: ['Feature', 'Description', 'Where it comes from'], widths: [2, 5, 4], rows: all.map((d) => [d.feature, d.value, `${ORIGIN_LABEL[d.origin]}${d.locked ? ', locked' : ''}${d.refs.length ? `. ${refsText(d.refs)}` : d.origin === 'choice' && d.why ? `. ${d.why}` : ''}`]) });

export function designBible(P: Project): Block[] {
  const d = needDesign(P);
  return [...standing(P), ...active(d).flatMap((c: CharacterDesign) => [
    h1(`${c.name}`), quiet(`${c.id}${c.aliases.length ? `. Also called ${c.aliases.join(', ')}` : ''}`), ...p('Role', c.role), ...p('Known at a glance by', c.signature), ...p('Personality', c.personality), ...p('Background and habits', c.background),
    h2('What the book says'), ...(c.source.length ? [details(c.source)] : [{ t: 'p', text: 'The supplied text does not describe how this person looks.' } as Block]),
    h2('The look for the film'), ...(c.film.length ? [details(c.film)] : []),
    ...p('Wardrobe', c.approach), ...p('Colors', c.palette.join(', ')), ...p('Changes through the story', c.changes), ...c.withhold.map((w) => li(`Do not give away: ${w.what}. Until: ${w.until}`)),
    ...(d.outfits.some((o) => o.character === c.id) ? p('Outfits', d.outfits.filter((o) => o.character === c.id).map((o) => `${o.id} ${o.name}`).join('; ')) : []),
  ])];
}

const wornIn = (P: Project, o: Outfit) => (P.approvedPlan ?? P.plan)?.scenes.filter((s) => P.design!.looks.some((l) => l.scene === s.id && l.outfit === o.id)).map((s) => s.id) ?? [];
export function wardrobe(P: Project): Block[] {
  const d = needDesign(P);
  return [...standing(P), ...active(d).flatMap((c) => {
    const mine = d.outfits.filter((o) => o.character === c.id);
    if (!mine.length) return [];
    return [h1(c.name), ...mine.flatMap((o) => [
      h2(`${o.id}  ${o.name}`),
      { t: 'table', head: ['Piece', 'Description'], widths: [2, 6], rows: [...o.garments.map((g) => [g.piece, g.description]), ['Footwear', o.footwear || 'Not stated'], ['Accessories', o.accessories || 'None'], ['Hair and make-up', o.grooming || 'Not stated'], ['Colors', o.palette.join(', ') || 'Not stated'], ['Worn in', wornIn(P, o).join(', ') || 'No scene yet']] } as Block,
      ...p('Why it suits them here', o.why), quiet(`${ORIGIN_LABEL[o.origin]}${o.locked ? ', locked' : ''}. ${refsText(o.refs)}`),
    ])];
  })];
}

const looksIn = (P: Project, scene: string) => P.design!.looks.filter((l) => l.scene === scene);
export function costumeSheet(P: Project): Block[] {
  const d = needDesign(P);
  const scenes = (P.approvedPlan ?? P.plan)?.scenes ?? [];
  if (!d.looks.length) throw new UserError('The wardrobe has not been followed through the scenes yet.');
  const old = new Set(staleLooks(P).map((l) => l.id));
  const faults = lookFaults(P);
  return [
    ...standing(P), ...(faults.length ? [h1('To correct'), ...faults.map((f) => li(f.text))] : []),
    ...scenes.flatMap((s): Block[] => {
      const all = looksIn(P, s.id);
      if (!all.length) return [h2(`${s.id}  ${s.heading}`), { t: 'p', text: 'Nobody is dressed for this scene.' }];
      return [
        h2(`${s.id}  ${s.heading}`),
        quiet([...new Set(all.map((l) => `Story day ${l.day}${l.strand === 'main' ? '' : ` of ${l.strand}`}, ${l.time}. ${l.weather}`))].join(' / ')),
        { t: 'table', head: ['Person', 'Outfit', 'On arrival', 'On leaving', 'Hair and carried', 'Change and reason'], widths: [3, 3, 4, 4, 3, 4], rows: all.map((l) => [
          `${nameOf(d, l.character)}${old.has(l.id) ? ' (out of date)' : ''}`, `${l.outfit} ${d.outfits.find((o) => o.id === l.outfit)?.name ?? ''}`, l.entering.join(', ') || 'Clean', [l.leaving.join(', ') || 'Clean', ...l.cleared.map((x) => `Gone: ${x.mark} (${x.how})`)].join('. '), [l.hair, l.carries].filter(Boolean).join('. ') || 'As designed', [l.changes, l.reason].filter(Boolean).join(' ') || 'None',
        ]) },
      ];
    }),
  ];
}
export function costumeCsv(P: Project): string {
  const d = needDesign(P);
  const order = ((P.approvedPlan ?? P.plan)?.scenes ?? []).map((s) => s.id);
  const rows = order.flatMap((s) => looksIn(P, s)).map((l) => [l.scene, l.day, l.strand, l.time, l.weather, nameOf(d, l.character), l.outfit, d.outfits.find((o) => o.id === l.outfit)?.name ?? '', l.activity, l.entering.join('; '), l.leaving.join('; '), l.cleared.map((x) => `${x.mark}: ${x.how}`).join('; '), l.hair, l.carries, l.changes, l.reason]);
  return csv(['Scene', 'Story day', 'Strand', 'Time', 'Weather', 'Person', 'Outfit ID', 'Outfit', 'Activity', 'On arrival', 'On leaving', 'No longer there', 'Hair', 'Carries', 'Change', 'Reason'], rows);
}
/** A leading = + - or @ would run as a formula in a spreadsheet, so it is kept as text. */
export const csv = (head: string[], rows: (string | number)[][]) => {
  const q = (s: string | number) => `"${String(s).replace(/"/g, '""').replace(/^([=+@-])/, "'$1")}"`;
  return `\uFEFF${[head, ...rows].map((r) => r.map(q).join(',')).join('\r\n')}\r\n`;
};

// ---------- Interpretation, council, research and skills ----------

export function councilHistory(P: Project): Block[] {
  const a = P.agents;
  const out: Block[] = [h1('Reviews before the screenplay, and of the Editor Guide')];
  out.push({ t: 'table', head: ['What', 'Revision', 'State', 'Approved by'], widths: [3, 2, 4, 4], rows: Object.values(ADAPTERS).filter((A) => A.exists(P)).map((A) => { const c = councilOf(P, A); return [ARTIFACT_LABEL[A.key], c.revision ?? 'None', COUNCIL_LABEL[c.state], c.approvals.map((k) => AGENTS.find((x) => x.key === k)!.short).join(', ') || 'Nobody']; }) });
  for (const A of Object.values(ADAPTERS)) for (const v of [...a.artifactRevisions].filter((x) => x.artifact === A.key).reverse()) {
    const rs = a.artifactReviews.filter((r) => r.revision === v.id);
    if (!rs.length) continue;
    out.push(h2(`${ARTIFACT_LABEL[A.key]}, ${v.id}. ${v.why}`));
    for (const r of rs) out.push({ t: 'p', label: `${agentName(r.agent)}, ${r.decision === 'approved' ? 'approved' : 'revision required'}${r.superseded ? ', replaced later' : ''}`, text: `${r.summary}${r.overruled ? ` ${r.overruled}` : ''}` }, ...r.verdicts.filter((x) => !x.agrees).map((x) => li(`${x.item}: ${x.note}`)), ...r.checks.filter((x) => !x.holds).map((x) => li(`Does not hold: ${x.note}`)));
  }
  if (P.research.length) out.push(h1('Research'));
  for (const r of P.research) out.push(h2(`${r.id}  ${r.question}`), ...r.findings.flatMap((f) => [{ t: 'p', label: f.kind === 'fact' ? 'Fact' : 'Advice', text: f.statement } as Block, ...f.sources.map((s) => li(`${s.title}, ${s.publisher}. ${s.url} (opened ${s.accessed.slice(0, 10)}). "${s.quote}"${s.verified ? '' : ' (not found word for word on the page)'}`))]), ...p('Not answered', r.status === 'answered' ? '' : r.why ?? 'No answer was found.'), ...p('Limits', r.limits));
  if (P.skills.length) out.push(h1('Skills used'), ...P.skills.map((s) => li(`${s.id} ${s.name}, version ${s.version}: ${s.text}`)));
  return out;
}

/** The shot and video notes of a scene, with what each person looks like in it. */
export function visualNotes(P: Project): Block[] {
  const scenes = (P.approvedPlan?.scenes ?? []).filter((s) => P.drafts.some((d) => d.sceneId === s.id));
  if (!scenes.length) throw new UserError('No scenes have been written yet.');
  return scenes.flatMap((s) => {
    const d = P.drafts.find((x) => x.sceneId === s.id)!;
    const part = (label: string, all: string[]): Block[] => (all.length ? [{ t: 'label', text: label }, ...all.map(li)] : []);
    return [
      h1(`${s.id}  ${currentVersion(d).elements[0].text.toUpperCase()}`),
      ...part('How people look', P.design ? looksIn(P, s.id).map((l) => `${nameOf(P.design, l.character)}: ${l.outfit} ${P.design!.outfits.find((o) => o.id === l.outfit)?.name ?? ''}. ${l.entering.join(', ') || 'Clean'}`) : []),
      ...part('Shots', d.companion.shots), ...part('AI video prompts', d.companion.videoPrompts), ...part('Sound', d.companion.sound), ...part('Props', d.companion.props), ...part('Practical and visual needs', d.companion.production),
    ];
  });
}
