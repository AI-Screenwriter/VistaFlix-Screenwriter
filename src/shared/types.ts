// Shared data model. Every record the app keeps on disk is described here.

export type Basis = 'explicit' | 'interpretation' | 'uncertain' | 'conflicting' | 'proposal';

/** A link back to the book: a stable paragraph id plus the words relied on. */
export interface SourceRef {
  pid: string;
  quote: string;
  /** True when the app itself found the quoted words in that paragraph. */
  verified: boolean;
}

// ---------- Source ----------

export type SourceFormat = 'epub' | 'docx' | 'txt' | 'pdf';

export interface Paragraph {
  id: string; // e.g. c03.p0012, never renumbered after import
  text: string;
  /** Text as extracted, kept when the user corrects a paragraph. */
  original?: string;
  page?: number;
  kind?: 'text' | 'heading' | 'break';
  excluded?: boolean;
  /** Words OCR was not sure about, 0-100 mean confidence. */
  ocr?: { confidence: number; uncertain: string[] };
}

export interface Chapter {
  id: string; // c03
  title: string;
  paragraphs: Paragraph[];
  excluded?: boolean;
  excludeReason?: string;
}

export interface Book {
  title: string;
  author: string;
  format: SourceFormat;
  fileName: string;
  sha256: string;
  importedAt: string;
  pageCount?: number;
  chapters: Chapter[];
  /** Pages of a PDF with no usable text layer. */
  imagePages: number[];
  ocrPages: number[];
}

export type IssueKind =
  | 'missing-chapter'
  | 'missing-page'
  | 'extraction'
  | 'duplicate'
  | 'truncated'
  | 'ocr-uncertain'
  | 'scanned'
  | 'structure';

export interface SourceIssue {
  id: string; // stable hash of kind and location
  kind: IssueKind;
  severity: 'blocking' | 'warning';
  message: string;
  pids: string[];
  pages?: number[];
  resolution?: { action: 'accepted' | 'fixed'; note: string; at: string };
}

// ---------- Reading records ----------

export interface BookScene {
  id: string; // B001
  unit: string;
  title: string;
  from: string;
  to: string;
  kind: 'scene' | 'summary' | 'reflection' | 'other';
  storyTime: string;
  mode: 'present' | 'flashback' | 'flashforward' | 'imagined' | 'habitual';
  place: string;
  characters: string[];
  whatHappens: string;
  dramaticFunction: string;
  emotionalMovement: string;
  screenNote: string;
}

export type InterpretationType =
  | 'idiom' | 'figurative' | 'sarcasm' | 'irony' | 'humor' | 'anecdote' | 'subtext'
  | 'unreliable-narration' | 'foreshadowing' | 'symbol' | 'context' | 'contradiction'
  | 'concealed-intention' | 'say-know-do' | 'theme';

export interface Interpretation {
  id: string; // I001
  unit: string;
  type: InterpretationType;
  reading: string;
  basis: Basis;
  refs: SourceRef[];
  alternatives: string;
  whyItMatters: string;
  checked?: string; // when it was last tested against the whole book
  question?: string; // set when a person needs to decide
  history: { at: string; by: 'model' | 'user' | 'app'; reading: string; basis: Basis; reason: string }[];
  userDecision?: { at: string; note: string };
}

export interface CharacterNote {
  id: string; // N001
  character: string;
  aspect: 'says' | 'believes' | 'knows' | 'does' | 'wants' | 'conceals' | 'trait' | 'voice' | 'relationship' | 'change';
  note: string;
  refs: SourceRef[];
}

export interface KnowledgeEvent {
  id: string; // K001
  who: string;
  what: string;
  state: 'learns' | 'suspects' | 'is-misled' | 'already-knows' | 'does-not-know';
  refs: SourceRef[];
}

export interface Thread {
  id: string; // T001
  kind: 'setup' | 'payoff' | 'secret' | 'reveal' | 'foreshadowing' | 'question';
  label: string;
  note: string;
  refs: SourceRef[];
  linkedTo: string[];
}

export interface Fact {
  id: string; // F001
  kind: 'world-rule' | 'historical' | 'chronology' | 'object' | 'location' | 'imagery';
  note: string;
  refs: SourceRef[];
}

export interface ReadingUnit {
  id: string; // U01
  label: string;
  from: string;
  to: string;
  words: number;
  pids: string[];
  /** Hash of the text that was read, so later corrections make the unit stale. */
  textHash: string;
  readAt?: string;
}

