import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import JSZip from 'jszip';
import type {
  AgentKey, AgentState, ArtifactKey, Council, Design, Guide, Handoffs, PinnedSkill, ResearchRecord, Bible, Book, Brief, Chapter, ImpactFlag, Job, LibraryItem, Paragraph, Plan, ProjectMeta, ProjectSnapshot, Records,
  Checkpoint, ProviderSettings, RequestLog, ReviewState, SceneDraft, SourceIssue, SourceRef, UsageEntry,
} from '../shared/types';
import { exists, readJson, removeFile, writeAtomic } from './files';
import { recovery } from './checkpoints';
import { reconcile } from './requests';
import { AGENTS } from '../shared/agents';
import { BRIEF_FIELDS, REVIEWS } from '../shared/labels';
import { ZIP_FOLDER, zipBrand } from './exports/brand';
import { needsDraft } from './pipeline/draft';
import { planBlockers, unpreserved } from './pipeline/plan';
import { unreadParagraphs } from './pipeline/read';
import { reviewIsCurrent } from './pipeline/review';
import { projectStatus } from './status';
import { consensus, emptyAgents, LIMITS } from './agents/state';
import { currentScript, scriptStats } from './screenplay/script';
import { ADAPTERS } from './agents/artifacts';
import { councilOf } from './agents/council';
import { staleEntries } from './pipeline/bible';
import { lookFaults, staleLooks } from './pipeline/design';
import { guideGrade, hardSentences, staleGuide } from './pipeline/guide';
import { emptyHandoffs, laterChanges } from './pipeline/handoffs';
import { continuitySheets, documentsCheck, packageGaps, wantsPackage } from './pipeline/package';
import { techniqueScenes } from './pipeline/techniques';
import { skillChanges, type Library } from './skills/library';
import { fold, now, pad, UserError, words } from './util';

export const emptyRecords = (): Records => ({
  units: [], scenes: [], interpretations: [], notes: [], knowledge: [], threads: [], facts: [], characters: [], summaries: [], unclear: [],
});
const emptyReview = (): ReviewState => ({ findings: [], runs: [], proposals: [] });

const FILES = {
  meta: 'project.json',
  book: 'source/book.json',
  issues: 'source/issues.json',
  records: 'analysis/records.json',
  bible: 'story/bible.json',
  brief: 'story/brief.json',
  handoffs: 'story/handoffs.json',
  plan: 'story/plan.json',
  design: 'story/design.json',
  skills: 'story/skills.json',
  research: 'research/records.json',
  approvedPlan: 'story/plan.approved.json',
  guide: 'screenplay/guide.json',
  drafts: 'screenplay/scenes.json',
  review: 'screenplay/review.json',
  flags: 'screenplay/flags.json',
  agents: 'agents/state.json',
  job: 'jobs/latest.json',
  requests: 'jobs/requests.json',
  checkpoints: 'jobs/checkpoints.json',
} as const;
/** Several files that belong together are written here first. If the app dies between them, opening finishes the job. */
const JOURNAL = 'jobs/journal.json';

type Parts = {
  meta: ProjectMeta; book: Book | null; issues: SourceIssue[]; records: Records; bible: Bible | null; brief: Brief | null;
  plan: Plan | null; approvedPlan: Plan | null; drafts: SceneDraft[]; review: ReviewState; flags: ImpactFlag[]; agents: AgentState; job: Job | null;
  requests: RequestLog; checkpoints: Record<string, Checkpoint>; design: Design | null; guide: Guide | null; skills: PinnedSkill[]; research: ResearchRecord[]; handoffs: Handoffs;
};
export type Part = keyof Parts;

/** One project is one folder. Nothing here reads or writes outside it. */
export const LEFT_OUT = 'Left out by you';

/** Says so when the user has chosen to work from part of the book. */
export function scopeNote(p: { book: Book | null }): string | undefined {
  const all = p.book?.chapters ?? [];
  const out = all.filter((c) => c.excluded && c.excludeReason === LEFT_OUT);
  if (!out.length) return undefined;
  const used = all.filter((c) => !c.excluded);
  const names = used.length <= 4 ? used.map((c) => `"${c.title}"`).join(', ') : `${used.length} sections`;
  return `This project covers only part of the book: ${names}. You left out ${out.length} other section${out.length === 1 ? '' : 's'}.`;
}

