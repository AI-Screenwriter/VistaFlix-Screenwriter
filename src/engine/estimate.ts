import type { JobKind, ProviderSettings } from '../shared/types';
import type { Project } from './project';
import { costOf } from './ai/ask';
import { bibleText } from './pipeline/bible';
import { needsDraft } from './pipeline/draft';
import { planUnits, unreadParagraphs } from './pipeline/read';
import { currentScript, sceneText } from './screenplay/script';
import { tokens } from './util';

export interface Estimate { calls: number; input: number; output: number; costLow: number | null; costHigh: number | null; note: string }

/** A rough forecast from the size of the work. Actual use is recorded from the service's own counts. */
export function estimate(p: Project, s: ProviderSettings, kind: JobKind, args: { kinds?: string[]; only?: string[] } = {}): Estimate {
  const text = p.storyParagraphs().reduce((n, x) => n + tokens(x.p.text) + 8, 0);
  const bible = p.bible ? tokens(bibleText(p.bible)) : 12_000;
  const plan = tokens(JSON.stringify((p.approvedPlan ?? p.plan)?.scenes.map((x) => x.whatHappens) ?? ''));
  const script = tokens(currentScript(p).map((x) => sceneText(x.elements)).join('\n'));
  const effort = { low: 0.6, medium: 1, high: 1.5 }[s.effort];
  let calls = 1;
  let fresh = 0;
  let cached = 0;
  let output = 0;
  switch (kind) {
    case 'read': {
      const share = p.records.units.length ? unreadParagraphs(p).length / Math.max(1, p.storyParagraphs().length) : 1;
      const units = Math.max(share ? 1 : 0, Math.round((p.records.units.length || planUnits(p).length) * share));
      const checks = Math.max(1, Math.ceil(((p.records.interpretations.length || 0) + units * 12) / 24));
      calls = units + checks;
      fresh = text * share + units * 9000 + checks * 12_000;
      cached = checks * units * 1500;
      output = units * 8000 + checks * 5000;
      break;
    }
    case 'bible': calls = 5; fresh = Math.min(text, 120_000) + 20_000 + text * 0.6; cached = fresh * 4; output = 40_000; break;
    case 'brief': fresh = bible; output = 3000; break;
    case 'plan': calls = 2 + Math.ceil((p.brief?.runtime ?? 100) / 14); fresh = bible + calls * 9000; cached = bible * calls; output = (p.brief?.runtime ?? 100) * 700; break;
    case 'rework': fresh = 6000; cached = bible; output = 2500; break;
    case 'draft': {
      const todo = (p.approvedPlan?.scenes ?? []).filter((x) => (args.only ? args.only.includes(x.id) : needsDraft(p, x)));
      calls = todo.length;
      fresh = bible + plan + todo.length * 7000 + Math.min(text, todo.length * 4000);
      cached = (bible + plan) * todo.length;
      output = todo.reduce((n, x) => n + 2200 + x.minutes * 420, 0);
      break;
    }
    case 'review': calls = (args.kinds ?? []).filter((k) => k !== 'formatting').length; fresh = bible + plan + calls * (script + 2000); cached = (bible + plan) * calls; output = calls * 6000; break;
    case 'revise': fresh = 12_000; cached = bible + plan; output = 5000 * Math.max(1, args.only?.length ?? 1); break;
    default: calls = 0;
  }
  output *= effort;
  const c = costOf(s, { input: fresh, cachedInput: cached, cacheWrite: 0, output });
  return { calls, input: Math.round(fresh + cached), output: Math.round(output), costLow: c === null ? null : c * 0.6, costHigh: c === null ? null : c * 1.8, note: '' };
}