export interface Records {
  units: ReadingUnit[];
  scenes: BookScene[];
  interpretations: Interpretation[];
  notes: CharacterNote[];
  knowledge: KnowledgeEvent[];
  threads: Thread[];
  facts: Fact[];
  characters: { name: string; aliases: string[]; description: string }[];
  summaries: { unit: string; text: string }[];
  unclear: { pid: string; problem: string }[];
  crossCheckedAt?: string;
}

// ---------- Story bible ----------

export type BibleSection =
  | 'engine' | 'premise' | 'themes' | 'characters' | 'chronology' | 'world' | 'conflicts'
  | 'subplots' | 'secrets' | 'places' | 'knowledge' | 'ending';

export interface BibleEntry {
  id: string; // E001
  section: BibleSection;
  title: string;
  summary: string;
  details: { label: string; value: string }[];
  basis: Basis;
  refs: SourceRef[];
  importance: 'essential' | 'important' | 'supporting';
  mustPreserve: boolean;
  origin: 'model' | 'user';
  editedByUser: boolean;
  /** The film may differ from the book; that is recorded here and never mixed into the facts above. */
  filmChange?: { text: string; approved: boolean; at: string };
}

export interface Bible {
  entries: BibleEntry[];
  builtAt: string;
  confirmedAt?: string;
}

// ---------- Brief and plan ----------

export interface Brief {
  runtime: number;
  audience: string;
  genre: string;
  tone: string;
  fidelity: 'close' | 'balanced' | 'free';
  boundaries: string;
  scope: string;
  essentials: string;
  confirmedAt?: string;
  recommendation?: {
    runtimeMin: number;
    runtimeMax: number;
    runtime: number;
    runtimeReason: string;
    fidelityReason: string;
    risks: string;
  };
}

export type Treatment = 'retained' | 'condensed' | 'combined' | 'reordered' | 'omitted' | 'new';

export interface Alternative {
  title: string;
  approach: string;
  gain: string;
  loss: string;
}

export interface PlanItem {
  id: string; // SC001 for scenes, OM001 for omissions
  treatment: Treatment;
  sequence: string;
  heading: string;
  whatHappens: string;
  bookScenes: string[];
  refs: SourceRef[];
  dramaticPurpose: string;
  emotionalPurpose: string;
  explanation: string;
  innerToOuter: string;
  cost: string;
  consequences: { continuity: string; pacing: string; character: string; payoffs: string };
  characters: string[];
  serves: string[]; // bible entry ids
  minutes: number;
  major: boolean;
  alternatives: Alternative[];
  decision: 'pending' | 'approved' | 'rejected';
  note: string;
}

export interface Plan {
  sequences: { id: string; title: string; purpose: string; turningPoint: string; minutes: number }[];
  scenes: PlanItem[]; // in film order
  omissions: PlanItem[];
  structureNote: string;
  waivers: { entryId: string; note: string }[];
  builtAt: string;
  approved?: { at: string; hash: string; version: number };
}

// ---------- Screenplay ----------

export type ElementType = 'scene_heading' | 'action' | 'character' | 'parenthetical' | 'dialogue' | 'transition';

export interface ScriptElement {
  type: ElementType;
  text: string;
}

export interface SceneVersion {
  v: number;
  at: string;
  by: 'model' | 'user' | 'revision' | 'restore';
  reason: string;
  elements: ScriptElement[];
  planHash: string;
}

export interface SceneContinuity {
  timeElapsed: string;
  changes: { subject: string; change: string }[];
  knowledge: { who: string; knows: string }[];
  planted: string[];
  paidOff: string[];
}

export interface Companion {
  shots: string[];
  videoPrompts: string[];
  sound: string[];
  props: string[];
  production: string[];
}

export interface SceneDraft {
  sceneId: string;
  current: number;
  versions: SceneVersion[];
  sourceUse: { pid: string; how: string }[];
  departures: { what: string; why: string }[];
  continuity: SceneContinuity;
  companion: Companion;
  /** Set when a hand edit or revision means the continuity notes describe an older version. */
  notesFromVersion: number;
}

// ---------- Review ----------

export type ReviewKind =
  | 'fidelity' | 'character' | 'logic' | 'continuity' | 'payoffs' | 'emotion' | 'pacing'
  | 'filmability' | 'dialogue' | 'formatting';

export interface Finding {
  id: string; // R001
  review: ReviewKind;
  severity: 'blocker' | 'major' | 'minor' | 'note';
  title: string;
  problem: string;
  impact: string;
  evidence: { sceneId: string; quote: string; verified: boolean }[];
  scenes: string[]; // scenes with the problem
  affected: string[]; // other scenes a correction touches
  correction: string;
  status: 'open' | 'revised' | 'dismissed';
  statusNote?: string;
  at: string;
}