/**
 * Brings a project made by an earlier version up to the present records. Nothing is re-dated or re-attributed:
 * what the user confirmed stays theirs, and an approval by five stays an approval by five.
 */
function bringUp(p: Project) {
  for (const i of p.records.interpretations) if (i.question && !i.userDecision) { i.toSettle ??= i.question; delete i.question; }
  if (p.bible?.confirmedAt && !p.bible.confirmedBy) p.bible.confirmedBy = 'user';
  // A specialist that joined later has not studied the book yet. What the others found stays.
  if (p.agents.studiedAt && AGENTS.some((a) => !p.agents.studies.some((s) => s.agent === a.key))) delete p.agents.studiedAt;
  // Differences of judgment used to be put to the user. The plan now answers them, unless the user already has.
  for (const q of p.agents.questions.filter((x) => x.stage === 'study' && !x.answer)) {
    const x = p.agents.proposals.find((y) => y.id === q.proposal);
    if (x) x.status = 'contested';
  }
  p.agents.questions = p.agents.questions.filter((x) => x.stage !== 'study' || x.answer);
  if (p.brief?.confirmedAt && !p.brief.locked) p.brief.locked = BRIEF_FIELDS.map((f) => f.key).filter((k) => k !== 'look');
  reopenOverrides(p);
}

/**
 * Until 1.5 the app did not ask why something was accepted as it stands: as a decision, or only to look at the
 * later stages. Such an acceptance stays on record as the user's, and stops standing in for the reviews that never
 * took place. What it swept along, items nobody decided one by one and objections nobody answered, is open again.
 */
function reopenOverrides(p: Project) {
  const plan = p.plan?.approved;
  const old: Partial<Record<ArtifactKey, boolean>> = {
    reading: p.records.settled?.by === 'user' && !p.records.settled.purpose, bible: p.bible?.confirmedBy === 'user' && !!p.bible.confirmedAt && !p.bible.purpose, plan: !!plan && plan.by !== 'agents' && !plan.purpose,
    design: p.design?.settled?.by === 'user' && !p.design.settled.purpose, guide: p.guide?.settled?.by === 'user' && !p.guide.settled.purpose,
  };
  if (old.plan) for (const x of [...p.plan!.scenes, ...p.plan!.omissions, ...(p.approvedPlan ? [...p.approvedPlan.scenes, ...p.approvedPlan.omissions] : [])]) {
    // A line of its own in the history, a note or an edit shows that the user meant this very item.
    if (x.decision === 'approved' && x.decidedBy !== 'agents' && !x.byUser && !x.locked && !x.note.trim() && !x.history?.some((h) => h.by === 'user')) x.viaOverride = true;
  }
  for (const i of p.agents.issues) if (i.artifact && old[i.artifact] && i.status === 'set-aside' && i.resolution?.by === 'user' && /^You accepted the .* as it stands\./.test(i.resolution.text) && !i.resolution.text.replace(/^You accepted the .* as it stands\./, '').trim()) {
    i.status = 'open';
    delete i.resolution;
    i.history.push({ at: now(), by: 'app', revision: i.revision, kind: 'reopened', text: 'It was set aside only because the whole was accepted before the agents had finished. They look at it again.' });
  }
}

export class Project implements Parts {
  meta!: ProjectMeta;
  book: Book | null = null;
  issues: SourceIssue[] = [];
  records: Records = emptyRecords();
  bible: Bible | null = null;
  brief: Brief | null = null;
  plan: Plan | null = null;
  approvedPlan: Plan | null = null;
  drafts: SceneDraft[] = [];
  review: ReviewState = emptyReview();
  flags: ImpactFlag[] = [];
  agents: AgentState = emptyAgents();
  job: Job | null = null;
  requests: RequestLog = { open: [], saved: {} };
  checkpoints: Record<string, Checkpoint> = {};
  design: Design | null = null;
  guide: Guide | null = null;
  skills: PinnedSkill[] = [];
  research: ResearchRecord[] = [];
  handoffs: Handoffs = emptyHandoffs();
  usage: UsageEntry[] = [];
  onChange: () => void = () => undefined;
  private index: Map<string, { p: Paragraph; ch: Chapter; at: number }> | null = null;
  private order: Paragraph[] = [];
  private writing: Promise<void> = Promise.resolve();
  /** File contents not known to be safely on disk yet. */
  private pending: Record<string, string> = {};

