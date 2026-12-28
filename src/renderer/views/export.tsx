import { useEffect, useState } from 'react';
import type { ExportResult, ScriptFormat } from '../../engine/exports';
import type { ReportKey } from '../../engine/exports/reports';
import { act, busyWhy, engine, runLocal, shell, useSnap } from '../store';
import { Btn, Check, Head, Pick, Text } from '../ui';

const SCRIPT: [ScriptFormat, string, string][] = [
  ['pdf', 'PDF', 'US Letter, 12-point Courier, page numbers'], ['docx', 'Word', 'Styled paragraphs you can edit'], ['fountain', 'Fountain', 'Plain text that most screenwriting programs open'], ['fdx', 'Final Draft (.fdx)', 'Checked for structure and read back by this app. It has not been opened in Final Draft itself.'],
];
const REPORTS: [ReportKey, string, string][] = [
  ['mandate', 'Creative mandate', 'Whose experience the film follows, and the rules everyone keeps to'], ['outline', 'Story outline and decision register', 'The spine, and what becomes of every part of the book'], ['beats', 'Beat sheet and timeline', 'Every scene in order, with its story day and its cause'], ['treatment', 'Visual treatment', 'What is seen and heard in each scene'],
  ['lookbook', 'Lookbook', 'Settings, motifs and palettes'], ['movement', 'Movement notes', 'Blocking, entrances, and what has to be rehearsed'], ['sheets', 'Scene continuity sheets', 'One sheet for each scene, for the set'], ['handoffs', 'Handoff records', 'What each expert passed to the next, and how the six voted'],
  ['bible', 'Story bible', 'Every entry with its passages'], ['plan', 'Adaptation plan and source map', 'Each scene, what was changed and what it costs'], ['decisions', 'Creative decisions', 'What was decided, by whom, why, and what it replaced'],
  ['design', 'Character design bible', 'How each person looks, with what the book says kept apart from what the film chooses'], ['wardrobe', 'Outfit catalog', 'Every outfit with its ID, garments and scenes'], ['costume', 'Costume continuity sheet', 'What each person wears in each scene, with marks and injuries. Also as a spreadsheet file.'], ['continuity', 'Continuity report', 'Time, possessions, knowledge, setups and payoffs by scene'],
  ['issues', 'Outstanding editorial issues', 'Everything still open, and what you accepted with your reasons'], ['agents', 'Editorial council report', 'Every review, dispute, decision and approval, with the revision it applies to'], ['breakdown', 'Production breakdown', 'Scenes, places, cast, props'], ['companion', 'Visual production notes', 'Suggestions for shots and video, kept apart from the screenplay'],
];

