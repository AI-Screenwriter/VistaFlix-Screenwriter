// Shared data model. Every record the app keeps on disk is described here.

export type Basis = 'explicit' | 'interpretation' | 'uncertain' | 'conflicting' | 'proposal';

/** What kind of thing a statement about the book is. Kept apart everywhere, so a belief never turns into a fact. */
export type EvidenceKind = 'fact' | 'statement' | 'secondhand' | 'interpretation' | 'ambiguity' | 'not-established';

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
  /** Left open by the check against the whole book, for the agents to settle. */
  toSettle?: string;
  /** The agent that answers for this reading. */
  owner?: AgentKey;
  kind?: EvidenceKind;
  /** Who says or believes it, where it is a statement, a belief or secondhand. */
  holder?: string;
  /** True when the film would change with it. Every agent then judges it one by one. */
  consequential?: boolean;
  /** Why the evidence supports the reading, in the owner's words. */
  justification?: string;
  /** What stays unsure. Never empty where the reading is open. */
  uncertainty?: string;
  /** What the film should do with it, including leaving it open. */
  treatment?: string;
  /** When its owner settled it. Removed when something underneath changes. */
  resolvedAt?: string;
  research?: string[];
  skills?: SkillUse[];
  history: { at: string; by: 'model' | 'user' | 'app'; reading: string; basis: Basis; reason: string; agent?: AgentKey }[];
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
  /** Set when all agents approved the interpretation, or the user accepted it as it stands. */
  settled?: Settled;
}

/** `team` is how many agents there were. An approval by five stays an approval by five. */
export interface Settled {
  at: string;
  by: 'agents' | 'user';
  revision?: string;
  note?: string;
  team?: number;
  /** Who said yes and who did not. Absent on approvals given before four of six were enough. */
  votes?: VoteRecord;
  /** Why the user took it as it stands. Absent on what was accepted before this was asked. */
  purpose?: OverridePurpose;
}
export interface VoteRecord { for: AgentKey[]; against: AgentKey[]; policy: number }
/** final: it is the user's decision, and the agents leave it. inspect: only opens the later stages, and the agents still review it. */
export type OverridePurpose = 'final' | 'inspect';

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
  kind?: EvidenceKind;
  uncertainty?: string;
  /** Why it matters to the story. */
  matters?: string;
  /** What it means, or puts at risk, for an adaptation. */
  risk?: string;
  /** Other entries, by id, and people or events that have none, by name. */
  related?: string[];
  interpretations?: string[];
  decisions?: string[];
  lead?: AgentKey;
  /** What has to survive, and how. A recommendation of the agents until the user locks it with mustPreserve. */
  preserve?: { what: string; why: string; loss: string; alternatives: string; by: AgentKey | 'user' };
  /** The user wants it to stay exactly as it is. */
  locked?: boolean;
  /** Fingerprints of the readings it was last brought into line with. */
  madeFrom?: Record<string, string>;
  history?: EntryChange[];
  research?: string[];
  skills?: SkillUse[];
}
export interface EntryChange { at: string; by: AgentKey | 'user' | 'app'; note: string; issues?: string[]; before?: { title: string; summary: string; details: { label: string; value: string }[]; kind?: EvidenceKind } }

export interface Bible {
  entries: BibleEntry[];
  builtAt: string;
  /** When it was approved: by all the agents, or by the user, who may accept it as it stands. */
  confirmedAt?: string;
  confirmedBy?: Settled['by'];
  team?: number;
  votes?: VoteRecord;
  purpose?: OverridePurpose;
  /** The paragraphs it was built from. When some are added or left out, it has to be built again. */
  scope?: string;
  /** The readings its makers have had in front of them. */
  seen?: string[];
}

// ---------- Brief and plan ----------

