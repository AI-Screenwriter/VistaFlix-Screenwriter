import { useEffect, useState } from 'react';
import type { ExportResult, ScriptFormat } from '../../engine/exports';
import type { ReportKey } from '../../engine/exports/reports';
import { act, busyWhy, engine, runLocal, shell, useSnap } from '../store';
import { Btn, Check, Head, Text } from '../ui';

const SCRIPT: [ScriptFormat, string, string][] = [
  ['pdf', 'PDF', 'US Letter, 12-point Courier, page numbers'], ['docx', 'Word', 'Styled paragraphs you can edit'], ['fountain', 'Fountain', 'Plain text that most screenwriting programs open'], ['fdx', 'Final Draft (.fdx)', 'Checked for structure and read back by this app. It has not been opened in Final Draft itself.'],
];
const REPORTS: [ReportKey, string, string][] = [
  ['bible', 'Story bible', 'Every entry with its passages'], ['plan', 'Adaptation plan and source map', 'Each scene, what was changed and what it costs'], ['continuity', 'Continuity report', 'Time, possessions, knowledge, setups and payoffs by scene'],
  ['issues', 'Outstanding editorial issues', 'Everything still open, and what you accepted with your reasons'], ['agents', 'Editorial agents report', 'Every review, dispute, decision and approval, with the revision it applies to'], ['breakdown', 'Production breakdown', 'Scenes, places, cast, props'], ['companion', 'Shot and video notes', 'Kept apart from the screenplay'],
];

export function ExportView() {
  const s = useSnap();
  const [script, setScript] = useState<ScriptFormat[]>(['pdf', 'docx', 'fountain', 'fdx']);
  const [reports, setReports] = useState<ReportKey[]>(['bible', 'plan', 'continuity', 'issues', 'agents']);
  const [sourceMap, setMap] = useState(true);
  const [sceneNumbers, setNumbers] = useState(false);
  const [writer, setWriter] = useState('');
  const [contact, setContact] = useState('');
  const [last, setLast] = useState<ExportResult | null>(null);
  const id = s.meta.id;
  useEffect(() => { void act(() => engine.lastExport(id)).then((r) => r && setLast(r.value)); }, [id, s.job?.status]);
  const some = s.drafts.length > 0;
  const tick = <T,>(a: T[], x: T, on: boolean) => (on ? [...a, x] : a.filter((y) => y !== x));
  const need: Partial<Record<ReportKey, string | false>> = { bible: !s.bible && 'There is no story bible yet.', plan: !s.plan && 'There is no plan yet.', continuity: !some && 'No scenes are written yet.', agents: !s.agents.studies.length && !s.agents.reviews.length && 'The agents have not worked on this project yet.', breakdown: !some && 'No scenes are written yet.', companion: !some && 'No scenes are written yet.' };
  const scripts = some ? script : [];
  const rep = reports.filter((r) => !need[r]);
  const map = sourceMap && !!s.plan;
  const run = () => runLocal('export', { script: scripts, reports: rep, sourceMap: map, sceneNumbers, writer: writer.trim(), contact: contact.trim() });
  return (
    <>
      <Head title="Export" note="Each file is read back and compared before it is kept.">
        <Btn onClick={() => act(() => shell.openFolder(id, 'export'))}>Show export folder</Btn>
        <Btn kind="primary" testid="export" why={busyWhy(s) ?? (!scripts.length && !rep.length && !map ? 'Choose at least one file.' : undefined)} onClick={run}>Export</Btn>
      </Head>
      <div className="pad cols scroll">
        <div>
          {!s.status.complete && <div className="callout amber"><p><strong>This is not a finished screenplay.</strong> The title page says so, and the report of outstanding issues lists what is open.</p><ul>{s.status.outstanding.slice(0, 6).map((o) => <li key={o}>{o}</li>)}</ul></div>}
          <h2>Screenplay</h2>
          {some && <p className="hint" data-testid="export-revision">{s.consensus.approved ? `You are exporting revision ${s.consensus.revision}, the exact text all five agents approved.` : s.consensus.revision ? `You are exporting revision ${s.consensus.revision}. ${s.consensus.approvals.length} of 5 agents approve it.` : 'The agents have not reviewed this exact text.'}</p>}
          {SCRIPT.map(([k, l, a]) => <Check key={k} checked={scripts.includes(k)} why={some ? undefined : 'No scenes are written yet.'} onChange={(v) => setScript(tick(script, k, v))}><strong>{l}</strong> <span className="muted">{a}</span></Check>)}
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
          {last?.revision !== undefined && last && <p className="hint">{last.revision ? `Revision ${last.revision.id}, ${last.revision.approved ? 'approved by all five agents' : 'not approved by all five agents'}` : 'Not reviewed by the agents in that form'}</p>}
          {last ? <ul className="files">{last.files.map((f) => <li key={f.name}><button type="button" className="link" onClick={() => act(() => shell.openExportedFile(id, f.name))}>{f.name}</button><p className="hint">{f.checks}</p></li>)}</ul> : <p className="muted">Nothing has been exported from this project.</p>}
        </div>
      </div>
    </>
  );
}