export function ExportView() {
  const s = useSnap();
  const [script, setScript] = useState<ScriptFormat[]>(['pdf', 'docx', 'fountain', 'fdx']);
  const [reports, setReports] = useState<ReportKey[]>(REPORTS.map(([k]) => k));
  const [guide, setGuide] = useState<('pdf' | 'docx')[]>(['pdf', 'docx']);
  const [part, setPart] = useState('');
  const [sourceMap, setMap] = useState(true);
  const [sceneNumbers, setNumbers] = useState(false);
  const [writer, setWriter] = useState('');
  const [contact, setContact] = useState('');
  const [last, setLast] = useState<ExportResult | null>(null);
  const id = s.meta.id;
  useEffect(() => { void act(() => engine.lastExport(id)).then((r) => r && setLast(r.value)); }, [id, s.job?.status]);
  const some = s.drafts.length > 0;
  const tick = <T,>(a: T[], x: T, on: boolean) => (on ? [...a, x] : a.filter((y) => y !== x));
  const none = 'There are no character designs yet.';
  const unworn = !s.design ? none : !s.design.looks.length && 'Nobody has been dressed for the scenes yet.';
  const need: Partial<Record<ReportKey, string | false>> = { mandate: !s.handoffs.mandate && 'There is no creative mandate yet.', outline: !s.handoffs.outline && 'There is no story outline yet.', beats: !s.plan?.scenes.some((x) => x.beat) && 'There is no beat sheet yet.', treatment: !s.plan?.scenes.some((x) => x.visual) && 'There is no visual treatment yet.', lookbook: !s.design?.lookbook?.length && 'There is no lookbook yet.', movement: !s.design?.movement?.length && 'There are no movement notes yet.', sheets: unworn, handoffs: !s.handoffs.records.length && 'Nothing has been handed on yet.', decisions: !s.plan && 'There is no plan yet.', design: !s.design && none, wardrobe: !s.design?.outfits.length && none, costume: unworn, bible: !s.bible && 'There is no story bible yet.', plan: !s.plan && 'There is no plan yet.', continuity: !some && 'No scenes are written yet.', agents: !s.agents.studies.length && !s.agents.reviews.length && 'The agents have not worked on this project yet.', breakdown: !some && 'No scenes are written yet.', companion: !some && 'No scenes are written yet.' };
  const scripts = some ? script : [];
  const rep = reports.filter((r) => !need[r]);
  const map = sourceMap && !!s.plan;
  const sections = s.guide?.sections ?? [];
  const guides = sections.length ? guide : [];
  const old = s.derived.staleGuide.length;
  const gc = s.councils.guide;
  const guideOk = gc.approved && !old && s.guide?.settled?.screenplay === s.consensus.revision;
  const run = () => runLocal('export', { script: scripts, reports: rep, sourceMap: map, guide: guides, guideScenes: part ? [part] : [], sceneNumbers, writer: writer.trim(), contact: contact.trim() });
  return (
    <>
      <Head title="Export" note="Each file is read back and compared before it is kept.">
        <Btn onClick={() => act(() => shell.openFolder(id, 'export'))}>Show export folder</Btn>
        <Btn kind="primary" testid="export" why={busyWhy(s) ?? (!scripts.length && !rep.length && !map && !guides.length ? 'Choose at least one file.' : undefined)} onClick={run}>Export</Btn>
      </Head>
      <div className="pad cols scroll">
        <div>
          {!s.status.complete && <div className="callout amber"><p><strong>This is not a finished screenplay.</strong> The title page says so, and the report of outstanding issues lists what is open.</p><ul>{s.status.outstanding.slice(0, 6).map((o) => <li key={o}>{o}</li>)}</ul></div>}
          <h2>Screenplay</h2>
          {some && <p className="hint" data-testid="export-revision">{s.consensus.approved ? `You are exporting revision ${s.consensus.revision}, the exact text of that review. ${s.consensus.label}.` : s.consensus.revision ? `You are exporting revision ${s.consensus.revision}. ${s.consensus.approvals.length} of 6 agents approve it.` : 'The agents have not reviewed this exact text.'}</p>}
          {SCRIPT.map(([k, l, a]) => <Check key={k} checked={scripts.includes(k)} why={some ? undefined : 'No scenes are written yet.'} onChange={(v) => setScript(tick(script, k, v))}><strong>{l}</strong> <span className="muted">{a}</span></Check>)}
          <h2>Editor Guide</h2>
          {sections.length > 0 && <p className="hint" data-testid="export-guide">{gc.revision ? `Guide ${gc.revision}` : 'This guide'} {s.guide?.settled ? `explains screenplay ${s.guide.settled.screenplay}` : 'has not been approved'}. {guideOk ? `${gc.label}.` : old ? `${old === 1 ? 'One scene is' : `${old} scenes are`} out of date, and the file says so.` : 'The file says that it is not approved for the present screenplay.'}</p>}
          {([['pdf', 'PDF', 'To read or print'], ['docx', 'Word', 'To edit or comment on']] as const).map(([k, l, a]) => <Check key={k} checked={guides.includes(k)} testid={`guide-${k}`} why={sections.length ? undefined : 'The Editor Guide is not written yet. It is made once the council has approved the screenplay.'} onChange={(v) => setGuide(tick(guide, k, v))}><strong>{l}</strong> <span className="muted">{a}</span></Check>)}
          {sections.length > 0 && <Pick label="Scenes in the guide" value={part} onChange={setPart} options={[{ value: '', label: 'The whole film' }, ...sections.map((g) => ({ value: g.scene, label: `Only ${g.scene}, ${g.place}` }))]} />}
          <h2>Supporting documents</h2>
          {REPORTS.map(([k, l, a]) => <Check key={k} checked={rep.includes(k)} why={need[k] || undefined} onChange={(v) => setReports(tick(reports, k, v))}><strong>{l}</strong> <span className="muted">{a}</span></Check>)}
          <Check checked={map} why={s.plan ? undefined : 'There is no plan yet.'} onChange={setMap}><strong>Source map table</strong> <span className="muted">A spreadsheet file linking every film scene to paragraphs in the book</span></Check>
          <h2>Title page</h2>
          <Text label="Written by" value={writer} onChange={setWriter} />
          <Text label="Contact" value={contact} onChange={setContact} />
          <Check checked={sceneNumbers} onChange={setNumbers}>Print scene numbers. Usual for a shooting script, not for a submission.</Check>
        </div>
        <div>
          <h2>Last export</h2>
          {last?.revision !== undefined && last && <p className="hint">{last.revision ? `Revision ${last.revision.id}, ${last.revision.approved ? last.revision.label ?? 'approved by all six agents' : 'not approved by the council'}` : 'Not reviewed by the agents in that form'}</p>}
          {last?.guide && <p className="hint">Editor Guide {last.guide.id ?? ''}{last.guide.scenes?.length ? `, only ${last.guide.scenes.join(', ')}` : ''}, {last.guide.approved ? `approved for screenplay ${last.guide.screenplay}` : 'not approved for the present screenplay'}</p>}
          {last ? <ul className="files">{last.files.map((f) => <li key={f.name}><button type="button" className="link" onClick={() => act(() => shell.openExportedFile(id, f.name))}>{f.name}</button><p className="hint">{f.checks}</p></li>)}</ul> : <p className="muted">Nothing has been exported from this project.</p>}
        </div>
      </div>
    </>
  );
}