  private constructor(readonly dir: string) {}

  static async create(root: string, name: string, spendLimit: number): Promise<Project> {
    const clean = name.trim() || 'Untitled adaptation';
    const slug = clean.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/[. ]+$/, '').slice(0, 60) || 'Project';
    let dir = path.join(root, slug);
    for (let i = 2; await exists(dir); i++) dir = path.join(root, `${slug} ${i}`);
    const p = new Project(dir);
    p.meta = {
      id: randomUUID(), name: clean, createdAt: now(), updatedAt: now(), schema: 1, spendLimit, counters: {}, generations: {},
    };
    await p.save('meta');
    return p;
  }

  static async open(dir: string): Promise<Project> {
    const p = new Project(dir);
    await p.replay();
    const read = async <K extends Part>(k: K) => {
      try {
        return (await readJson<Parts[K]>(path.join(dir, FILES[k]))) as Parts[K] | null;
      } catch {
        throw new UserError(
          `The file ${FILES[k]} in this project is damaged and could not be read.`,
          'Restore the project from a backup in its backups folder.',
        );
      }
    };
    const meta = await read('meta');
    if (!meta) throw new UserError('This folder has no VistaFlix Studio Screenwriter project in it.');
    p.meta = meta;
    p.book = await read('book');
    p.issues = (await read('issues')) ?? [];
    p.records = (await read('records')) ?? emptyRecords();
    p.bible = await read('bible');
    p.brief = await read('brief');
    p.plan = await read('plan');
    p.approvedPlan = await read('approvedPlan');
    p.drafts = (await read('drafts')) ?? [];
    p.review = (await read('review')) ?? emptyReview();
    p.flags = (await read('flags')) ?? [];
    const ag = await read('agents');
    p.agents = { ...emptyAgents(), ...ag, limits: { ...LIMITS, ...ag?.limits } };
    p.job = await read('job');
    p.requests = (await read('requests')) ?? p.requests;
    p.checkpoints = (await read('checkpoints')) ?? {};
    p.design = await read('design');
    p.guide = await read('guide');
    p.skills = (await read('skills')) ?? [];
    p.research = (await read('research')) ?? [];
    p.handoffs = { ...emptyHandoffs(), ...(await read('handoffs')) };
    bringUp(p);
    const log = await fs.readFile(path.join(dir, 'usage.jsonl'), 'utf8').catch(() => '');
    for (const line of log.split('\n')) {
      try {
        if (line) p.usage.push(JSON.parse(line) as UsageEntry);
      } catch { /* a torn last line after a power cut is skipped */ }
    }
    // A job that was running when the app closed cannot still be running.
    if (p.job && ['running', 'pausing'].includes(p.job.status)) {
      p.job.status = 'interrupted';
      p.job.activeSince = null;
      p.job.log.push({ at: now(), level: 'warn', text: 'The app closed while this was running. Finished steps are saved.' });
      p.job.step = null;
      await p.save('job');
    }
    await reconcile(p);
    return p;
  }

  async save(...parts: Part[]): Promise<void> {
    if (parts.includes('book')) this.index = null;
    this.meta.updatedAt = now();
    // The contents are fixed here, in one go, so a later change cannot slip into half of the files.
    const batch = Object.fromEntries([...new Set<Part>([...parts, 'meta'])].map((k) => [FILES[k], JSON.stringify(this[k], null, 1)]));
    const next = this.writing.catch(() => undefined).then(() => this.write(batch));
    this.writing = next;
    await next;
    this.onChange();
  }

  /** All of these files change, or none does. */
  private async write(batch: Record<string, string>) {
    const all = (this.pending = { ...this.pending, ...batch });
    const names = Object.keys(all);
    const together = names.some((n) => n !== FILES.meta && n !== FILES.job);
    if (together) await writeAtomic(path.join(this.dir, JOURNAL), JSON.stringify({ at: now(), files: all }));
    for (const n of names) await writeAtomic(path.join(this.dir, n), all[n]);
    if (together) await removeFile(path.join(this.dir, JOURNAL));
    this.pending = {};
  }

  private async replay() {
    const file = path.join(this.dir, JOURNAL);
    const j = await readJson<{ files: Record<string, string> }>(file).catch(() => null);
    if (!j?.files) return;
    const known = new Set<string>(Object.values(FILES));
    for (const [n, text] of Object.entries(j.files)) if (known.has(n)) await writeAtomic(path.join(this.dir, n), text);
    await removeFile(file);
  }

  async addUsage(u: UsageEntry) {
    this.usage.push(u);
    await fs.appendFile(path.join(this.dir, 'usage.jsonl'), `${JSON.stringify(u)}\n`);
    this.onChange();
  }

  spent() {
    return this.usage.reduce((s, u) => s + (u.cost ?? 0), 0);
  }

  nextId(prefix: string, width = 3): string {
    const n = (this.meta.counters[prefix] ?? 0) + 1;
    this.meta.counters[prefix] = n;
    return `${prefix}${pad(n, width)}`;
  }

  // ----- Source lookups -----

  private ix() {
    if (!this.index) {
      this.index = new Map();
      this.order = [];
      for (const ch of this.book?.chapters ?? []) {
        for (const p of ch.paragraphs) {
          this.index.set(p.id, { p, ch, at: this.order.length });
          this.order.push(p);
        }
      }
    }
    return this.index;
  }

  paragraph(pid: string) {
    return this.ix().get(pid);
  }

  /** Paragraphs that belong to the story, in reading order. */
  storyParagraphs(): { p: Paragraph; ch: Chapter }[] {
    const out: { p: Paragraph; ch: Chapter }[] = [];
    for (const ch of this.book?.chapters ?? []) {
      if (ch.excluded) continue;
      for (const p of ch.paragraphs) if (!p.excluded && p.kind !== 'break') out.push({ p, ch });
    }
    return out;
  }

  range(from: string, to: string): Paragraph[] {
    const ix = this.ix();
    const a = ix.get(from)?.at;
    const b = ix.get(to)?.at;
    if (a === undefined || b === undefined) return [];
    return this.order.slice(Math.min(a, b), Math.max(a, b) + 1).filter((p) => !p.excluded && p.kind !== 'break' && !ix.get(p.id)!.ch.excluded);
  }

  position(pid: string) {
    return this.ix().get(pid)?.at ?? -1;
  }

  /** Checks a quotation against the paragraph it claims to come from. */
  checkRef(r: { pid: string; quote: string }): SourceRef {
    const hit = this.paragraph(r.pid);
    const q = fold(r.quote).replace(/^["'.\s]+|["'.,;\s]+$/g, '');
    // Front matter and anything left out is not evidence about the story.
    return { pid: r.pid, quote: r.quote, verified: !!hit && !hit.p.excluded && !hit.ch.excluded && q.length > 0 && fold(hit.p.text).includes(q) };
  }

  /** Word search over the original text, ranked by how rare the matching words are. */
  search(query: string, limit = 6): Paragraph[] {
    const terms = [...new Set(fold(query).match(/[\p{L}\p{N}']{3,}/gu) ?? [])];
    const all = this.storyParagraphs().map(({ p }) => ({ p, t: fold(p.text) }));
    const df = terms.map((t) => all.reduce((n, x) => n + (x.t.includes(t) ? 1 : 0), 0));
    return all
      .map((x) => ({
        p: x.p,
        s: terms.reduce((s, t, i) => s + (df[i] && x.t.includes(t) ? Math.log(1 + all.length / df[i]) : 0), 0) / Math.sqrt(20 + words(x.t)),
      }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, limit)
      .map((x) => x.p);
  }

  // ----- Impact flags -----

  /** Marks plan items built on something that has just changed. */
  flagImpact(match: { entryIds?: string[]; pids?: string[] }, reason: string): string[] {
    const ids = new Set(match.entryIds ?? []);
    const pids = new Set(match.pids ?? []);
    const hit: string[] = [];
    for (const it of [...(this.plan?.scenes ?? []), ...(this.plan?.omissions ?? [])]) {
      const linked = it.serves.some((s) => ids.has(s))
        || it.refs.some((r) => pids.has(r.pid))
        || (pids.size > 0 && it.bookScenes.some((b) => {
          const s = this.records.scenes.find((x) => x.id === b);
          return !!s && this.range(s.from, s.to).some((p) => pids.has(p.id));
        }));
      if (!linked) continue;
      hit.push(it.id);
      if (!this.flags.some((f) => f.target === it.id && f.reason === reason && !f.cleared)) {
        this.flags.push({ id: this.nextId('X'), target: it.id, reason, at: now() });
      }
    }
    return hit;
  }

  // ----- Backups -----

  async backup(label: string, keep = 10): Promise<string> {
    await this.writing.catch(() => undefined);
    const zip = new JSZip();
    const add = async (rel: string) => {
      for (const e of await fs.readdir(path.join(this.dir, rel), { withFileTypes: true }).catch(() => [])) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          if (!['backups', 'exports'].includes(r)) await add(r);
        } else if (!e.name.endsWith('.tmp')) zip.file(r, await fs.readFile(path.join(this.dir, r)));
      }
    };
    await add('');
    for (const [n, data] of zipBrand()) zip.file(n, data);
    const name = `${now().replace(/[:.]/g, '-')} ${label.replace(/[^\w -]/g, '')}.zip`;
    const file = path.join(this.dir, 'backups', name);
    await writeAtomic(file, await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
    const all = (await fs.readdir(path.dirname(file))).filter((f) => f.endsWith('.zip')).sort();
    for (const old of all.slice(0, Math.max(0, all.length - keep))) await fs.rm(path.join(this.dir, 'backups', old), { force: true });
    return file;
  }

  async backups(): Promise<{ name: string; size: number; at: string }[]> {
    const d = path.join(this.dir, 'backups');
    const names = (await fs.readdir(d).catch(() => [] as string[])).filter((f) => f.endsWith('.zip')).sort().reverse();
    return Promise.all(names.map(async (name) => {
      const s = await fs.stat(path.join(d, name));
      return { name, size: s.size, at: s.mtime.toISOString() };
    }));
  }

  /** Restores a backup as a separate project, so the present state is never overwritten. */
  static async restoreCopy(zipFile: string, root: string, suffix = ' (restored)'): Promise<Project> {
    const zip = await JSZip.loadAsync(await fs.readFile(zipFile)).catch(() => {
      throw new UserError('That file is not a readable backup.');
    });
    const metaFile = zip.file('project.json');
    if (!metaFile) throw new UserError('That zip file is not a VistaFlix Studio Screenwriter project backup.');
    const meta = JSON.parse(await metaFile.async('string')) as ProjectMeta;
    const p = await Project.create(root, `${meta.name}${suffix}`, meta.spendLimit);
    const id = p.meta.id;
    const name = p.meta.name;
    for (const f of Object.values(zip.files)) {
      if (f.dir || f.name.startsWith(ZIP_FOLDER)) continue;
      const target = path.resolve(p.dir, f.name);
      if (!target.startsWith(path.resolve(p.dir) + path.sep)) throw new UserError('The backup contains an unsafe file path and was not restored.');
      await writeAtomic(target, await f.async('uint8array'));
    }
    const back = await Project.open(p.dir);
    back.meta.id = id;
    back.meta.name = name;
    await back.save('meta');
    return back;
  }

  // ----- Views -----

  snapshot(settings?: ProviderSettings, library?: Library, noResearch?: string): ProjectSnapshot {
    const b = this.book;
    const u = this.usage;
    return {
      meta: this.meta,
      dir: this.dir,
      book: b && {
        ...b,
        chapters: b.chapters.map((c) => ({
          id: c.id, title: c.title, excluded: c.excluded, excludeReason: c.excludeReason, count: c.paragraphs.length,
          words: c.paragraphs.reduce((n, p) => n + (p.excluded ? 0 : words(p.text)), 0),
        })),
        words: this.storyParagraphs().reduce((n, x) => n + words(x.p.text), 0),
      },
      issues: this.issues, records: this.records, bible: this.bible, brief: this.brief, plan: this.plan, drafts: this.drafts,
      review: this.review, flags: this.flags, agents: this.agents, consensus: consensus(this), councils: this.councils(), design: this.design, guide: this.guide, handoffs: this.handoffs, skills: this.skills, research: this.research, agentUse: this.agentUse(),
      status: projectStatus(this),
      approvedPlan: this.approvedPlan,
      derived: {
        laterChanges: laterChanges(this), packageGaps: packageGaps(this), documentFaults: wantsPackage(this) && consensus(this).approved ? documentsCheck(this) : [], sheets: this.design?.looks.length ? continuitySheets(this) : [],
        planBlockers: this.plan ? planBlockers(this) : [],
        unpreserved: this.plan ? unpreserved(this).map((e) => e.id) : [],
        behindPlan: (this.approvedPlan?.scenes ?? []).filter((s) => this.drafts.some((d) => d.sceneId === s.id) && needsDraft(this, s)).map((s) => s.id),
        currentReviews: this.drafts.length ? REVIEWS.filter((r) => reviewIsCurrent(this, r.key)).map((r) => r.key) : [],
        readChapters: this.readChapters(),
        staleEntries: staleEntries(this), staleLooks: staleLooks(this).map((l) => l.id), staleGuide: staleGuide(this), guideHard: Object.fromEntries((this.guide?.sections ?? []).map((s) => [s.scene, hardSentences(s)])), guideGrade: guideGrade(this), techniqueScenes: Object.fromEntries((this.plan?.techniques ?? []).map((t) => [t.id, techniqueScenes(this.plan, t)])),
        lookFaults: lookFaults(this), skillChanges: library ? skillChanges(this, library) : [], ...(noResearch ? { noResearch } : {}),
        scenesFor: Object.fromEntries((this.bible?.entries ?? []).map((e) => [e.id, (this.plan?.scenes ?? []).filter((s) => s.serves.includes(e.id)).map((s) => s.id)])),
      },
      stats: this.drafts.length ? scriptStats(currentScript(this)) : null,
      usage: {
        input: u.reduce((s, x) => s + x.input + x.cachedInput + x.cacheWrite, 0),
        cachedInput: u.reduce((s, x) => s + x.cachedInput, 0),
        output: u.reduce((s, x) => s + x.output, 0),
        cost: this.spent(), unknownCost: u.some((x) => x.cost === null), calls: u.length, estimated: u.reduce((n, x) => n + (x.estimated ? x.cost ?? 0 : 0), 0), searches: u.reduce((n, x) => n + (x.searches ?? 0), 0),
      },
      job: this.job,
      recovery: recovery(this, settings),
    };
  }

  councils(): Record<ArtifactKey, Council> {
    return Object.fromEntries(Object.values(ADAPTERS).map((A) => [A.key, councilOf(this, A)])) as Record<ArtifactKey, Council>;
  }

  private agentUse(): ProjectSnapshot['agentUse'] {
    const out: ProjectSnapshot['agentUse'] = {};
    for (const x of this.usage) {
      if (!x.agent) continue;
      const t = (out[x.agent as AgentKey] ??= { calls: 0, input: 0, output: 0, cost: 0 });
      t.calls++;
      t.input += x.input + x.cachedInput + x.cacheWrite;
      t.output += x.output;
      t.cost += x.cost ?? 0;
    }
    return out;
  }

  /** Share of each chapter's story paragraphs that a finished reading covers. */
  private readChapters(): Record<string, number> {
    const unread = new Set(this.records.units.length ? unreadParagraphs(this) : this.storyParagraphs().map((x) => x.p.id));
    const out: Record<string, number> = {};
    for (const c of this.book?.chapters ?? []) {
      const story = c.excluded ? [] : c.paragraphs.filter((x) => !x.excluded && x.kind !== 'break');
      out[c.id] = story.length ? story.filter((x) => !unread.has(x.id)).length / story.length : 0;
    }
    return out;
  }

  libraryItem(): LibraryItem {
    const st = projectStatus(this);
    return {
      id: this.meta.id, name: this.meta.name, title: this.book?.title ?? '', author: this.book?.author ?? '',
      updatedAt: this.meta.updatedAt, headline: st.headline, complete: st.complete, dir: this.dir, stages: st.stages,
    };
  }
}