export type BriefField = 'runtime' | 'audience' | 'genre' | 'tone' | 'fidelity' | 'boundaries' | 'scope' | 'essentials' | 'look';
export interface Brief {
  runtime: number;
  audience: string;
  genre: string;
  tone: string;
  fidelity: 'close' | 'balanced' | 'free';
  boundaries: string;
  scope: string;
  essentials: string;
  /** What the film's look has to respect: palette, period detail, realism, anything about how people are presented. */
  look?: string;
  /** Fields the user has set. The agents work within them and never change them. */
  locked?: BriefField[];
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
  /** Absent where the user decided it before the agents could. */
  decidedBy?: Settled['by'];
  note: string;
  /** Written or changed by the user. The agents may comment on it, but never change it. */
  byUser?: boolean;
  /** Approved only because the user accepted the whole plan, not this item. The agents may still correct it. */
  viaOverride?: boolean;
  /** The user wants it to stay exactly as it is. */
  locked?: boolean;
  /** What the change gives the film. */
  gained?: string;
  /** What the audience sees, understands and feels. */
  experience?: string;
  /** What the scene asks of appearance and wardrobe. */
  design?: string;
  /** Where it stands in the film's time and drama. Written by the structure expert. */
  beat?: Beat;
  /** What an audience sees and hears, before anyone speaks a line. Written by the externalization expert. */
  visual?: Visual;
  /** For material left out: what it did in the book, whether that survives, what is at risk, and the smaller substitute considered. */
  omission?: { function: string; survives: string; risks: string; substitute: string };
  /** The agent that answers for it. */
  lead?: AgentKey;
  /** What changed it since it was first proposed. */
  history?: DesignChange[];
}

export type BeatRole = 'opening' | 'inciting' | 'progression' | 'turning' | 'escalation' | 'crisis' | 'climax' | 'resolution';
export interface Beat {
  role: BeatRole;
  /** The day of the story, such as "Day 1". */
  day: string;
  /** Story time and travel since the scene before. */
  elapsed: string;
  /** What makes this happen, with the scenes it depends on. */
  cause: string;
  /** Who learns what, and what the audience knows that a character does not. */
  knowledge: string;
  /** What it sets up and what it pays off. */
  threads: string;
  /** How story time is shortened here, and what that does. */
  compression: string;
}
export interface Visual {
  /** What is seen, in order: each action and the reaction to it. */
  actions: string[];
  setting: string;
  props: string[];
  sound: { cue: string; purpose: string }[];
  /** An inner state, and what makes it visible. */
  inner: { state: string; shown: string }[];
  /** Who or what the character acts against or confides in. */
  partners: string;
  /** Silence, ambiguity and subtext that are meant. */
  silence: string;
  /** What speech has to achieve here. Never the lines themselves. */
  speech: string[];
  refs: SourceRef[];
  /** What the book does not have. */
  inventions: string[];
  madeFrom: string;
}

export type TechniqueKey = 'opening' | 'time' | 'composite' | 'partner';
/** One of the four craft techniques, weighed for this film. Deciding against one is a result like any other. */
export interface Technique {
  id: string; // CT1 to CT4
  key: TechniqueKey;
  decision: 'use' | 'partly' | 'decline';
  /** What the film should do, or why it should leave the technique alone. */
  finding: string;
  gained: string;
  lost: string;
  /** What it does to cause and effect, development, relationships, wardrobe and payoffs. */
  effects: string;
  refs: SourceRef[];
  entries: string[];
  bookScenes: string[];
  /** People of the book who become one person in the film. */
  mergers: { film: string; from: string[]; why: string }[];
  /** People, talk or objects the book does not have. Always a choice for the film. */
  inventions: string[];
  lead: AgentKey;
  byUser?: boolean;
  locked?: boolean;
  /** Fingerprints of what it was weighed against. */
  madeFrom?: Record<string, string>;
  history: DesignChange[];
}

export interface Plan {
  /** Absent on plans made before the techniques were weighed. */
  techniques?: Technique[];
  sequences: { id: string; title: string; purpose: string; turningPoint: string; minutes: number }[];
  scenes: PlanItem[]; // in film order
  omissions: PlanItem[];
  structureNote: string;
  waivers: { entryId: string; note: string }[];
  /** The user has put the scenes in this order. The agents do not move them. */
  orderByUser?: boolean;
  builtAt: string;
  /** `by` is absent on approvals given before the agents could approve a plan. Those were the user's. */
  approved?: { at: string; hash: string; version: number; by?: Settled['by']; revision?: string; team?: number; votes?: VoteRecord; purpose?: OverridePurpose };
}

