import { Ajv, type ValidateFunction } from 'ajv';
import type { AgentKey, ProviderSettings, UsageEntry } from '../../shared/types';
import { readJson } from '../files';
import { answerFile, finishRequest, partialWriter, dropRequest, openRequest } from '../requests';
import { scopeNote, type Project } from '../project';
import { now, sha, stable, tokens, UserError } from '../util';
import type { Progress } from '../ingest';
import type { Library } from '../skills/library';
import { isLocal, providerHost, SEARCH_PRICE, type Completion, type Provider, type Request } from './provider';

const ajv = new Ajv({ allErrors: true });
const compiled = new WeakMap<object, ValidateFunction>();

/** Everything a pipeline stage needs from the running job. */
export interface Ctx {
  project: Project;
  provider: Provider;
  settings: ProviderSettings;
  signal: AbortSignal;
  progress: Progress;
  /** Skills and research shared by all projects on this computer. Nothing from a book is ever in it. */
  library: Library;
  /** When this job began to work, for a limit on time. */
  since: number;
}
export type Web = NonNullable<Completion['web']>;

export class OutputTooLong extends UserError {
  constructor(label: string) {
    super(`The answer for "${label}" was longer than the model allows.`, 'Raise the output limit in Settings if the model supports it, or choose another model.');
  }
}

export interface Ask<T> {
  /** Groups saved answers. Raising the stage's generation number asks afresh. */
  stage: string;
  label: string;
  system: string;
  parts: Request['parts'];
  schema: object;
  /** Extra checks the schema cannot express. Each problem is sent back for correction. */
  check?: (v: T, web: Web) => string[];
  maxTokens?: number;
  /** The editorial agent this question is put to. */
  agent?: AgentKey;
  /** The checkpoint this answer belongs to. The stage itself when it is a single step. */
  step?: string;
  web?: Request['web'];
  /** A request that has nothing to do with the book. Nothing about the project is added to it. */
  plain?: boolean;
  /** Receives what was looked up, also when a saved answer is used again. */
  onWeb?: (w: Web) => void;
}

export const inputBudget = (s: ProviderSettings) => Math.max(4000, Math.floor((s.contextTokens - Math.min(s.maxOutputTokens, s.contextTokens / 3)) * 0.92));

export function costOf(s: ProviderSettings, u: { input: number; cachedInput: number; cacheWrite: number; output: number }): number | null {
  if (s.priceInput === null || s.priceOutput === null) return null;
  return (u.input * s.priceInput + u.cacheWrite * s.priceInput * 1.25 + u.cachedInput * (s.priceCachedInput ?? s.priceInput) + u.output * s.priceOutput) / 1e6;
}

/**
 * One question to the model, answered once. A finished answer is saved under a key made from the exact
 * question, so resuming a job replays finished steps from disk and only pays for what is left.
 */