export interface ReviewRun {
  review: ReviewKind;
  at: string;
  scriptHash: string;
  summary: string;
}

export interface RevisionProposal {
  id: string; // P001
  findingId?: string;
  instruction: string;
  at: string;
  scenes: { sceneId: string; baseVersion: number; elements: ScriptElement[]; changeNote: string }[];
  affected: string[];
  status: 'proposed' | 'accepted' | 'rejected' | 'stale';
}

export interface ReviewState {
  findings: Finding[];
  runs: ReviewRun[];
  proposals: RevisionProposal[];
}

/** A scene or plan item that something upstream changed underneath. */
export interface ImpactFlag {
  id: string;
  target: string; // SC001 or OM001
  reason: string;
  at: string;
  cleared?: { at: string; note: string };
}

// ---------- Jobs, usage, settings ----------

export type JobKind = 'ingest' | 'ocr' | 'read' | 'crosscheck' | 'bible' | 'brief' | 'plan' | 'rework' | 'draft' | 'review' | 'revise' | 'continuity' | 'export';

export interface Job {
  id: string;
  kind: JobKind;
  title: string;
  status: 'running' | 'pausing' | 'paused' | 'stopped' | 'failed' | 'interrupted' | 'done';
  operation: string;
  item: string;
  /** Characters of the present answer received so far. */
  received: number;
  /** Steps finished and known. total is null while it cannot be counted. */
  done: number;
  total: number | null;
  startedAt: string;
  elapsedMs: number;
  activeSince: number | null;
  log: { at: string; level: 'info' | 'warn' | 'error'; text: string }[];
  error?: { message: string; help: string };
  args: Record<string, unknown>;
}

export interface UsageEntry {
  at: string;
  stage: string;
  label: string;
  provider: string;
  model: string;
  input: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
  cost: number | null;
}

export interface ProviderSettings {
  kind: 'anthropic' | 'openai-compatible';
  baseUrl: string;
  model: string;
  effort: 'low' | 'medium' | 'high';
  contextTokens: number;
  maxOutputTokens: number;
  /** USD per million tokens; null when unknown. */
  priceInput: number | null;
  priceOutput: number | null;
  priceCachedInput: number | null;
}

export interface AppSettings {
  projectsRoot: string;
  provider: ProviderSettings;
  defaultSpendLimit: number;
  backupsToKeep: number;
  theme: 'light' | 'dark' | 'system';
}

export interface ProjectMeta {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  schema: 1;
  spendLimit: number;
  /** Which provider host the user agreed may receive this book's text. */
  consent?: { host: string; at: string };
  /** Shown at the top of the project, for the bundled example. */
  notice?: string;
  counters: Record<string, number>;
  generations: Record<string, number>;
}

export type StageKey = 'source' | 'reading' | 'bible' | 'plan' | 'draft' | 'review';

export interface StageStatus {
  key: StageKey;
  label: string;
  state: 'locked' | 'ready' | 'partial' | 'attention' | 'done';
  detail: string;
  blockers: string[];
}

export interface ProjectStatus {
  headline: string;
  /** Set when the user left story chapters out, so the work covers only part of the book. */
  partOnly?: string;
  complete: boolean;
  outstanding: string[];
  stages: StageStatus[];
}

export interface ScriptStats {
  pages: number;
  minutesLow: number;
  minutesHigh: number;
  scenes: number;
  words: number;
  dialogueShare: number;
  scenePages: { sceneId: string; startPage: number; eighths: number }[];
}

export interface ProjectSnapshot {
  meta: ProjectMeta;
  dir: string;
  book: Omit<Book, 'chapters'> & { chapters: { id: string; title: string; excluded?: boolean; excludeReason?: string; count: number; words: number }[]; words: number } | null;
  issues: SourceIssue[];
  records: Records;
  bible: Bible | null;
  brief: Brief | null;
  plan: Plan | null;
  drafts: SceneDraft[];
  review: ReviewState;
  flags: ImpactFlag[];
  status: ProjectStatus;
  /** The plan as approved, which is what the scenes are written from. */
  approvedPlan: Plan | null;
  derived: { planBlockers: string[]; unpreserved: string[]; behindPlan: string[]; currentReviews: ReviewKind[]; readChapters: Record<string, number> };
  stats: ScriptStats | null;
  usage: { input: number; output: number; cachedInput: number; cost: number; unknownCost: boolean; calls: number };
  job: Job | null;
}

export interface LibraryItem {
  id: string;
  name: string;
  title: string;
  author: string;
  updatedAt: string;
  headline: string;
  complete: boolean;
  dir: string;
  stages: StageStatus[];
  broken?: string;
}