// ---------- The handoffs from one expert to the next ----------

export type MandateKey = 'lens' | 'knowledge' | 'narrator' | 'promise' | 'atmosphere' | 'boundaries' | 'bonds' | 'voiceover' | 'flashbacks' | 'departures';
export type OutlineKey = 'goal' | 'conflict' | 'stakes' | 'spine' | 'emotion' | 'themes' | 'people' | 'payoffs';
/** One rule of the mandate or one part of the outline. */
export interface HandoffPoint {
  id: string; // CM-lens, SO-goal
  key: MandateKey | OutlineKey;
  text: string;
  origin: DesignDetail['origin'];
  refs: SourceRef[];
  entries: string[];
  byUser?: boolean;
  locked?: boolean;
  /** Fingerprints of the bible entries it rests on. */
  madeFrom: Record<string, string>;
  history: DesignChange[];
}
export type DecisionKind = 'retain' | 'compress' | 'combine' | 'composite' | 'reorder' | 'cut';
/** What becomes of a part of the book, and what that gives and costs. */
export interface AdaptationDecision {
  id: string; // AD001
  kind: DecisionKind;
  title: string;
  what: string;
  why: string;
  /** What the material does in the book, dramatically and emotionally. */
  function: string;
  gained: string;
  lost: string;
  /** What it does to the rest of the story. */
  effects: string;
  /** Where its function lives on in the film. */
  preservedBy: string;
  /** For a cut: the smaller substitute that was considered. */
  substitute: string;
  bookScenes: string[];
  entries: string[];
  people: string[];
  refs: SourceRef[];
  major: boolean;
  alternatives: Alternative[];
  byUser?: boolean;
  locked?: boolean;
  madeFrom: Record<string, string>;
  history: DesignChange[];
}
export interface Mandate { /** The one person whose experience the film follows first. */ lens: string; points: HandoffPoint[]; builtAt: string }
export interface Outline { points: HandoffPoint[]; decisions: AdaptationDecision[]; techniques: Technique[]; builtAt: string }
export type HandoffKey = 'mandate' | 'outline' | 'beats' | 'treatment';
/** What was passed on, on what grounds, and what comes next. Written when a review ends and never changed. */
/** Put together by the app from approved records. Never written by an agent. */
export interface ContinuitySheet { scene: string; heading: string; day: string; elapsed: string; people: { name: string; outfit: string; entering: string; leaving: string; cleared: string; hair: string; carries: string }[]; props: string[]; required: string[]; optional: string[]; knowledge: string[]; changes: string[] }
export interface HandoffRecord {
  id: string; // HO001
  at: string;
  artifact: ArtifactKey | 'screenplay';
  title: string;
  /** Null for the prerequisites and for reviews of assembled work. */
  position: number | null;
  expert: AgentKey;
  revision: string | null;
  outcome: 'approved' | 'override' | 'inspect' | 'waiting' | 'limit';
  label: string;
  scope: string;
  /** Paragraphs of the book it rests on. */
  sources: string[];
  /** The exact approved versions it was made from. */
  inputs: { artifact: ArtifactKey | 'screenplay'; revision: string | null; label: string }[];
  votes?: VoteRecord;
  /** The outcome each agent gave for this revision, and what it checked. */
  outcomes?: { agent: AgentKey; decision: Ballot; checked?: string }[];
  findings: string[];
  decisions: string[];
  reservations: string[];
  blockers: string[];
  affected: { scenes: string[]; characters: string[]; outfits: string[] };
  next: string;
  policy: number;
  roles: number;
  /** Which outline and plan it belongs to, for the reviews of a part of the plan. */
  of?: string;
}
export interface Handoffs { mandate: Mandate | null; outline: Outline | null; settled: Partial<Record<HandoffKey, Settled>>; records: HandoffRecord[] }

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
  | 'filmability' | 'dialogue' | 'appearance' | 'formatting';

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
  /** The issue under which the agents deal with it. */
  issue?: string;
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