export async function ask<T>(ctx: Ctx, q: Ask<T>): Promise<T> {
  const { project, settings, signal, progress } = ctx;
  progress.check();
  const gen = project.meta.generations[q.stage] ?? 0;
  const part = !q.plain && scopeNote(project);
  const system = part ? `${q.system}\n\nThe user is adapting only part of this book, by choice. Treat the text you are given as all there is. Do not use what you may know about the rest of the book, do not invent what the missing chapters settle, and call a question that this part leaves open exactly that.` : q.system;
  const step = q.step ?? q.stage;
  // Asking one step again must not touch the saved answers of the others.
  const again = step === q.stage ? 0 : project.meta.generations[step] ?? 0;
  const key = sha(stable({ gen, ...(again ? { again } : {}), system, parts: q.parts.map((p) => p.text), schema: q.schema }), 32);
  const file = answerFile(project, q.stage, key);
  const saved = await readJson<{ answer: T; web?: Web }>(file).catch(() => {
    progress.log(`The saved answer for "${q.label}" is damaged, so it is asked for again.`, 'warn');
    return null;
  });
  if (saved && 'answer' in saved) {
    progress.reused?.(q.label);
    q.onWeb?.(saved.web ?? { searches: 0, pages: [] });
    return saved.answer;
  }
  progress.agent?.(q.agent ?? null, step);

  const size = tokens(system) + q.parts.reduce((n, p) => n + tokens(p.text), 0);
  if (size > inputBudget(settings)) {
    throw new UserError(
      `"${q.label}" needs about ${Math.round(size / 1000)}k tokens of input, more than ${settings.model} can take in one request.`,
      'Choose a model with a larger context window in Settings, or correct the context size there. Nothing was cut to make it fit.',
    );
  }
  let validate = compiled.get(q.schema);
  if (!validate) compiled.set(q.schema, (validate = ajv.compile(q.schema)));

  let max = Math.min(q.maxTokens ?? 32_000, settings.maxOutputTokens);
  let fix: { text: string } | null = null;
  let last: string[] = [];
  let fallback: T | null = null;
  const web: Web = { searches: 0, pages: [] };
  for (let attempt = 0; attempt < 3; attempt++) {
    progress.check();
    const limit = project.meta.spendLimit;
    if (limit > 0 && project.spent() >= limit) {
      throw new UserError(`This project has reached its spending limit of $${limit.toFixed(2)}.`, 'Raise the limit in the project settings, then resume. Finished work is saved.');
    }
    const rec = await openRequest(project, {
      key, stage: q.stage, step, label: q.label, ...(q.agent ? { agent: q.agent } : {}), host: providerHost(settings), model: settings.model, local: isLocal(settings),
      input: size, rates: settings.priceInput === null || settings.priceOutput === null ? null : [settings.priceInput, settings.priceOutput],
    });
    progress.sent?.();
    const partial = partialWriter(project, rec);
    let out = false;
    let r: Awaited<ReturnType<Provider['complete']>>;
    try {
      r = await ctx.provider.complete({
        system, parts: fix ? [...q.parts, fix] : q.parts, schema: q.schema, maxTokens: max, effort: settings.effort, signal, ...(q.web ? { web: q.web } : {}),
        onOutput: (t) => { partial.add(t); progress.pulse?.(rec.chars); },
        onState: (state, about) => {
          out = state !== 'refused';
          if (state === 'accepted') Object.assign(rec, { accepted: true, ...(about?.requestId ? { requestId: about.requestId } : {}), ...(about?.input ? { input: about.input } : {}) });
        },
      });
    } catch (e) {
      await partial.end();
      await dropRequest(project, rec, out, signal.aborted ? 'You stopped it.' : (e as Error).message);
      throw e;
    }
    await partial.end();
    const used: UsageEntry = {
      at: now(), stage: q.stage, label: q.label, ...(q.agent ? { agent: q.agent } : {}), provider: settings.kind, model: r.model,
      input: r.input, cachedInput: r.cachedInput, cacheWrite: r.cacheWrite, output: r.output, cost: costOf(settings, r), request: rec.id,
    };
    if (r.web) {
      web.searches += r.web.searches;
      web.pages.push(...r.web.pages);
      if (r.web.searches) {
        used.searches = r.web.searches;
        if (used.cost !== null) used.cost += r.web.searches * SEARCH_PRICE;
      }
    }
    if (r.stop === 'refused') {
      await finishRequest(project, rec, used);
      throw new UserError(`The AI service declined to work on "${q.label}".`, 'This can happen with violent or explicit passages. Try another model in Settings, or adjust the content boundaries, then resume.');
    }
    if (r.stop === 'too-long') {
      await finishRequest(project, rec, used);
      if (max < settings.maxOutputTokens) {
        max = settings.maxOutputTokens;
        progress.log(`The answer for "${q.label}" was cut off. Asking again with more room.`, 'warn');
        continue;
      }
      throw new OutputTooLong(q.label);
    }
    let v: T | null = null;
    let problems: string[] = [];
    try {
      v = JSON.parse(r.text) as T;
      if (!validate(v)) {
        problems = (validate.errors ?? []).slice(0, 8).map((e) => `${e.instancePath || 'answer'} ${e.message}`);
        v = null;
      }
    } catch {
      problems = ['The answer was not complete, valid JSON.'];
    }
    if (v) problems = q.check?.(v, web) ?? [];
    if (v && !problems.length) {
      await finishRequest(project, rec, used, { at: now(), model: r.model, effort: settings.effort, label: q.label, answer: v, ...(q.web ? { web } : {}) });
      q.onWeb?.(web);
      return v;
    }
    await finishRequest(project, rec, used);
    if (v) fallback = v;
    last = problems;
    progress.log(`Checking "${q.label}" found ${problems.length === 1 ? 'a problem' : `${problems.length} problems`}. ${attempt < 2 ? 'Asking for a correction.' : ''}`, 'warn');
    fix = {
      text: `Your previous answer had these problems:\n${problems.slice(0, 20).map((p) => `- ${p}`).join('\n')}\n\n${v ? `Previous answer:\n${r.text}\n\n` : ''}Give the full answer again with the problems corrected. Keep everything that was already right.`,
    };
  }
  q.onWeb?.(web);
  // A well-formed answer whose content still fails a check is the caller's to judge, never silently accepted.
  throw new AnswerRejected(q.label, last, fallback);
}

export class AnswerRejected extends UserError {
  constructor(label: string, readonly problems: string[], readonly answer: unknown) {
    super(`The model's answer for "${label}" failed its checks three times: ${problems.slice(0, 3).join(' ')}`, 'Resume to try again, or choose a stronger model in Settings. Finished work is saved.');
  }
}

/** Makes the next run of a stage ask fresh questions instead of reusing saved answers. */
export function redo(project: Project, stage: string) {
  project.meta.generations[stage] = (project.meta.generations[stage] ?? 0) + 1;
}
