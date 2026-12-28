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
  /** The editorial agent that wrote this version, where one did. */
  agent?: AgentKey;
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
  /** Set when an editorial agent made it. */
  agent?: AgentKey;
  issues?: string[];
  /** The screenplay revision it started from. */
  revision?: string;
  /** What it would change in something the user has already approved. */
  changesApproved?: { what: string; why: string }[];
  continuity?: Record<string, SceneContinuity>;
  /** True when the agents applied it themselves, inside the approved plan. */
  automatic?: boolean;
}

export interface ReviewState {
  findings: Finding[];
  runs: ReviewRun[];
  proposals: RevisionProposal[];
}

// ---------- The five editorial agents ----------

export type AgentKey = 'story' | 'cinema' | 'structure' | 'dialogue' | 'tone';
export type AreaKey = 'fidelity' | 'motivation' | 'causality' | 'continuity' | 'emotion' | 'pacing' | 'dialogue' | 'viewpoint' | 'filmability' | 'completeness';

/** What one agent made of the book before it saw anyone else's view. */
export interface AgentStudy {
  agent: AgentKey;
  at: string;
  summary: string;
  findings: { point: string; basis: Basis; refs: SourceRef[]; matters: string }[];
  questions: { question: string; why: string; refs: SourceRef[]; later: boolean }[];
  /** Whether it was given the whole text, or the records with selected passages. */
  saw: 'whole' | 'passages';
}

/** An adaptation choice put forward by an agent. It is never a fact about the book. */
export interface AgentProposal {
  id: string; // AP001
  agent: AgentKey;
  topic: string;
  choice: string;
  reason: string;
  refs: SourceRef[];
  gained: string;
  lost: string;
  preservedBy: string;
  bookScenes: string[];
  significant: boolean;
  alternatives: Alternative[];
  replies: { agent: AgentKey; stance: 'agree' | 'concern' | 'object'; kind: 'fact' | 'creative'; reason: string; refs: SourceRef[]; alternative: string }[];
  status: 'open' | 'agreed' | 'withdrawn' | 'upheld' | 'asked';
  outcome?: string;
}

export interface AgentIssue {
  id: string; // A001
  agent: AgentKey;
  revision: string; // where it was first raised
  area: AreaKey;
  severity: 'critical' | 'major' | 'minor' | 'note';
  title: string;
  problem: string;
  effect: string;
  correction: string;
  scenes: string[];
  affected: string[];
  evidence: { sceneId: string; quote: string; verified: boolean }[];
  refs: SourceRef[];
  status: 'open' | 'revised' | 'resolved' | 'withdrawn' | 'waiting' | 'decided' | 'set-aside' | 'later';
  history: LedgerEntry[];
  /** Other agents that raised the same concern on their own. The issue is solved only when each of them says so. */
  also?: AgentKey[];
  /** Which of the agents that raised it have confirmed the present correction. */
  confirmed?: AgentKey[];
  /** Corrections that did not satisfy an agent that raised it. */
  failed?: number;
  /** How it was settled, and why, in a sentence or two. */
  resolution?: { at: string; revision: string; by: 'app' | 'user' | AgentKey; text: string };
  reopened?: { at: string; revision: string; by: AgentKey; ground: ReopenGround; changed: string; refs: SourceRef[] }[];
}

/** The only reasons for which a settled issue may be opened again. */
export type ReopenGround = 'source-evidence' | 'revision' | 'contradiction' | 'instruction';

export interface LedgerEntry {
  at: string;
  by: 'app' | 'user' | AgentKey;
  revision: string;
  text: string;
  kind?: 'raised' | 'linked' | 'proposal' | 'challenge' | 'source' | 'decision' | 'solved' | 'stands' | 'reopened' | 'escalated';
}

export interface AgentReview {
  agent: AgentKey;
  revision: string;
  at: string;
  /** What counts. The app never records an approval while the agent's own serious issues are open. */
  decision: 'approved' | 'revision' | 'needs-input';
  stated: 'approved' | 'revision' | 'needs-input';
  overruled?: string;
  summary: string;
  /** `from` names the earlier revision a judgment was kept from, because nothing it rests on has changed. */
  areas: { area: AreaKey; works: boolean; note: string; from?: string }[];
  issues: string[];
  /** Set when only what changed since an earlier review was judged again. The rest of that review still stands. */
  scope?: { base: string; scenes: string[]; kept: string[]; why: string[] };
  /** Replaced by a later review of the same revision. Kept on record, no longer counted. */
  superseded?: string;
}

/** One exact state of the screenplay and of everything it was judged against. */
export interface ScreenplayRevision {
  id: string; // V001
  at: string;
  hash: string;
  scriptHash: string;
  scenes: Record<string, number>;
  why: string;
  /** A fingerprint of each thing the revision rests on, so a later change can be traced to the scenes it touches. */
  parts?: Record<string, string>;
}

/** A choice that belongs to the user, and what they chose. */
export interface AgentQuestion {
  id: string; // D001
  stage: 'study' | 'review';
  kind: 'fact' | 'creative' | 'change';
  question: string;
  why: string;
  raisedBy: AgentKey[];
  scenes: string[];
  refs: SourceRef[];
  options: { label: string; consequence: string }[];
  recommended: number;
  /** The option that leaves the screenplay as it is. Choosing it settles the issue without another request. */
  leave?: number;
  proposal?: string;
  issues: string[];
  at: string;
  answer?: { at: string; text: string; note: string };
  earlier: { at: string; text: string; note: string }[];
}