// ---------- The six specialist agents ----------

export type AgentKey = 'story' | 'cinema' | 'structure' | 'dialogue' | 'tone' | 'design';
export type AreaKey = 'fidelity' | 'motivation' | 'causality' | 'continuity' | 'emotion' | 'pacing' | 'dialogue' | 'viewpoint' | 'filmability' | 'completeness' | 'appearance';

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
  /** contested: the agents still differ, and the plan has to answer it. asked: put to the user, by earlier versions of the app. */
  status: 'open' | 'agreed' | 'withdrawn' | 'upheld' | 'contested' | 'asked';
  outcome?: string;
}

export interface AgentIssue {
  id: string; // A001
  /** What it is about. Absent for the screenplay. */
  artifact?: ArtifactKey;
  /** The readings, bible entries or plan items it is about, when it is not about scenes. */
  entries?: string[];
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
  /** What it touches. Only a proven defect in one of these can hold up an approval. Absent on issues from earlier versions, from the app and from the user. */
  requirement?: Requirement;
  /** reserved: it did not hold up the approval, and stays on record as dissent. */
  status: 'open' | 'revised' | 'resolved' | 'withdrawn' | 'waiting' | 'decided' | 'set-aside' | 'later' | 'reserved';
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

export type Requirement = 'source-fidelity' | 'cause-and-effect' | 'continuity' | 'required-coverage' | 'user-lock' | 'character-knowledge' | 'format' | 'preference';
/** One agent's recorded outcome. The first three count as a yes, and nothing else does. */
export type Ballot = 'approved' | 'acceptable' | 'supports' | 'revision' | 'needs-input';
/** Which rules a review was made under, so an old one is never taken for a new one. */
export interface ReviewTerms {
  policy?: number; roles?: number; position?: number;
  /** What the agent checked against its own field before it answered. */
  checked?: string;
  /** The specialist it approved in support of, when that was its answer. */
  supporting?: AgentKey;
  /** Set when it kept opposing without a ground that the rule of deference accepts. */
  dissent?: string;
}

/** What the agents approve beside the screenplay itself. */
export type ArtifactKey = 'reading' | 'bible' | 'mandate' | 'outline' | 'beats' | 'treatment' | 'plan' | 'design' | 'guide';
/** One exact state of an artifact, with a fingerprint of each item in it and of what the item rests on. */
export interface ArtifactRevision { id: string; artifact: ArtifactKey; at: string; hash: string; why: string; parts: Record<string, string> }
export interface ArtifactReview extends ReviewTerms {
  artifact: ArtifactKey;
  agent: AgentKey;
  revision: string;
  at: string;
  decision: Ballot;
  stated: Ballot;
  overruled?: string;
  summary: string;
  checks: { check: string; holds: boolean; note: string; from?: string }[];
  /** One judgment for each item that carries weight. `from` names the earlier revision it was kept from. */
  verdicts: { item: string; agrees: boolean; note: string; from?: string }[];
  issues: string[];
  scope?: { base: string; items: string[]; why: string[] };
  superseded?: string;
}
/** Where agreement on an artifact really stands. Worked out each time, never stored. */
export interface Council {
  revision: string | null;
  approved: boolean;
  approvals: AgentKey[];
  against: AgentKey[];
  reviewed: AgentKey[];
  why: string[];
  /** The exact words for where it stands. */
  label: string;
  /** Items that changed since the last review and have to be judged again. */
  affected: string[];
  state: CouncilState;
  /** Set when the user accepted it as it stands, without the agents' agreement. */
  byUser?: string;
  purpose?: OverridePurpose;
  /** The revision of the plan whose approval takes in the later changes to this. */
  covered?: string;
}
export type CouncilState = 'none' | 'waiting' | 'reviewing' | 'revising' | 'approved' | 'accepted' | 'source' | 'user' | 'limit' | 'changed';

/** The only reasons for which a settled issue may be opened again. */
export type ReopenGround = 'source-evidence' | 'revision' | 'contradiction' | 'instruction';

export interface LedgerEntry {
  at: string;
  by: 'app' | 'user' | AgentKey;
  revision: string;
  text: string;
  kind?: 'raised' | 'linked' | 'proposal' | 'challenge' | 'source' | 'decision' | 'solved' | 'stands' | 'reopened' | 'escalated';
}

export interface AgentReview extends ReviewTerms {
  agent: AgentKey;
  revision: string;
  at: string;
  /** What counts. The app never records an approval while the agent's own serious issues are open. */
  decision: Ballot;
  stated: Ballot;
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
  stage: 'study' | 'review' | ArtifactKey;
  entries?: string[];
  kind: 'fact' | 'creative' | 'change';
  question: string;
  why: string;
  raisedBy: AgentKey[];
  scenes: string[];
  refs: SourceRef[];
  options: { label: string; consequence: string }[];
  recommended: number;
  /** The locked section of the Editor Guide it is about. */
  section?: string;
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
  /** Absent for the screenplay. */
  artifact?: ArtifactKey;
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
  /** Minutes of work for one run. 0 means no limit. */
  minutes: number;
  /** Questions this project may look up on the web. 0 turns research off. */
  research: number;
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
  /** The interpretation, the story bible and the plan, each with its own numbered revisions. */
  artifactRevisions: ArtifactRevision[];
  artifactReviews: ArtifactReview[];
}

// ---------- Research and skills ----------

export type ResearchTopic = 'language' | 'culture' | 'history' | 'convention' | 'technique' | 'technical';
export interface ResearchSource {
  url: string;
  title: string;
  publisher: string;
  accessed: string;
  quote: string;
  /** The app found these words in the text of the page that was opened. */
  verified: boolean;
}
export interface ResearchRecord {
  id: string; // W001
  question: string;
  evidence: string;
  topic: ResearchTopic;
  askedBy: AgentKey | 'user';
  /** Ids of the readings, entries or plan items it was needed for. */
  for: string[];
  at: string;
  status: 'answered' | 'unanswered' | 'unavailable' | 'withheld';
  /** Why there is no answer, where there is none. */
  why?: string;
  findings: { statement: string; kind: 'fact' | 'advice'; sources: ResearchSource[] }[];
  limits: string;
  /** Set when an earlier answer was used instead of a new search. */
  reused?: string;
  skill?: string;
}

export type SkillStatus = 'candidate' | 'validated' | 'active' | 'retired';
export interface SkillVersion {
  version: number;
  at: string;
  status: SkillStatus;
  problem: string;
  applies: string;
  exceptions: string;
  instructions: string[];
  sources: ResearchSource[];
  examples: { situation: string; applies: boolean; why: string }[];
  confidence: 'low' | 'moderate' | 'high';
  limits: string;
  /** True when it changes how the whole team works, so all of them have to agree to it. */
  shared: boolean;
  checks: { check: 'evidence' | 'general' | 'cases' | 'conflicts' | 'review'; passed: boolean; note: string }[];
  reviews: { agent: AgentKey; approves: boolean; note: string }[];
  why?: string;
}
export interface Skill {
  id: string; // S001
  name: string;
  agents: AgentKey[];
  /** The version in use, or none. */
  active: number | null;
  versions: SkillVersion[];
}
export interface SkillUse { id: string; version: number; name: string }
/** The exact skills this project works with. Newer versions are not used until the user has seen what they touch. */
export interface PinnedSkill extends SkillUse { agents: AgentKey[]; text: string; at: string }

/** Where agreement really stands for the screenplay as it is now. */
export interface Consensus {
  /** The reviewed revision that matches the present screenplay, if there is one. */
  revision: string | null;
  approved: boolean;
  approvals: AgentKey[];
  against: AgentKey[];
  reviewed: AgentKey[];
  why: string[];
  /** The exact words for where it stands. */
  label: string;
  /** After a change: the scenes that have to be reviewed again, and those whose approval is kept. */
  affected?: string[];
  kept?: string[];
}

// ---------- Character design and wardrobe ----------

/** One visual feature, and where it comes from. A choice for the film is never presented as something the book says. */
export interface DesignDetail {
  feature: string;
  value: string;
  origin: 'source' | 'interpretation' | 'choice';
  refs: SourceRef[];
  why: string;
  locked?: boolean;
}
export interface DesignChange { at: string; by: AgentKey | 'user' | 'app'; note: string; issues?: string[] }
export interface CharacterDesign {
  id: string; // CH001
  name: string;
  aliases: string[];
  role: string;
  personality: string;
  /** Social background, occupation, habits and how they present themselves. */
  background: string;
  /** Bible entries about this person. The design builds on them and does not repeat them. */
  entries: string[];
  /** What the book itself says or supports about how they look. */
  source: DesignDetail[];
  /** The look proposed for the film. */
  film: DesignDetail[];
  /** The wardrobe approach, and why it suits them. */
  approach: string;
  palette: string[];
  /** What lets an audience know them at a glance. */
  signature: string;
  /** Changes in appearance that the supplied text or the plan supports. */
  changes: string;
  /** What their appearance must not give away yet. */
  withhold: { what: string; until: string }[];
  /** Proposals the user turned down, so they are not made again. */
  rejected: { feature: string; value: string; why: string; at: string }[];
  /** No longer in the film. Kept on record. */
  absent?: boolean;
  /** The film design as it stood when it was last approved, and by whom. */
  approved?: Settled & { film: DesignDetail[] };
  byUser?: boolean;
  madeFrom?: Record<string, string>;
  history: DesignChange[];
  skills?: SkillUse[];
}
export interface Outfit {
  id: string; // OF001
  character: string;
  name: string;
  garments: { piece: string; description: string }[];
  palette: string[];
  footwear: string;
  accessories: string;
  grooming: string;
  /** Why this person would own and wear it here: period, place, weather, means, activity. */
  why: string;
  origin: DesignDetail['origin'];
  refs: SourceRef[];
  locked?: boolean;
  approved?: Settled;
  history: DesignChange[];
}
/** How one character looks in one scene. Marks are dirt, water, blood, damage, injuries and anything taken off or added. */
export interface SceneLook {
  id: string; // LK001
  scene: string;
  character: string;
  outfit: string;
  day: number;
  /** Scenes that do not share one continuous reality, such as a dream, are followed separately. */
  strand: string;
  time: string;
  weather: string;
  activity: string;
  entering: string[];
  leaving: string[];
  /** What was on them when last seen and is gone now, and how. */
  cleared: { mark: string; how: string }[];
  hair: string;
  carries: string;
  changes: string;
  /** Why the outfit is different from the last one. Empty when it is the same. */
  reason: string;
  madeFrom: string;
  locked?: boolean;
}
/** Settings, recurring images and palettes that hold the whole film together. */
export interface LookbookEntry { id: string; kind: 'setting' | 'motif' | 'palette'; name: string; text: string; scenes: string[]; origin: DesignDetail['origin']; refs: SourceRef[]; locked?: boolean; history: DesignChange[] }
/** How people move through one scene, for the director and the choreographer. */
export interface MovementNote {
  id: string; // MN001
  scene: string;
  /** Where people stand and how they move against each other. */
  blocking: string;
  entrances: string;
  interactions: string;
  /** Fights, falls, dances and anything that has to be rehearsed. Empty when there is none. */
  choreography: string;
  /** Only where the camera matters to the story. */
  camera: string;
  /** What has to match the scenes around it. */
  required: string[];
  /** Ideas a production may take or leave. */
  optional: string[];
  madeFrom: string;
  locked?: boolean;
  history: DesignChange[];
}
export interface Design { lookbook?: LookbookEntry[]; movement?: MovementNote[]; characters: CharacterDesign[]; outfits: Outfit[]; looks: SceneLook[]; notes: string[]; builtAt: string; settled?: Settled }

// ---------- Editor Guide ----------

/** One instruction in plain words. `from` names the parts of the scene it restates, counted from 1. */
export interface GuideNote { text: string; from: number[] }
/** A spoken line, copied by the app from the screenplay. No agent and no edit of the guide can change its words. */
export interface GuideLine { n: number; speaker: string; heard: 'on-screen' | 'off-screen' | 'voice-over' | 'device'; text: string; delivery: string }
export interface GuideSection {
  id: string; // EG-SC001
  scene: string;
  place: string;
  time: string;
  /** Story day and time since the scene before, where they are established. */
  day: string;
  characters: string[];
  seconds: number;
  goal: string;
  show: GuideNote[];
  /** In order. `after` is the number of the spoken line it follows, 0 for before the first. */
  actions: (GuideNote & { after: number })[];
  lines: GuideLine[];
  sound: { what: string; kind: 'effect' | 'background' | 'music'; starts: string; stops: string; from: number[] }[];
  editing: string[];
  continuity: { who: string; note: string; outfit?: string }[];
  /** The version of the scene it explains, and a fingerprint of that and of the wardrobe records. */
  version: number;
  madeFrom: string;
  byUser?: boolean;
  locked?: boolean;
  history: DesignChange[];
}
export interface Guide {
  sections: GuideSection[];
  builtAt: string;
  /** The approval, and the exact screenplay revision it was given for. */
  settled?: Settled & { screenplay: string };
}

/** A scene or plan item that something upstream changed underneath. */
export interface ImpactFlag {
  id: string;
  target: string; // SC001 or OM001
  reason: string;
  at: string;
  /** The agents have brought the plan into line with it. The written scene may still need a check. */
  seen?: string;
  cleared?: { at: string; note: string };
}

// ---------- Jobs, usage, settings ----------

export type JobKind = 'prepare' | 'handoff' | 'guide' | 'design' | 'council' | 'research' | 'study' | 'agents' | 'agentReview' | 'agentRevise' | 'ingest' | 'ocr' | 'read' | 'crosscheck' | 'bible' | 'brief' | 'plan' | 'rework' | 'draft' | 'review' | 'revise' | 'continuity' | 'export';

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
  /** Why it ended where it did, when that is not simply the end of the work. */
  outcome?: { state: 'finished' | 'waiting' | 'limit' | 'stopped'; text: string; next: string };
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
  /** Web searches the service made for it. They are billed apart from the tokens. */
  searches?: number;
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
  skills?: SkillUse[];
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
  consent?: { host: string; at: string; web?: boolean };
  /** Shown at the top of the project, for the bundled example. */
  notice?: string;
  /** Where the automatic workflow should stop and wait. Absent means it goes through to the end. */
  stopAfter?: 'bible' | 'plan' | 'screenplay';
  counters: Record<string, number>;
  generations: Record<string, number>;
}

