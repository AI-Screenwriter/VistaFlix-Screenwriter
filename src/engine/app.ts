import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  DecisionKind, DesignChange, MovementNote,
  AgentKey, AgentLimits, AppSettings, ArtifactKey, OverridePurpose, Basis, BibleEntry, Brief, CharacterDesign, DesignDetail, Job, Outfit, SceneLook, Skill, Technique, TechniqueKey, JobKind, LibraryItem, Paragraph, PlanItem, ProjectSnapshot, ReviewKind, ScriptElement,
} from '../shared/types';
import { ARTIFACT_LABEL, BIBLE_SECTIONS, BRIEF_FIELDS, FEATURES, KIND_OF_DECISION, REVIEWS, TECHNIQUES } from '../shared/labels';
import { keep as keepStep } from './checkpoints';
import { settle, TAKEN } from './agents/ledger';
import { readPartial, uncertain } from './requests';
import { ADAPTERS } from './agents/artifacts';
import { reviewByOne, reviseByAgent, runPanel } from './agents/consensus';
import { councilOf, presentOf, reconsider, reviewOne, runCouncil } from './agents/council';
import { ACCEPTED, consensus } from './agents/state';
import { studyBook } from './agents/study';
import type { Ctx } from './ai/ask';
import { redo } from './ai/ask';
import { CLAUDE_MODELS, createProvider, defaultProvider, isLocal, providerHost } from './ai/provider';
import { estimate, type Estimate } from './estimate';
import { useBrand } from './exports/brand';
import { exportProject, type ExportRequest, type ExportResult } from './exports';
import { exists, readJson, writeJson } from './files';
import { importBook, ocrBook, recheck, type Progress } from './ingest';
import { buildBible } from './pipeline/bible';
import { crossCheck } from './pipeline/crosscheck';
import { addVersion, clearFlags, draftScreenplay } from './pipeline/draft';
import { designCast, followLooks, mapLooks, outfitFaults, storeOutfit } from './pipeline/design';
import { buildPackage, movementFaults, packageGaps } from './pipeline/package';
import { fieldsOf, guideProblems, storeSection, type GuideFields } from './pipeline/guide';
import { lensFaults, recordHandoff } from './pipeline/handoffs';
import { approvePlan, itemHash, recommendBrief, reworkItem } from './pipeline/plan';
import { readBook, reviseInterpretation } from './pipeline/read';
import { acceptRevision, proposeRevision, refreshContinuity, reviewScreenplay } from './pipeline/review';
import { makeGuide, prepare, remake } from './pipeline/workflow';
import { LEFT_OUT, Project } from './project';
import { Library, pin } from './skills/library';
import { noResearch, research } from './skills/research';
import { elementProblems } from './screenplay/validate';
import { AGENTS, unsettled } from '../shared/agents';
import { now, UserError } from './util';

export interface KeyStore { get(): Promise<string | null>; set(k: string): Promise<void>; clear(): Promise<void>; available(): boolean }
export interface Host {
  dataDir: string;
  documentsDir: string;
  fontsDir: string;
  /** The approved logo and watermark. */
  brandDir: string;
  exampleZip: string;
  keys: KeyStore;
  changed(projectId: string): void;
  jobChanged(projectId: string, job: Job): void;
}

class Halt extends Error {
  constructor(readonly how: 'paused' | 'stopped') { super(how); }
}

const AI_JOBS: JobKind[] = ['prepare', 'handoff', 'guide', 'design', 'council', 'research', 'read', 'crosscheck', 'study', 'agents', 'agentReview', 'agentRevise', 'bible', 'brief', 'plan', 'rework', 'draft', 'review', 'revise', 'continuity'];
const TITLES: Record<JobKind, string> = {
  ingest: 'Importing the book', ocr: 'Recognizing scanned pages', read: 'Reading the book', crosscheck: 'Checking interpretations', bible: 'Building the story bible',
  brief: 'Recommending a brief', plan: 'Planning the adaptation', rework: 'Reworking the plan', draft: 'Writing the screenplay', review: 'Reviewing the screenplay',
  handoff: 'Making a handoff document again', prepare: 'From the book to the finished screenplay', guide: 'Writing the Editor Guide', design: 'Designing characters and wardrobe', council: 'Review by the six agents', research: 'Looking something up',
  study: 'First findings by the six agents', agents: 'Editorial agents', agentReview: 'Review by one agent', agentRevise: 'Targeted revision by an agent',
  revise: 'Proposing a revision', continuity: 'Updating continuity notes', export: 'Exporting',
};

interface Running { job: Job; abort: AbortController; pause: boolean; done: Promise<void> }

/** The application without its window. Everything the interface can do goes through here. */
export class App {
  private open = new Map<string, Project>();
  private running = new Map<string, Running>();
  settings!: AppSettings;
  private skillLibrary!: Library;

  constructor(private host: Host) { useBrand(host.brandDir); }

  async init() {
    const saved = await readJson<Partial<AppSettings>>(this.settingsFile()).catch(() => null);
    const base: AppSettings = { projectsRoot: path.join(this.host.documentsDir, 'VistaFlix Screenwriter'), provider: defaultProvider(), defaultSpendLimit: 40, backupsToKeep: 10, theme: 'light' };
    this.settings = { ...base, ...saved, provider: { ...base.provider, ...saved?.provider } };
    await fs.mkdir(this.settings.projectsRoot, { recursive: true }).catch(() => undefined);
    this.skillLibrary = await Library.open(this.host.dataDir);
  }

  private settingsFile() { return path.join(this.host.dataDir, 'settings.json'); }

  // ---------- Settings ----------

  async getSettings() {
    return { settings: this.settings, hasKey: !!(await this.host.keys.get()), canStoreKey: this.host.keys.available(), models: CLAUDE_MODELS };
  }

  async saveSettings(s: AppSettings) {
    providerHost(s.provider);
    if (!s.provider.model.trim()) throw new UserError('Enter a model name.');
    if (!(s.provider.contextTokens >= 8000)) throw new UserError('The context size must be at least 8,000 tokens.');
    if (!(s.provider.maxOutputTokens >= 1000)) throw new UserError('The output limit must be at least 1,000 tokens.');
    const url = new URL(s.provider.baseUrl);
    if (url.protocol === 'http:' && !isLocal(s.provider)) throw new UserError('Use an https address, so that your key and the book are encrypted on the way.', 'Plain http is allowed only for a model running on this computer.');
    if (providerHost(s.provider) !== providerHost(this.settings.provider)) await this.host.keys.clear();
    await fs.mkdir(s.projectsRoot, { recursive: true }).catch(() => { throw new UserError('That projects folder could not be created.', 'Choose a folder you can write to.'); });
    this.settings = s;
    await writeJson(this.settingsFile(), s);
    return this.getSettings();
  }

  async setKey(key: string) {
    if (!key.trim()) throw new UserError('Paste your API key first.');
    await this.host.keys.set(key.trim());
  }
  clearKey() { return this.host.keys.clear(); }

  async testConnection(): Promise<string> {
    return createProvider(this.settings.provider, await this.host.keys.get()).test();
  }

  // ---------- Library ----------