export interface AgentRun {
  id: string;
  startedAt: string;
  endedAt?: string;
  status: 'running' | 'approved' | 'waiting' | 'limit';
  /** Rounds of revision already made in this run. */
  rounds: number;
  usageFrom: number;
  outcome?: { text: string; next: string };
}

export interface AgentLimits {
  maxRounds: number;
  /** US dollars for one run. 0 means no limit beyond the project's own. */
  spend: number;
  /** Requests for one run, which also works when prices are unknown. 0 means no limit. */
  requests: number;
  revisions: 'automatic' | 'ask';
}

export interface AgentState {
  studies: AgentStudy[];
  challenged: AgentKey[];
  studiedAt?: string;
  proposals: AgentProposal[];
  revisions: ScreenplayRevision[];
  reviews: AgentReview[];
  issues: AgentIssue[];
  questions: AgentQuestion[];
  runs: AgentRun[];
  limits: AgentLimits;
  /** Steps the user asked to have done again. The present results stay until new ones replace them. */
  redo?: string[];
}

/** Where agreement really stands for the screenplay as it is now. */
export interface Consensus {
  /** The reviewed revision that matches the present screenplay, if there is one. */
  revision: string | null;
  approved: boolean;
  approvals: AgentKey[];
  reviewed: AgentKey[];
  why: string[];
  /** After a change: the scenes that have to be reviewed again, and those whose approval is kept. */
  affected?: string[];
  kept?: string[];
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

export type JobKind = 'study' | 'agents' | 'agentReview' | 'agentRevise' | 'ingest' | 'ocr' | 'read' | 'crosscheck' | 'bible' | 'brief' | 'plan' | 'rework' | 'draft' | 'review' | 'revise' | 'continuity' | 'export';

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
  /** The editorial agent answering the present request. */
  agent?: AgentKey | null;
  /** The step the present request belongs to. */
  step?: string | null;
  /** Requests sent, and answers used again from disk without a request. */
  sent?: number;
  reused?: number;
  args: Record<string, unknown>;
}

export interface UsageEntry {
  at: string;
  stage: string;
  label: string;
  agent?: AgentKey;
  provider: string;
  model: string;
  input: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
  cost: number | null;
  /** The request this belongs to. */
  request?: string;
  /** Not reported by the service. An interrupted request that may have been billed, counted at what it had used. */
  estimated?: boolean;
}

// ---------- Checkpoints ----------

/** A request to the AI service that has no finished answer. Finished ones are kept with their answers. */
export interface AiRequest {
  id: string; // Q001
  key: string;
  stage: string;
  step: string;
  label: string;
  agent?: AgentKey;
  host: string;
  model: string;
  at: string;
  endedAt?: string;
  /** sent: on its way now. interrupted: cut off, outcome unknown. refused: the service turned it down. */
  status: 'sent' | 'interrupted' | 'refused';
  /** The service confirmed that it had started on it. */
  accepted: boolean;
  requestId?: string;
  input: number;
  chars: number;
  rates: [input: number, output: number] | null;
  local: boolean;
  why?: string;
  cost?: number | null;
  /** The user was told that it may have been billed, and agreed to ask again. */
  cleared?: string;
}
export interface RequestLog {
  open: AiRequest[];
  /** Finished parts of a step that needs several answers. */
  saved: Record<string, string[]>;
}

export type InputKey = 'source' | 'readings' | 'findings' | 'bible' | 'brief' | 'decisions';
/** What a finished step was made from, so the app can tell when it no longer fits. */
export interface Checkpoint {
  at: string;
  model: string;
  effort: string;
  prompt: string;
  inputs: Partial<Record<InputKey, string>>;
  /** The user looked at a change and kept the result. */
  kept?: string;
}

export interface Step {
  id: string;
  stage: StageKey;
  label: string;
  agent?: AgentKey;
  state: 'done' | 'running' | 'interrupted' | 'failed' | 'outdated' | 'next' | 'todo';
  at?: string;
  detail?: string;
  /** Finished with a model, effort or instructions that differ from the present ones. Still valid, still used. */
  older?: string;
  rerun?: { kind: JobKind; args: Record<string, unknown> };
  /** The user may keep an outdated result as it is. */
  keep?: boolean;
}
export interface Recovery {
  steps: Step[];
  /** Requests that may have been billed and have not been explained to the user yet. */
  uncertain: AiRequest[];
  open: AiRequest[];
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

export type StageKey = 'source' | 'reading' | 'study' | 'bible' | 'plan' | 'draft' | 'review' | 'agents';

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
  agents: AgentState;
  consensus: Consensus;
  agentUse: Partial<Record<AgentKey, { calls: number; input: number; output: number; cost: number }>>;
  stats: ScriptStats | null;
  usage: { input: number; output: number; cachedInput: number; cost: number; unknownCost: boolean; calls: number; estimated: number };
  job: Job | null;
  recovery: Recovery;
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