export type StageKey = 'source' | 'reading' | 'study' | 'bible' | 'plan' | 'design' | 'draft' | 'review' | 'agents' | 'guide';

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
  derived: { laterChanges: string[]; packageGaps: string[]; documentFaults: string[]; sheets: ContinuitySheet[]; planBlockers: string[]; unpreserved: string[]; behindPlan: string[]; currentReviews: ReviewKind[]; readChapters: Record<string, number>; staleEntries: string[]; staleLooks: string[]; staleGuide: string[]; guideHard: Record<string, string[]>; guideGrade: number | null; techniqueScenes: Record<string, string[]>; lookFaults: { item: string; text: string }[]; scenesFor: Record<string, string[]>; skillChanges: { id: string; name: string; from: number | null; to: number | null }[]; noResearch?: string };
  agents: AgentState;
  consensus: Consensus;
  councils: Record<ArtifactKey, Council>;
  handoffs: Handoffs;
  research: ResearchRecord[];
  design: Design | null;
  guide: Guide | null;
  skills: PinnedSkill[];
  agentUse: Partial<Record<AgentKey, { calls: number; input: number; output: number; cost: number }>>;
  stats: ScriptStats | null;
  usage: { input: number; output: number; cachedInput: number; cost: number; unknownCost: boolean; calls: number; estimated: number; searches: number };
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
