import path from 'node:path';
import type { AgentKey, PinnedSkill, ResearchRecord, ResearchTopic, Skill, SkillStatus, SkillUse, SkillVersion } from '../../shared/types';
import { readJson, writeJson } from '../files';
import type { Project } from '../project';
import { fold, now, pad, UserError } from '../util';
import { alike } from '../agents/ledger';
import { block } from '../ai/prompts';

interface Stored { skills: Skill[]; research: ResearchRecord[]; counters: Record<string, number> }

/**
 * Working methods and looked-up facts that belong to no book. It is one file for the whole app. Notes about
 * a project never go in: what is written here has passed a check for titles, names and passages first.
 */
export class Library {
  private data: Stored = { skills: [], research: [], counters: {} };
  private writing: Promise<void> = Promise.resolve();
  private constructor(private file: string | null) {}

  /** Without a folder it lives in memory only, for tests and for building the example. */
  static async open(dataDir: string | null): Promise<Library> {
    const l = new Library(dataDir ? path.join(dataDir, 'skills', 'library.json') : null);
    if (l.file) {
      const d = await readJson<Stored>(l.file).catch(() => { throw new UserError('The skills library is damaged and could not be read.', `It is the file ${l.file}. Move it away to start with an empty library. Projects keep the skills they already use.`); });
      if (d) l.data = { skills: d.skills ?? [], research: d.research ?? [], counters: d.counters ?? {} };
    }
    return l;
  }
  private save(): Promise<void> {
    if (!this.file) return Promise.resolve();
    const text = structuredClone(this.data);
    this.writing = this.writing.catch(() => undefined).then(() => writeJson(this.file!, text));
    return this.writing;
  }
  private id(prefix: string) {
    const n = (this.data.counters[prefix] = (this.data.counters[prefix] ?? 0) + 1);
    return `${prefix}${pad(n)}`;
  }
  get skills(): Skill[] { return this.data.skills; }
  get research(): ResearchRecord[] { return this.data.research; }

  // ----- What has been looked up -----

  /** An earlier answer to what is really the same question. */
  known(question: string, topic: ResearchTopic): ResearchRecord | undefined { return sameQuestion(this.data.research, question, topic); }
  async remember(r: ResearchRecord) {
    const { skill: _s, reused: _r, ...rest } = r;
    this.data.research.push({ ...rest, id: this.id('L'), for: [] });
    await this.save();
  }

  // ----- Skills -----

  all(): Skill[] { return structuredClone(this.data.skills); }

  current(s: Skill): SkillVersion | undefined { return s.versions.find((v) => v.version === s.active); }
  active(): PinnedSkill[] {
    return this.data.skills.flatMap((s) => { const v = this.current(s); return v ? [{ id: s.id, version: v.version, name: s.name, agents: v.shared ? [] : s.agents, text: skillText(v), at: now() }] : []; });
  }
  /** A new method, or the next version of one that solves the same problem. Nothing is overwritten. */
  async add(name: string, agents: AgentKey[], v: Omit<SkillVersion, 'version' | 'at' | 'status'>): Promise<{ skill: Skill; version: SkillVersion }> {
    let skill = this.data.skills.find((s) => fold(s.name) === fold(name) || s.versions.some((x) => alike(x.problem, v.problem) >= 0.75));
    if (!skill) this.data.skills.push((skill = { id: this.id('S'), name: name.trim(), agents, active: null, versions: [] }));
    skill.agents = [...new Set([...skill.agents, ...agents])];
    const version: SkillVersion = { ...v, version: (skill.versions.at(-1)?.version ?? 0) + 1, at: now(), status: 'candidate' };
    skill.versions.push(version);
    await this.save();
    return { skill, version };
  }
  async mark(id: string, version: number, status: SkillStatus, why?: string) {
    const { s, v } = this.get(id, version);
    if (status === 'active') {
      for (const x of s.versions) if (x !== v && x.status === 'active') { x.status = 'validated'; x.why = `Replaced by version ${version}.`; }
      s.active = version;
    } else if (s.active === version) s.active = null;
    v.status = status;
    if (why !== undefined) v.why = why;
    await this.save();
  }
  /** Goes back to a version that had passed its checks. One that never did cannot be switched on by hand. */
  async use(id: string, version: number) {
    const { v } = this.get(id, version);
    if (!v.checks.length || v.checks.some((c) => !c.passed)) throw new UserError('This version has not passed its checks, so it cannot be used.', 'The checks are listed under the version.');
    await this.mark(id, version, 'active', 'Switched on by you.');
  }
  private get(id: string, version: number) {
    const s = this.data.skills.find((x) => x.id === id);
    const v = s?.versions.find((x) => x.version === version);
    if (!s || !v) throw new UserError('That skill was not found.');
    return { s, v };
  }
}

export const sameQuestion = <T extends ResearchRecord>(all: T[], question: string, topic: ResearchTopic): T | undefined =>
  all.findLast((r) => r.status === 'answered' && r.topic === topic && (fold(r.question) === fold(question) || (alike(r.question, question) >= 0.85 && alike(question, r.question) >= 0.85)));

export const skillText = (v: SkillVersion) => `For: ${v.problem} Use it when: ${v.applies} Not when: ${v.exceptions} How: ${v.instructions.map((x, i) => `${i + 1}. ${x}`).join(' ')} Limits: ${v.limits}`;

const forAgent = (p: Project, agent?: AgentKey) => p.skills.filter((s) => !s.agents.length || !agent || s.agents.includes(agent));
/** The methods this agent works with in this project. Empty when there are none, so nothing else changes. */
export function methods(p: Project, agent?: AgentKey): string {
  const mine = forAgent(p, agent);
  return mine.length ? `\n\n${block('working_methods', mine.map((s) => `${s.id} v${s.version} ${s.name}. ${s.text}`).join('\n'))}\nThese are general methods that have been checked. They say nothing about this book. The text itself, and what the user has decided, come first.` : '';
}
export const usedSkills = (p: Project, agent?: AgentKey): SkillUse[] => forAgent(p, agent).map(({ id, version, name }) => ({ id, version, name }));

/** Skills that this project does not use yet, or uses in an older version, and what a change would touch. */
export function skillChanges(p: Project, l: Library): { id: string; name: string; from: number | null; to: number | null }[] {
  const now = l.active();
  return [
    ...now.filter((s) => !p.skills.some((x) => x.id === s.id && x.version === s.version)).map((s) => ({ id: s.id, name: s.name, from: p.skills.find((x) => x.id === s.id)?.version ?? null, to: s.version as number | null })),
    ...p.skills.filter((x) => !now.some((s) => s.id === x.id)).map((x) => ({ id: x.id, name: x.name, from: x.version as number | null, to: null })),
  ];
}
/** Takes up the library's present skills. Done by itself only before a plan has been approved. */
export function pin(p: Project, l: Library): boolean {
  if (!skillChanges(p, l).length) return false;
  p.skills = l.active().map((s) => p.skills.find((x) => x.id === s.id && x.version === s.version) ?? s);
  return true;
}
