import type { App } from '../engine/app';

/** Methods of the engine that the window may call. Anything not listed here is refused. */
export const CALLABLE = [
  'getSettings', 'saveSettings', 'setKey', 'clearKey', 'testConnection', 'library', 'createProject', 'openExample', 'openProjectFile', 'snapshot', 'renameProject', 'setSpendLimit',
  'chapter', 'paragraphs', 'search', 'editParagraph', 'setIncluded', 'setBookDetails', 'renameChapter', 'resolveIssue', 'decideInterpretation', 'saveEntry', 'deleteEntry', 'lockEntry', 'accept', 'reconsider',
  'saveBrief', 'savePlanItem', 'decide', 'lockItem', 'setTechnique', 'saveHandoffItem', 'moveScene', 'releaseOrder', 'addScene', 'removeScene', 'waive', 'saveFeature', 'lockFeature', 'rejectFeature', 'saveOutfit', 'lockOutfit', 'saveLook', 'lockLook', 'saveGuide', 'lockGuide', 'saveScene', 'restoreVersion', 'confirmScene', 'setFinding', 'acceptRevision', 'rejectRevision', 'answerQuestion', 'setIssueAside', 'setAgentLimits', 'setStopAfter', 'allowWeb', 'skills', 'useSkill', 'retireSkill', 'applySkills',
  'backup', 'backups', 'restoreBackup', 'estimate', 'consent', 'startJob', 'lastExport', 'pauseJob', 'stopJob', 'resumeJob', 'dismissJob', 'acceptRetry', 'unfinished', 'keepStep',
] as const satisfies readonly (keyof App)[];

type Name = (typeof CALLABLE)[number];
type Async<F> = F extends (...a: infer A) => infer R ? (...a: A) => Promise<Awaited<R>> : never;
export type Engine = { [K in Name]: Async<App[K]> };

export interface Shell {
  /** Opens a file picker and returns the chosen path. */
  chooseBook(): Promise<string | null>;
  chooseProjectFile(): Promise<string | null>;
  chooseFolder(start: string): Promise<string | null>;
  pathOf(file: File): string;
  openFolder(projectId: string, what: 'project' | 'export' | 'backups'): Promise<void>;
  openExportedFile(projectId: string, name: string): Promise<void>;
  trashProject(projectId: string, name: string): Promise<boolean>;
  openLink(which: 'anthropic-keys' | 'anthropic-pricing'): Promise<void>;
  openSource(url: string): Promise<void>;
  info(): Promise<{ version: string; dataDir: string }>;
  onChanged(f: (projectId: string) => void): () => void;
  onJob(f: (projectId: string, job: unknown) => void): () => void;
}

export type Reply = { ok: true; value: unknown } | { ok: false; message: string; help: string };