  async library(): Promise<LibraryItem[]> {
    const root = this.settings.projectsRoot;
    const out: LibraryItem[] = [];
    for (const e of await fs.readdir(root, { withFileTypes: true }).catch(() => [])) {
      const dir = path.join(root, e.name);
      if (!e.isDirectory() || !(await exists(path.join(dir, 'project.json')))) continue;
      const loaded = [...this.open.values()].find((p) => p.dir === dir);
      try {
        out.push((loaded ?? (await this.load(dir))).libraryItem());
      } catch (err) {
        out.push({ id: dir, name: e.name, title: '', author: '', updatedAt: (await fs.stat(dir)).mtime.toISOString(), headline: 'Cannot be opened', complete: false, dir, stages: [], broken: (err as Error).message });
      }
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  private async load(dir: string): Promise<Project> {
    const p = await Project.open(dir);
    // A folder copied by hand would share an id; give the copy its own so the two never mix.
    const twin = this.open.get(p.meta.id);
    if (twin && twin.dir !== dir) {
      p.meta.id = randomUUID();
      await p.save('meta');
    }
    this.attach(p);
    return p;
  }

  private attach(p: Project) {
    p.onChange = () => this.host.changed(p.meta.id);
    this.open.set(p.meta.id, p);
  }

  async createProject(name: string): Promise<string> {
    const p = await Project.create(this.settings.projectsRoot, name, this.settings.defaultSpendLimit);
    this.attach(p);
    return p.meta.id;
  }

  async openExample(): Promise<string> {
    if (!(await exists(this.host.exampleZip))) throw new UserError('The example project is missing from this installation.', 'Install the app again.');
    const p = await Project.restoreCopy(this.host.exampleZip, this.settings.projectsRoot);
    p.meta.name = 'Example: Owl Creek Bridge';
    await p.save('meta');
    this.attach(p);
    return p.meta.id;
  }

  /** Opens a project file made on this or another computer, as a new project. */
  async openProjectFile(file: string): Promise<string> {
    const p = await Project.restoreCopy(String(file), this.settings.projectsRoot, '');
    // Whoever opens it decides afresh whether its text may be sent anywhere.
    delete p.meta.consent;
    if (p.job) p.job = null;
    p.requests.open = [];
    await p.save('meta', 'job', 'requests');
    this.attach(p);
    return p.meta.id;
  }

  project(id: string): Project {
    const p = this.open.get(id);
    if (!p) throw new UserError('That project is not open.');
    return p;
  }

  /** For changes made by hand. They wait while a job is writing to the same project. */
  private edit(id: string): Project {
    const p = this.project(id);
    if (this.running.has(id)) throw new UserError('This project is busy.', 'Pause or stop the running job, then make your change.');
    return p;
  }

  snapshot(id: string): ProjectSnapshot {
    const p = this.project(id);
    return p.snapshot(this.settings.provider, this.skillLibrary, noResearch({ project: p, provider: { web: this.settings.provider.kind === 'anthropic' } as Ctx['provider'] }));
  }

  async renameProject(id: string, name: string) {
    const p = this.edit(id);
    p.meta.name = name.trim() || p.meta.name;
    await p.save('meta');
  }
  async setSpendLimit(id: string, usd: number) {
    const p = this.project(id);
    if (!(usd >= 0)) throw new UserError('Enter an amount of zero or more. Zero means no limit.');
    p.meta.spendLimit = usd;
    await p.save('meta');
  }
  /** The window moves the folder to the Recycle Bin, then calls this. */
  async forget(id: string): Promise<void> {
    if (this.running.has(id)) throw new UserError('This project is busy.', 'Stop the running job first.');
    this.open.delete(id);
  }

  // ---------- Source ----------

  chapter(id: string, chapterId: string): Paragraph[] {
    return this.project(id).book?.chapters.find((c) => c.id === chapterId)?.paragraphs ?? [];
  }
  paragraphs(id: string, from: string, to: string) { return this.project(id).range(from, to); }
  search(id: string, q: string): Paragraph[] {
    return this.project(id).search(q, 30);
  }

  private async sourceChanged(p: Project, pids: string[], what: string) {
    if (p.records.units.some((u) => u.readAt)) p.flagImpact({ pids }, what);
    await p.save('flags');
    await recheck(p);
  }
  async editParagraph(id: string, pid: string, text: string) {
    const p = this.edit(id);
    const hit = p.paragraph(pid);
    if (!hit) throw new UserError('That paragraph was not found.');
    if (!text.trim()) throw new UserError('A paragraph cannot be empty.', 'Leave it out of the reading instead.');
    if (text.trim() === hit.p.text) return;
    hit.p.original ??= hit.p.text;
    hit.p.text = text.trim();
    if (hit.p.ocr) hit.p.ocr = { confidence: 100, uncertain: [] };
    await this.sourceChanged(p, [pid], `The source text of ${pid} was corrected.`);
  }
  async setIncluded(id: string, target: string, include: boolean) {
    const p = this.edit(id);
    const ch = p.book?.chapters.find((c) => c.id === target);
    if (ch) {
      ch.excluded = !include;
      if (include) delete ch.excludeReason;
      else ch.excludeReason = LEFT_OUT;
      await this.sourceChanged(p, ch.paragraphs.map((x) => x.id), `"${ch.title}" was ${include ? 'added to' : 'left out of'} the story text.`);
      return;
    }
    const hit = p.paragraph(target);
    if (!hit) throw new UserError('That passage was not found.');
    hit.p.excluded = !include;
    await this.sourceChanged(p, [target], `${target} was ${include ? 'added to' : 'left out of'} the story text.`);
  }
  async setBookDetails(id: string, d: { title: string; author: string }) {
    const p = this.edit(id);
    if (!p.book) return;
    p.book.title = d.title.trim() || p.book.title;
    p.book.author = d.author.trim();
    await p.save('book');
  }
  async renameChapter(id: string, chapterId: string, title: string) {
    const p = this.edit(id);
    const ch = p.book?.chapters.find((c) => c.id === chapterId);
    if (ch && title.trim()) ch.title = title.trim();
    await recheck(p);
  }
  async resolveIssue(id: string, issueId: string, note: string | null) {
    const p = this.edit(id);
    const i = p.issues.find((x) => x.id === issueId);
    if (!i) return;
    if (note === null) delete i.resolution;
    else {
      if (i.severity === 'blocking' && !note.trim()) throw new UserError('Say why this is acceptable.', 'The note goes into the report of outstanding issues.');
      i.resolution = { action: 'accepted', note: note.trim(), at: now() };
    }
    await p.save('issues');
  }

  // ---------- Interpretations and bible ----------

  async decideInterpretation(id: string, iid: string, d: { reading: string; basis: Basis; note: string }) {
    const p = this.edit(id);
    if (!d.reading.trim()) throw new UserError('Write the reading you want to use.');
    const hit = reviseInterpretation(p, iid, { reading: d.reading.trim(), basis: d.basis, reason: d.note.trim() || 'Decided by you' }, 'user');
    await p.save('records', 'flags');
    return hit;
  }
  async saveEntry(id: string, e: BibleEntry): Promise<string[]> {
    const p = this.edit(id);
    if (!p.bible) throw new UserError('Build the story bible first.');
    if (!e.title.trim()) throw new UserError('Give the entry a title.');
    if (!BIBLE_SECTIONS.some((s) => s.key === e.section)) throw new UserError('Choose a section.');
    e.refs = e.refs.map((r) => p.checkRef(r));
    const at = p.bible.entries.findIndex((x) => x.id === e.id);
    let hit: string[] = [];
    if (at < 0) p.bible.entries.push({ ...e, id: p.nextId('E'), origin: 'user', editedByUser: true });
    else {
      const old = p.bible.entries[at];
      const content = (x: BibleEntry) => JSON.stringify([x.section, x.title, x.summary, x.details, x.basis, x.refs.map((r) => [r.pid, r.quote]), x.importance]);
      const edited = content(old) !== content(e);
      p.bible.entries[at] = { ...e, origin: old.origin, editedByUser: old.editedByUser || edited, history: [...(old.history ?? []), ...(edited ? [{ at: now(), by: 'user' as const, note: 'Changed by you.', before: { title: old.title, summary: old.summary, details: old.details, ...(old.kind ? { kind: old.kind } : {}) } }] : [])] };
      const film = JSON.stringify(old.filmChange?.approved ? old.filmChange.text : '') !== JSON.stringify(e.filmChange?.approved ? e.filmChange.text : '');
      if (edited || film) hit = p.flagImpact({ entryIds: [e.id] }, `"${e.title}" changed in the story bible.`);
    }
    await p.save('bible', 'flags');
    return hit;
  }
  async deleteEntry(id: string, eid: string) {
    const p = this.edit(id);
    const e = p.bible?.entries.find((x) => x.id === eid);
    if (!p.bible || !e) return;
    p.flagImpact({ entryIds: [eid] }, `"${e.title}" was removed from the story bible.`);
    p.bible.entries = p.bible.entries.filter((x) => x.id !== eid);
    if (p.plan) for (const s of [...p.plan.scenes, ...p.plan.omissions]) s.serves = s.serves.filter((x) => x !== eid);
    await p.save('bible', 'plan', 'flags');
  }
  /** Keeps an entry as it is, or lets the agents change it again. */
  async lockEntry(id: string, eid: string, locked: boolean) {
    const p = this.edit(id);
    const e = p.bible?.entries.find((x) => x.id === eid);
    if (!e) throw new UserError('That entry was not found.');
    e.locked = locked;
    e.history = [...(e.history ?? []), { at: now(), by: 'user', note: locked ? 'Locked by you.' : 'Unlocked by you.' }];
    await p.save('bible');
  }

  // ---------- What the agents approve ----------

  private artifact(k: ArtifactKey) {
    const A = ADAPTERS[k];
    if (!A) throw new UserError('That part of the project was not found.');
    return A;
  }
  /** The user takes something as it stands, without the agents' agreement. It is recorded as theirs, never as the agents'. */
  async accept(id: string, k: ArtifactKey, note = '', purpose: OverridePurpose = 'final') {
    if (!['final', 'inspect'].includes(purpose)) throw new UserError('Say whether this is your decision, or only to look at the later stages.');
    const p = this.edit(id);
    const A = this.artifact(k);
    if (!A.exists(p)) throw new UserError(`There is no ${ARTIFACT_LABEL[k].toLowerCase()} yet.`);
    if (councilOf(p, A).approved) return;
    const held = A.blocked?.(p) ?? [];
    if (held.length) throw new UserError(held[0]);
    const settled = { at: now(), by: 'user' as const, purpose, ...(note.trim() ? { note: note.trim() } : {}) };
    if (k === 'plan') {
      if (p.drafts.length) await p.backup('before plan approval', this.settings.backupsToKeep);
      await approvePlan(p, purpose);
    } else if (k === 'reading') p.records.settled = settled;
    else if (k === 'bible') Object.assign(p.bible!, { confirmedAt: settled.at, confirmedBy: 'user', team: undefined, votes: undefined, purpose });
    else if (k === 'design') p.design!.settled = settled;
    else if (k === 'guide') p.guide!.settled = { ...settled, screenplay: consensus(p).revision! };
    else p.handoffs.settled[k] = settled;
    if (purpose === 'inspect') {
      recordHandoff(p, k, 'inspect');
      // Nothing is decided by looking further: every question and objection stays open, and the agents still review it.
      await p.save('records', 'bible', 'design', 'guide', 'handoffs');
      return;
    }
    // What still stood in the way is answered by the user's own word, and stays on record.
    for (const q of p.agents.questions.filter((x) => x.stage === k && !x.answer)) q.answer = { at: now(), text: ACCEPTED, note: note.trim() };
    this.settleIssues(p, p.agents.issues.filter((i) => i.artifact === k && unsettled(i)).map((i) => i.id), `${TAKEN}${ARTIFACT_LABEL[k].toLowerCase()} as it stands.${note.trim() ? ` ${note.trim()}` : ''}`);
    recordHandoff(p, k, 'override');
    await p.save('records', 'bible', 'design', 'guide', 'agents', 'handoffs');
  }
  /** Has one point weighed again. The agents carry it out as the user's instruction the next time they work. */
  async reconsider(id: string, k: ArtifactKey, item: string, text: string) {
    const p = this.edit(id);
    const i = reconsider(p, this.artifact(k), item, text);
    await p.save('agents');
    return i;
  }

  // ---------- Brief and plan ----------

  /** What the user fills in is theirs. Fields left empty are for the agents to recommend. */
  async saveBrief(id: string, b: Brief) {
    const p = this.edit(id);
    const set = (b.locked ?? []).filter((k) => BRIEF_FIELDS.some((f) => f.key === k));
    if (set.includes('runtime') && !(b.runtime >= 1 && b.runtime <= 400)) throw new UserError('Enter a target runtime between 1 and 400 minutes.');
    for (const k of set) if (k !== 'runtime' && !String(b[k] ?? '').trim()) throw new UserError(`Fill in ${BRIEF_FIELDS.find((f) => f.key === k)!.label.toLowerCase()}, or let the agents recommend it.`);
    p.brief = { ...b, runtime: b.runtime >= 1 && b.runtime <= 400 ? b.runtime : 0, locked: set, ...(p.brief?.recommendation ? { recommendation: p.brief.recommendation } : {}), confirmedAt: now() };
    await p.save('brief');
  }
  private item(p: Project, itemId: string): PlanItem {
    const x = [...(p.plan?.scenes ?? []), ...(p.plan?.omissions ?? [])].find((s) => s.id === itemId);
    if (!x) throw new UserError('That item is not in the plan.');
    return x;
  }
  async savePlanItem(id: string, itemId: string, d: Partial<PlanItem>) {
    const p = this.edit(id);
    const x = this.item(p, itemId);
    const keys = ['heading', 'whatHappens', 'dramaticPurpose', 'emotionalPurpose', 'experience', 'innerToOuter', 'design', 'explanation', 'gained', 'cost', 'characters', 'minutes', 'serves', 'note', 'treatment', 'bookScenes'] as const;
    const before = itemHash(x);
    for (const k of keys) if (d[k] !== undefined) Object.assign(x, { [k]: d[k] });
    if (!x.heading.trim()) throw new UserError('The scene needs a heading.');
    if (!(x.minutes >= 0)) throw new UserError('Enter the length in minutes.');
    if (itemHash(x) !== before) {
      Object.assign(x, { byUser: true, decision: 'approved', decidedBy: 'user' });
      x.history = [...(x.history ?? []), { at: now(), by: 'user', note: 'Changed by you.' }];
    }
    await p.save('plan');
  }
  /** Approving settles an item. Turning it down has the agents replace it. Taking the decision back leaves it to them. */
  async decide(id: string, itemIds: string[], decision: PlanItem['decision'], note = '') {
    const p = this.edit(id);
    for (const i of itemIds) {
      const x = this.item(p, i);
      x.decision = decision;
      if (decision === 'pending') { delete x.decidedBy; delete x.byUser; } else x.decidedBy = 'user';
      delete x.viaOverride;
      if (decision === 'rejected') { delete x.locked; delete x.byUser; if (note.trim()) x.note = note.trim(); }
      x.history = [...(x.history ?? []), { at: now(), by: 'user', note: { approved: 'Approved by you.', rejected: `Turned down by you.${note.trim() ? ` ${note.trim()}` : ''}`, pending: 'Left to the agents again.' }[decision] }];
    }
    await p.save('plan');
  }
  async lockItem(id: string, itemId: string, locked: boolean) {
    const p = this.edit(id);
    const x = this.item(p, itemId);
    if (locked) x.locked = true; else delete x.locked;
    x.history = [...(x.history ?? []), { at: now(), by: 'user', note: locked ? 'Locked by you.' : 'Unlocked by you.' }];
    await p.save('plan');
  }
  /** The user's own decision on a craft technique, or a lock on the agents'. Without a decision it goes back to the agents. */
  async setTechnique(id: string, key: TechniqueKey, d: { decision?: Technique['decision']; finding?: string; locked?: boolean; release?: boolean }) {
    const p = this.edit(id);
    // Until there is a beat sheet, the techniques stand in the outline.
    const where = p.plan?.techniques?.length ? 'plan' : 'outline';
    const t = (where === 'plan' ? p.plan?.techniques : p.handoffs.outline?.techniques)?.find((x) => x.key === key);
    if (!t) throw new UserError('That technique has not been weighed yet.', 'The agents weigh all four when they plan the film.');
    if (d.release) { delete t.byUser; delete t.locked; delete t.madeFrom; }
    if (d.locked !== undefined) { if (d.locked) t.locked = true; else delete t.locked; }
    if (d.decision) {
      if (!d.finding?.trim()) throw new UserError('Say what the film should do.');
      Object.assign(t, { decision: d.decision, finding: d.finding.trim(), byUser: true }, d.decision === 'decline' ? { mergers: [], inventions: [] } : {});
    }
    t.history.push({ at: now(), by: 'user', note: d.release ? 'Left to the agents again.' : d.decision ? 'Decided by you.' : d.locked ? 'Locked by you.' : 'Unlocked by you.' });
    // The plan has to follow the decision, so the agents take it up as an instruction.
    if (d.decision) reconsider(p, ADAPTERS[where], where === 'plan' ? 'SHAPE' : 'SO-spine', `The user decided about ${TECHNIQUES.find((x) => x.key === key)!.label.toLowerCase()}: ${t.finding} Bring the ${where} into line with it. If it already is, change nothing.`);
    await p.save('plan', 'handoffs', 'agents');
  }
  /**
   * The user's own word on one point of the documents the experts hand on: a point of the mandate or the outline, a
   * decision of the register, an entry of the lookbook or a movement note. The agents review what follows from it.
   */
  async saveHandoffItem(id: string, item: string, d: { text?: string; lens?: string; kind?: DecisionKind; locked?: boolean; release?: boolean; note?: Partial<Pick<MovementNote, 'blocking' | 'entrances' | 'interactions' | 'choreography' | 'camera' | 'required' | 'optional'>> }) {
    const p = this.edit(id);
    const { mandate: m, outline: o } = p.handoffs;
    const say = (x: { history: DesignChange[] }, note: string) => x.history.push({ at: now(), by: 'user', note });
    const flag = (x: { locked?: boolean }) => { if (d.locked !== undefined) { if (d.locked) x.locked = true; else delete x.locked; } };
    const words = d.text?.trim();
    if (d.text !== undefined && !words) throw new UserError('Write what the film should do.');
    const did = words || d.kind || d.lens || d.note ? 'Changed by you.' : d.release ? 'Left to the agents again.' : d.locked ? 'Locked by you.' : 'Unlocked by you.';
    const point = [...(m?.points ?? []), ...(o?.points ?? [])].find((x) => x.id === item);
    const choice = o?.decisions.find((x) => x.id === item);
    if (point) {
      if (d.lens !== undefined && point.id === 'CM-lens') {
        const bad = lensFaults(p, d.lens);
        if (bad.length) throw new UserError(bad[0]);
        m!.lens = d.lens.trim();
      }
      if (words || d.lens) { Object.assign(point, { byUser: true }); if (words && words !== point.text) Object.assign(point, { text: words, origin: 'choice', refs: [] }); }
      if (d.release) { delete point.byUser; delete point.locked; }
      flag(point);
      say(point, did);
    } else if (choice) {
      if (d.kind && !(d.kind in KIND_OF_DECISION)) throw new UserError('Choose one of the kinds of decision.');
      if (words) choice.what = words;
      if (d.kind) choice.kind = d.kind;
      if (words || d.kind) choice.byUser = true;
      if (d.release) { delete choice.byUser; delete choice.locked; }
      flag(choice);
      say(choice, did);
      if ((words || d.kind) && p.plan) {
        reconsider(p, ADAPTERS.plan, 'SHAPE', `The user decided about "${choice.title}" (${choice.bookScenes.join(', ')}): ${KIND_OF_DECISION[choice.kind].toLowerCase()}. ${choice.what} Bring the plan into line with it. If it already is, change nothing.`);
      }
    } else {
      const look = p.design?.lookbook?.find((x) => x.id === item);
      const move = p.design?.movement?.find((x) => x.id === item);
      if (!look && !move) throw new UserError('That item was not found.');
      if (look) { if (words) Object.assign(look, { text: words, origin: 'choice', refs: [], locked: true }); flag(look); say(look, did); }
      if (move) {
        if (d.note) {
          const next = { ...move, ...d.note };
          const bad = movementFaults(p, next);
          if (bad.length) throw new UserError('This note cannot be saved yet.', bad.join(' '));
          Object.assign(move, d.note, { locked: true });
        }
        flag(move);
        say(move, did);
      }
      return p.save('design');
    }
    await p.save('handoffs', 'agents');
  }
  async moveScene(id: string, itemId: string, to: number) {
    const p = this.edit(id);
    const list = p.plan!.scenes;
    const x = this.item(p, itemId);
    const from = list.indexOf(x);
    if (from < 0) return;
    list.splice(from, 1);
    const at = Math.max(0, Math.min(list.length, to));
    list.splice(at, 0, x);
    // A scene joins the sequence it lands in.
    x.sequence = (list[at - 1] ?? list[at + 1])?.sequence ?? x.sequence;
    p.plan!.orderByUser = true;
    await p.save('plan');
  }
  async releaseOrder(id: string) {
    const p = this.edit(id);
    if (p.plan) delete p.plan.orderByUser;
    await p.save('plan');
  }
  async addScene(id: string, after: string | null): Promise<string> {
    const p = this.edit(id);
    if (!p.plan) throw new UserError('Make a plan first.');
    const at = after ? p.plan.scenes.findIndex((s) => s.id === after) + 1 : 0;
    const x: PlanItem = {
      id: p.nextId('SC'), treatment: 'new', sequence: (p.plan.scenes[at - 1] ?? p.plan.scenes[0])?.sequence ?? 'Q1', heading: 'INT. NEW SCENE - DAY', whatHappens: '', bookScenes: [], refs: [],
      dramaticPurpose: '', emotionalPurpose: '', explanation: 'Added by you.', innerToOuter: '', cost: '', consequences: { continuity: '', pacing: '', character: '', payoffs: '' }, characters: [], serves: [],
      minutes: 1, major: false, alternatives: [], decision: 'pending', note: '',
    };
    p.plan.scenes.splice(at, 0, x);
    await p.save('plan');
    return x.id;
  }
  async removeScene(id: string, itemId: string, reason: string) {
    const p = this.edit(id);
    const x = this.item(p, itemId);
    const plan = p.plan!;
    if (x.treatment === 'omitted') {
      plan.omissions = plan.omissions.filter((s) => s !== x);
    } else {
      plan.scenes = plan.scenes.filter((s) => s !== x);
      const elsewhere = new Set([...plan.scenes, ...plan.omissions].flatMap((s) => s.bookScenes));
      const lost = x.bookScenes.filter((b) => !elsewhere.has(b));
      // The book material is recorded as left out, so nothing disappears unexplained.
      if (lost.length) {
        plan.omissions.push({ ...x, id: p.nextId('OM'), treatment: 'omitted', bookScenes: lost, minutes: 0, major: false, alternatives: [], decision: 'approved', explanation: reason.trim() || 'Removed by you.', note: `Was ${x.id}` });
      }
    }
    await p.save('plan');
  }
  async waive(id: string, entryId: string, note: string | null) {
    const p = this.edit(id);
    if (!p.plan) return;
    p.plan.waivers = p.plan.waivers.filter((w) => w.entryId !== entryId);
    if (note !== null) {
      if (!note.trim()) throw new UserError('Say why the film can do without it.');
      p.plan.waivers.push({ entryId, note: note.trim() });
    }
    await p.save('plan');
  }
  // ---------- Character design and wardrobe ----------

  private person(p: Project, cid: string): CharacterDesign {
    const c = p.design?.characters.find((x) => x.id === cid);
    if (!c) throw new UserError('That character has no design yet.');
    return c;
  }
  /** Sets one feature. It is a choice for the film unless the user points to the passage that supports it. */
  async saveFeature(id: string, cid: string, d: Pick<DesignDetail, 'feature' | 'value' | 'why'> & Partial<Pick<DesignDetail, 'origin' | 'refs'>>) {
    const p = this.edit(id);
    const c = this.person(p, cid);
    if (!FEATURES.includes(d.feature)) throw new UserError('Choose a feature from the list.');
    if (!d.value.trim()) throw new UserError('Describe the feature.');
    const refs = (d.refs ?? []).map((r) => p.checkRef(r));
    if (d.origin && d.origin !== 'choice' && !refs.some((r) => r.verified)) throw new UserError('Those words are not in that paragraph of the book.', 'Quote the passage exactly, or mark it as a choice for the film.');
    const next: DesignDetail = { feature: d.feature, value: d.value.trim(), why: d.why.trim() || 'Chosen by you.', origin: d.origin ?? 'choice', refs, locked: true };
    c.film = [...c.film.filter((x) => x.feature !== d.feature), next].sort((x, y) => FEATURES.indexOf(x.feature) - FEATURES.indexOf(y.feature));
    c.byUser = true;
    c.history.push({ at: now(), by: 'user', note: `${d.feature} set by you.` });
    await p.save('design');
  }
  async lockFeature(id: string, cid: string, feature: string, locked: boolean) {
    const p = this.edit(id);
    const c = this.person(p, cid);
    const f = c.film.find((x) => x.feature === feature);
    if (!f) throw new UserError('That feature was not found.');
    if (locked) f.locked = true; else delete f.locked;
    c.history.push({ at: now(), by: 'user', note: `${feature} ${locked ? 'locked' : 'unlocked'} by you.` });
    await p.save('design');
  }
  /** Turns a proposal down. It is remembered, so it is not made again, and the agents propose something else. */
  async rejectFeature(id: string, cid: string, feature: string, why: string) {
    const p = this.edit(id);
    const c = this.person(p, cid);
    const f = c.film.find((x) => x.feature === feature);
    if (!f) throw new UserError('That feature was not found.');
    delete f.locked;
    c.rejected.push({ feature, value: f.value, why: why.trim(), at: now() });
    c.history.push({ at: now(), by: 'user', note: `${feature} turned down by you.${why.trim() ? ` ${why.trim()}` : ''}` });
    reconsider(p, ADAPTERS.design, cid, `The user turned down ${feature.toLowerCase()} "${f.value}" for ${c.name}.${why.trim() ? ` ${why.trim()}` : ''} Propose something else.`);
    await p.save('design', 'agents');
  }
  async saveOutfit(id: string, o: Outfit): Promise<string> {
    const p = this.edit(id);
    const c = this.person(p, o.character);
    const x = { ...o, character: c.name, name: o.name.trim(), garments: o.garments.filter((g) => g.piece.trim()), why: o.why.trim() || 'Chosen by you.' };
    if (!x.name) throw new UserError('Give the outfit a name.');
    const bad = outfitFaults(p, x);
    if (bad.length) throw new UserError('This outfit cannot be saved yet.', bad.join(' '));
    const old = p.design!.outfits.find((y) => y.id === o.id);
    if (old) delete old.locked;
    const oid = storeOutfit(p, x, old?.id ?? '', old ? 'Changed by you.' : 'Added by you.');
    const next = p.design!.outfits.find((y) => y.id === oid)!;
    next.locked = true;
    next.history.at(-1)!.by = 'user';
    await p.save('design');
    return oid;
  }
  async lockOutfit(id: string, oid: string, locked: boolean) {
    const p = this.edit(id);
    const o = p.design?.outfits.find((x) => x.id === oid);
    if (!o) throw new UserError('That outfit was not found.');
    if (locked) o.locked = true; else delete o.locked;
    o.history.push({ at: now(), by: 'user', note: locked ? 'Locked by you.' : 'Unlocked by you.' });
    await p.save('design');
  }
  /** Sets how someone looks in a scene. Returns what no longer fits around it. The record is the user's, so it is kept all the same. */
  async saveLook(id: string, lid: string, d: Partial<SceneLook>): Promise<string[]> {
    const p = this.edit(id);
    const l = p.design?.looks.find((x) => x.id === lid);
    if (!l) throw new UserError('That wardrobe record was not found.');
    if (d.outfit && !p.design!.outfits.some((o) => o.id === d.outfit && o.character === l.character)) throw new UserError('That outfit belongs to someone else.');
    if (d.day !== undefined && !(Number.isInteger(d.day) && d.day >= 1)) throw new UserError('The story day is a whole number from 1.');
    const had = new Set(followLooks(p, p.design!.looks, p.design!.outfits).map((x) => x.text));
    for (const k of ['outfit', 'day', 'strand', 'time', 'weather', 'activity', 'entering', 'leaving', 'cleared', 'hair', 'carries', 'changes', 'reason'] as const) if (d[k] !== undefined) Object.assign(l, { [k]: d[k] });
    l.locked = true;
    await p.save('design');
    return followLooks(p, p.design!.looks, p.design!.outfits).map((x) => x.text).filter((t) => !had.has(t));
  }
  async lockLook(id: string, lid: string, locked: boolean) {
    const p = this.edit(id);
    const l = p.design?.looks.find((x) => x.id === lid);
    if (!l) throw new UserError('That wardrobe record was not found.');
    if (locked) l.locked = true; else delete l.locked;
    await p.save('design');
  }

  // ---------- Editor Guide ----------

  private section(p: Project, sid: string) {
    const s = p.guide?.sections.find((x) => x.id === sid);
    if (!s) throw new UserError('That part of the Editor Guide was not found.');
    return s;
  }
  /** Saves the user's wording. What people say is copied from the screenplay again, so it cannot drift. Returns what to look at. */
  async saveGuide(id: string, sid: string, x: GuideFields): Promise<string[]> {
    const p = this.edit(id);
    const s = this.section(p, sid);
    if (!x.goal.trim()) throw new UserError('The scene goal cannot be empty.');
    const clean: GuideFields = {
      goal: x.goal, show: x.show.filter((y) => y.text.trim()), actions: x.actions.filter((y) => y.text.trim()), delivery: x.delivery.filter((y) => y.text.trim()), sound: x.sound.filter((y) => y.what.trim()), editing: x.editing.filter((y) => y.trim()), continuity: x.continuity.filter((y) => y.note.trim()),
    };
    const next = storeSection(p, s.scene, clean, 'user', 'Changed by you.');
    Object.assign(next, { byUser: true, locked: true });
    await p.save('guide');
    return guideProblems(p, s.scene, fieldsOf(next));
  }
  async lockGuide(id: string, sid: string, locked: boolean) {
    const p = this.edit(id);
    const s = this.section(p, sid);
    if (locked) s.locked = true; else { delete s.locked; delete s.byUser; }
    s.history.push({ at: now(), by: 'user', note: locked ? 'Locked by you.' : 'Left to the agents again.' });
    await p.save('guide');
  }

  // ---------- Screenplay and review ----------

  async saveScene(id: string, sceneId: string, elements: ScriptElement[], reason: string) {
    const p = this.edit(id);
    const clean = elements.map((e) => ({ type: e.type, text: e.text.trim() })).filter((e) => e.text);
    const bad = elementProblems(clean);
    if (bad.length) throw new UserError('This scene is not in valid screenplay form yet.', bad.join(' '));
    addVersion(p, sceneId, 'user', clean, reason.trim() || 'Edited by hand');
    await p.save('drafts');
  }
  async restoreVersion(id: string, sceneId: string, v: number) {
    const p = this.edit(id);
    const old = p.drafts.find((d) => d.sceneId === sceneId)?.versions.find((x) => x.v === v);
    if (!old) throw new UserError('That version was not found.');
    addVersion(p, sceneId, 'restore', structuredClone(old.elements), `Restored version ${v}`);
    await p.save('drafts');
  }
  /** The user has checked that a scene still fits after something upstream changed. */
  async confirmScene(id: string, sceneId: string, note: string) {
    const p = this.edit(id);
    const d = p.drafts.find((x) => x.sceneId === sceneId);
    const plan = p.approvedPlan?.scenes.find((s) => s.id === sceneId);
    clearFlags(p, sceneId, note.trim() || 'Checked by you');
    if (d && plan) d.versions.find((v) => v.v === d.current)!.planHash = itemHash(plan);
    await p.save('drafts', 'flags');
  }
  async setFinding(id: string, fid: string, status: 'open' | 'dismissed', note: string) {
    const p = this.edit(id);
    const f = p.review.findings.find((x) => x.id === fid);
    if (!f) return;
    if (status === 'dismissed' && f.severity !== 'note' && f.severity !== 'minor' && !note.trim()) throw new UserError('Say why this finding can stand.', 'The note stays with the finding.');
    f.status = status;
    f.statusNote = note.trim();
    await p.save('review');
  }
  async acceptRevision(id: string, pid: string) { await acceptRevision(this.edit(id), pid); }
  async rejectRevision(id: string, pid: string, note = '') {
    const p = this.edit(id);
    const r = p.review.proposals.find((x) => x.id === pid);
    if (r) r.status = 'rejected';
    if (r?.agent && r.issues?.length) {
      const why = note.trim() || 'You prefer the scene as it is.';
      this.settleIssues(p, r.issues, `You turned down ${r.id}. ${why}`);
      p.agents.questions.push({ id: p.nextId('D'), stage: 'review', kind: 'change', question: `${r.id} proposed: ${r.scenes.map((s) => s.changeNote).join(' ')}`, why: r.instruction, raisedBy: [r.agent], scenes: r.scenes.map((s) => s.sceneId), refs: [], options: [], recommended: 0, issues: r.issues, at: r.at, earlier: [], answer: { at: now(), text: 'You turned it down. The scene stays as it is.', note: why } });
    }
    await p.save('review', 'agents');
  }

  // ---------- The six editorial agents ----------

  private settleIssues(p: Project, issues: string[], text: string, status: 'set-aside' | 'decided' = 'set-aside') {
    for (const i of p.agents.issues.filter((x) => issues.includes(x.id))) {
      const revision = (i.artifact ? presentOf(p, ADAPTERS[i.artifact])?.id ?? p.agents.artifactRevisions.findLast((v) => v.artifact === i.artifact)?.id : p.agents.revisions.at(-1)?.id) ?? '';
      if (status === 'set-aside') settle(i, status, 'user', revision, text);
      else { i.status = status; i.failed = 0; }
      i.confirmed = [];
      i.history.push({ at: now(), by: 'user', revision, kind: 'decision', text });
    }
  }
  /** Records the user's choice. It binds every agent from then on, and approvals given without it stop counting. */
  async answerQuestion(id: string, qid: string, text: string, note = '') {
    const p = this.edit(id);
    const q = p.agents.questions.find((x) => x.id === qid);
    if (!q) throw new UserError('That decision was not found.');
    if (!text.trim()) throw new UserError('Choose an option, or write your own.');
    if (q.answer) q.earlier.push(q.answer);
    q.answer = { at: now(), text: text.trim(), note: note.trim() };
    if (q.proposal) {
      const x = p.agents.proposals.find((y) => y.id === q.proposal);
      if (x) x.outcome = `You decided: ${q.answer.text}`;
    }
    if (q.section) {
      const s = p.guide?.sections.find((x) => x.id === q.section);
      if (s && q.answer.text === q.options[1]?.label) { storeSection(p, s.scene, fieldsOf(s), 'user', `${q.id}: you kept your text for the changed scene.`); }
      else if (s) { delete s.locked; delete s.byUser; if (q.answer.text !== q.options[0]?.label) reconsider(p, ADAPTERS.guide, s.id, q.answer.text); }
      await p.save('guide');
    }
    if (q.issues.length) this.settleIssues(p, q.issues, `${q.id}: ${q.answer.text}${q.answer.note ? ` ${q.answer.note}` : ''}`, q.leave !== undefined && q.answer.text === q.options[q.leave].label ? 'set-aside' : 'decided');
    await p.save('agents');
  }
  /** Leaves a problem as it is, on the user's authority. It stays on record and all six are asked again with that known. */
  async setIssueAside(id: string, iid: string, note: string) {
    const p = this.edit(id);
    const i = p.agents.issues.find((x) => x.id === iid);
    if (!i) throw new UserError('That issue was not found.');
    if (!note.trim()) throw new UserError('Say why this can stay as it is.', 'The agents are told your reason, and it goes into the report.');
    this.settleIssues(p, [iid], note.trim());
    p.agents.questions.push({ id: p.nextId('D'), stage: i.artifact ?? 'review', kind: 'creative', question: `${i.id} ${i.title}: ${i.problem}`, why: i.effect, raisedBy: [i.agent], scenes: i.scenes, ...(i.entries ? { entries: i.entries } : {}), refs: i.refs, options: [], recommended: 0, issues: [iid], at: now(), earlier: [], answer: { at: now(), text: 'Leave it as it is.', note: note.trim() } });
    await p.save('agents');
  }
  async setAgentLimits(id: string, l: AgentLimits) {
    const p = this.edit(id);
    if (!(Number.isInteger(l.maxRounds) && l.maxRounds >= 1 && l.maxRounds <= 10)) throw new UserError('Choose between 1 and 10 review rounds.');
    if (!(l.spend >= 0) || !(l.requests >= 0) || !(l.minutes >= 0) || !(l.research >= 0)) throw new UserError('Limits cannot be negative. Zero means no limit.');
    p.agents.limits = { maxRounds: l.maxRounds, spend: l.spend, requests: Math.round(l.requests), revisions: l.revisions === 'ask' ? 'ask' : 'automatic', minutes: Math.round(l.minutes), research: Math.round(l.research) };
    await p.save('agents');
  }
  /** Where the work should pause so the user can look first. Null lets it run through. */
  async setStopAfter(id: string, at: 'bible' | 'plan' | 'screenplay' | null) {
    const p = this.project(id);
    if (at && ['bible', 'plan', 'screenplay'].includes(at)) p.meta.stopAfter = at; else delete p.meta.stopAfter;
    await p.save('meta');
  }

  // ---------- Research and skills ----------

  async allowWeb(id: string, allowed: boolean) {
    const p = this.project(id);
    if (!p.meta.consent) throw new UserError('First agree to use the AI service for this project.');
    if (allowed) p.meta.consent.web = true; else delete p.meta.consent.web;
    await p.save('meta');
  }
  skills(): Skill[] { return this.skillLibrary.all(); }
  useSkill(sid: string, version: number) { return this.skillLibrary.use(sid, version); }
  async retireSkill(sid: string, version: number, why: string) { await this.skillLibrary.mark(sid, version, 'retired', why.trim() || 'Retired by you.'); }
  /** Takes up the library's present skills in a project. Finished work stays as it is and is not made again. */
  async applySkills(id: string) {
    const p = this.edit(id);
    pin(p, this.skillLibrary);
    await p.save('skills');
  }

  // ---------- Backups ----------

  async backup(id: string) { return path.basename(await this.edit(id).backup('manual', this.settings.backupsToKeep)); }
  backups(id: string) { return this.project(id).backups(); }
  async restoreBackup(id: string, name: string): Promise<string> {
    const dir = path.join(this.project(id).dir, 'backups');
    if (path.basename(name) !== name) throw new UserError('That is not a backup of this project.');
    const p = await Project.restoreCopy(path.join(dir, name), this.settings.projectsRoot);
    this.attach(p);
    return p.meta.id;
  }

  // ---------- Jobs ----------

  estimate(id: string, kind: JobKind, args: Record<string, unknown> = {}): Estimate { return estimate(this.project(id), this.settings.provider, kind, args); }

  async consent(id: string, web = false) {
    const p = this.project(id);
    p.meta.consent = { host: providerHost(this.settings.provider), at: now(), ...(web ? { web: true } : {}) };
    await p.save('meta');
  }

  async startJob(id: string, kind: JobKind, args: Record<string, unknown> = {}): Promise<void> {
    const p = this.project(id);
    if (this.running.has(id)) throw new UserError('A job is already running in this project.', 'Wait for it to finish, or stop it.');
    const ai = AI_JOBS.includes(kind) && !(kind === 'review' && (args.kinds as string[])?.every((k) => k === 'formatting'));
    const key = ai ? await this.host.keys.get() : null;
    const provider = ai ? createProvider(this.settings.provider, key) : null;
    if (ai && !isLocal(this.settings.provider) && p.meta.consent?.host !== providerHost(this.settings.provider)) {
      throw new UserError(`You have not yet agreed to send this book to ${providerHost(this.settings.provider)}.`, 'Start the job from its button and confirm what will be sent.');
    }
    const unsure = ai ? uncertain(p) : [];
    if (unsure.length) {
      throw new UserError(`"${unsure[0].label}" was cut off after it had been sent${unsure.length > 1 ? `, and so ${unsure.length === 2 ? 'was 1 other request' : `were ${unsure.length - 1} other requests`}` : ''}. It may already have been billed.`, 'Open Progress and recovery to see what is known, then choose Ask again. Nothing is sent a second time without your agreement.');
    }
    const resuming = p.job && p.job.kind === kind && ['paused', 'stopped', 'failed', 'interrupted'].includes(p.job.status) && JSON.stringify(p.job.args) === JSON.stringify(args);
    if (args.fresh && !resuming) this.askAfresh(p, kind, args);
    const job: Job = {
      id: randomUUID(), kind, title: TITLES[kind], status: 'running', operation: 'Starting', item: '', received: 0, done: 0, total: null, startedAt: resuming ? p.job!.startedAt : now(),
      elapsedMs: resuming ? p.job!.elapsedMs : 0, activeSince: Date.now(), log: resuming ? [...p.job!.log.slice(-60), { at: now(), level: 'info', text: 'Resumed. Finished steps are not repeated.' }] : [], args, sent: resuming ? p.job!.sent ?? 0 : 0, reused: resuming ? p.job!.reused ?? 0 : 0,
    };
    const abort = new AbortController();
    const run: Running = { job, abort, pause: false, done: Promise.resolve() };
    this.running.set(id, run);
    p.job = job;
    await p.save('job', 'agents');
    run.done = this.execute(p, run, provider);
  }

  /** Has the chosen steps, and no others, ask new questions instead of using their saved answers. */
  private askAfresh(p: Project, kind: JobKind, args: Record<string, unknown>) {
    const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
    const steps = {
      read: args.unit ? [`read:${args.unit}`] : [], study: list(args.steps).length ? list(args.steps) : AGENTS.map((a) => `study:${a.key}`), draft: list(args.only).map((x) => `draft:${x}`), rework: [`rework:${args.id}`],
      review: list(args.kinds).map((k) => `check:${k}`), agentReview: [`review:${args.agent}`], continuity: list(args.scenes).map((x) => `continuity:${x}`), agentRevise: ['agentRevise'],
      handoff: args.artifact === 'treatment' ? Object.keys(p.checkpoints).filter((x) => x.startsWith('treatment:')) : [String(args.artifact)], plan: ['plan'],
      bible: list(args.groups).map((x) => `bible:${x}`), council: [args.agent ? `council-${args.artifact}:${args.agent}` : `council-${args.artifact}`], guide: list(args.scenes).length ? ['guide'] : [],
    }[kind as string] ?? [];
    for (const s of steps.length ? steps : [kind]) redo(p, s);
    if (kind === 'study') {
      p.agents.redo = [...new Set([...(p.agents.redo ?? []), ...steps])];
      delete p.agents.studiedAt;
    }
    if (kind === 'crosscheck') for (const i of p.records.interpretations) delete i.checked;
  }

  /** The user has read what an interrupted request may have cost, and agrees to send it again. */
  async acceptRetry(id: string) {
    const p = this.edit(id);
    for (const r of uncertain(p)) r.cleared = now();
    await p.save('requests');
  }
  /** What had arrived of an answer when it was cut off. It is only for reading. */
  unfinished(id: string, request: string) { return readPartial(this.project(id), request); }
  /** Keeps an outdated result, on the user's word. */
  async keepStep(id: string, step: string) {
    const p = this.edit(id);
    if (!p.checkpoints[step]) throw new UserError('That step has no saved checkpoint.');
    keepStep(p, step);
    await p.save('checkpoints');
  }

  private async execute(p: Project, run: Running, provider: Ctx['provider'] | null) {
    const { job, abort } = run;
    const tell = () => this.host.jobChanged(p.meta.id, job);
    const progress: Progress = {
      step: (operation, item, done, total) => {
        Object.assign(job, { operation, item, done, total, received: 0 });
        tell();
        void p.save('job').catch(() => undefined);
      },
      agent: (key, step) => {
        job.agent = key;
        job.step = step ?? null;
        tell();
      },
      sent: () => { job.sent = (job.sent ?? 0) + 1; },
      reused: () => { job.reused = (job.reused ?? 0) + 1; },
      check: () => {
        if (abort.signal.aborted) throw new Halt('stopped');
        if (run.pause) throw new Halt('paused');
      },
      pulse: (n) => {
        if (n - job.received > 400) {
          job.received = n;
          tell();
        }
      },
      log: (text, level = 'info') => {
        job.log.push({ at: now(), level, text });
        tell();
      },
    };
    try {
      const outcome = await this.work(p, job, { project: p, provider: provider!, settings: structuredClone(this.settings.provider), signal: abort.signal, progress, library: this.skillLibrary, since: Date.now() });
      if (outcome) job.outcome = outcome;
      job.status = 'done';
      job.step = null;
      job.operation = { finished: 'Finished', waiting: 'Waiting for you', limit: 'Stopped at a limit', stopped: 'Stopped where you asked' }[job.outcome?.state ?? 'finished'];
    } catch (e) {
      const halted = e instanceof Halt ? e.how : abort.signal.aborted ? 'stopped' : null;
      if (halted) {
        job.status = halted;
        progress.log(halted === 'paused' ? 'Paused. Finished steps are saved.' : 'Stopped. Finished steps are saved.');
      } else {
        job.status = 'failed';
        const u = e instanceof UserError ? e : null;
        const code = (e as NodeJS.ErrnoException).code;
        job.error = u ? { message: u.message, help: u.help }
          : code === 'ENOSPC' ? { message: 'The disk is full.', help: 'Free some space, then resume.' }
          : code === 'EACCES' || code === 'EPERM' ? { message: 'A project file could not be written.', help: 'Close other programs that may be using the project folder, then resume.' }
          : { message: 'Something went wrong inside the app.', help: `Resume to try again. Details: ${(e as Error).message}` };
        progress.log(job.error.message, 'error');
      }
    }
    job.elapsedMs += Date.now() - (job.activeSince ?? Date.now());
    job.activeSince = null;
    // After a failure the card of the agent that was working shows it.
    if (job.status !== 'failed') job.agent = null;
    this.running.delete(p.meta.id);
    await p.save('job').catch(() => undefined);
    tell();
  }

  private async work(p: Project, job: Job, ctx: Ctx): Promise<Job['outcome'] | void> {
    const told = (status: string, artifact?: ArtifactKey): Job['outcome'] => { const r = p.agents.runs.filter((x) => x.artifact === artifact).at(-1)?.outcome; return status === 'approved' || !r ? undefined : { state: status === 'limit' ? 'limit' : 'waiting', ...r }; };
    const a = job.args;
    const strs = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
    // A resumed job does not do again what it had finished before it stopped.
    const since = (x?: { history: { at: string }[] }) => (x?.history.at(-1)?.at ?? '') > job.startedAt;
    switch (job.kind) {
      case 'prepare': return prepare(ctx);
      case 'guide': return makeGuide(ctx, strs(a.scenes).filter((x) => !since(p.guide?.sections.find((s) => s.scene === x))));
      case 'council': {
        const A = this.artifact(a.artifact as ArtifactKey);
        if (a.agent) return reviewOne(ctx, A, String(a.agent) as AgentKey);
        return told(await runCouncil(ctx, A, true), A.key);
      }
      case 'design':
        await designCast(ctx, strs(a.characters).filter((x) => !since(p.design?.characters.find((c) => c.id === x))));
        if (a.looks) for (const l of p.design?.looks ?? []) if (!l.locked && strs(a.looks).includes(l.scene) && !((p.checkpoints[`looks:${p.plan?.scenes.find((s) => s.id === l.scene)?.sequence}`]?.at ?? '') > job.startedAt)) l.madeFrom = '';
        if (p.plan) await mapLooks(ctx);
        // The lookbook and the movement notes describe finished scenes.
        if (a.package) { p.design!.lookbook ??= []; await buildPackage(ctx); } else if (packageGaps(p).length && consensus(p).approved) await buildPackage(ctx);
        return;
      case 'research': {
        const no = noResearch(ctx);
        if (no) throw new UserError('Nothing can be looked up now.', no);
        const r = await research(ctx, { question: String(a.question), evidence: String(a.evidence || 'A reliable source that answers it directly'), topic: (a.topic ?? 'language') as never, items: [] }, 'user');
        return r.status === 'answered' ? undefined : { state: 'finished', text: r.why ?? 'No reliable answer was found.', next: 'It is on record under Research and skills.' };
      }
      case 'ingest': return importBook(p, String(a.file), ctx.progress);
      case 'ocr': return ocrBook(p, ctx.progress);
      case 'read':
        // Once the passage has been read again, a resumed job goes on from there.
        await readBook(ctx, undefined, a.unit && !((p.checkpoints[`read:${a.unit}`]?.at ?? '') > job.startedAt) ? String(a.unit) : undefined);
        return crossCheck(ctx);
      case 'crosscheck': return crossCheck(ctx, !!a.fresh);
      case 'bible': return buildBible(ctx, strs(a.groups));
      case 'study': return studyBook(ctx);
      case 'agents': return told(await runPanel(ctx));
      case 'agentReview': return reviewByOne(ctx, String(a.agent) as AgentKey, !!a.fresh);
      case 'agentRevise': return reviseByAgent(ctx, { ...(a.issueId ? { issueId: String(a.issueId) } : {}), ...(a.agent ? { agent: String(a.agent) as AgentKey } : {}), scenes: strs(a.scenes), instruction: String(a.instruction ?? '') });
      case 'brief': return recommendBrief(ctx);
      case 'plan': return remake(ctx, 'plan', job.startedAt);
      case 'handoff': {
        const k = String(a.artifact);
        if (k !== 'mandate' && k !== 'outline' && k !== 'treatment') throw new UserError('That document cannot be made on its own.');
        return remake(ctx, k, job.startedAt);
      }
      case 'rework': return reworkItem(ctx, String(a.id), String(a.instruction), !!a.chosen);
      case 'draft': return draftScreenplay(ctx, a.only ? strs(a.only) : undefined);
      case 'review': return reviewScreenplay(ctx, (a.kinds ? strs(a.kinds) : REVIEWS.map((r) => r.key)) as ReviewKind[]);
      case 'revise': return proposeRevision(ctx, { ...(a.findingId ? { findingId: String(a.findingId) } : {}), scenes: strs(a.scenes), instruction: String(a.instruction ?? '') });
      case 'continuity': return refreshContinuity(ctx, strs(a.scenes));
      case 'export': {
        const r: ExportResult = await exportProject(p, a as unknown as ExportRequest, this.host.fontsDir, ctx.progress);
        await writeJson(path.join(p.dir, 'exports/latest.json'), r);
        return;
      }
    }
  }

  lastExport(id: string) { return readJson<ExportResult>(path.join(this.project(id).dir, 'exports/latest.json')).catch(() => null); }

  /** Takes effect when the request in progress has finished and been saved. */
  pauseJob(id: string) {
    const r = this.running.get(id);
    if (!r) return;
    r.pause = true;
    r.job.status = 'pausing';
    this.host.jobChanged(id, r.job);
  }
  /** Ends at once. The request in progress is dropped and may still be billed by the service. */
  stopJob(id: string) { this.running.get(id)?.abort.abort(); }

  async resumeJob(id: string) {
    const j = this.project(id).job;
    if (!j || !['paused', 'stopped', 'failed', 'interrupted'].includes(j.status)) throw new UserError('There is nothing to resume.');
    await this.startJob(id, j.kind, j.args);
  }
  async dismissJob(id: string) {
    const p = this.edit(id);
    p.job = null;
    await p.save('job');
  }
  busy() { return this.running.size > 0; }
  async settle(id: string) { await this.running.get(id)?.done; }
  async shutdown() {
    for (const r of this.running.values()) r.abort.abort();
    await Promise.all([...this.running.values()].map((r) => r.done));
  }
}
