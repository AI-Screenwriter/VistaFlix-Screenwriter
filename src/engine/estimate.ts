import type { ArtifactKey, JobKind, ProviderSettings } from '../shared/types';
import type { Project } from './project';
import { ADAPTERS } from './agents/artifacts';
import { isCleared } from './agents/council';
import { consensus } from './agents/state';
import { costOf } from './ai/ask';
import { bibleText, GROUPS } from './pipeline/bible';
import { needsDraft } from './pipeline/draft';
import { madeBefore, passed, staleVisuals } from './pipeline/handoffs';
import { planUnits, unreadParagraphs } from './pipeline/read';
import { currentScript, sceneText } from './screenplay/script';
import { tokens } from './util';

export interface Estimate { calls: number; input: number; output: number; costLow: number | null; costHigh: number | null; note: string }

/** A rough forecast from the size of the work. Actual use is recorded from the service's own counts. */
export function estimate(p: Project, s: ProviderSettings, kind: JobKind, args: { artifact?: ArtifactKey; agent?: string; groups?: string[]; characters?: string[]; looks?: string[]; kinds?: string[]; only?: string[]; unit?: string; steps?: string[]; fresh?: boolean; scenes?: string[] } = {}): Estimate {
  const text = p.storyParagraphs().reduce((n, x) => n + tokens(x.p.text) + 8, 0);
  const bible = p.bible ? tokens(bibleText(p.bible)) : 12_000;
  const plan = tokens(JSON.stringify((p.approvedPlan ?? p.plan)?.scenes.map((x) => x.whatHappens) ?? ''));
  const script = tokens(currentScript(p).map((x) => sceneText(x.elements)).join('\n'));
  const effort = { low: 0.6, medium: 1, high: 1.5 }[s.effort];
  let calls = 1;
  let fresh = 0;
  let cached = 0;
  let output = 0;
  let note = '';
  switch (kind) {
    case 'crosscheck': {
      const left = p.records.interpretations.filter((i) => !i.userDecision && (args.fresh || !i.checked)).length;
      calls = Math.max(1, Math.ceil(left / 24));
      fresh = calls * 12_000;
      cached = calls * p.records.units.length * 1500;
      output = calls * 5000;
      break;
    }
    case 'read': {
      const one = args.unit && p.records.units.find((u) => u.id === args.unit);
      if (one) {
        calls = 2; fresh = one.words * 1.5 + 21_000; cached = p.records.units.length * 1500; output = 13_000;
        note = 'One passage is read again. Then the readings that rest on it, and no others, are tested against the whole book.';
        break;
      }
      const share = p.records.units.length ? unreadParagraphs(p).length / Math.max(1, p.storyParagraphs().length) : 1;
      const units = Math.max(share ? 1 : 0, Math.round((p.records.units.length || planUnits(p).length) * share));
      const checks = Math.max(1, Math.ceil(((p.records.interpretations.length || 0) + units * 12) / 24));
      calls = units + checks;
      fresh = text * share + units * 9000 + checks * 12_000;
      cached = checks * units * 1500;
      output = units * 8000 + checks * 5000;
      break;
    }
    case 'study': {
      const studies = args.steps ? args.steps.filter((x) => x.startsWith('study:')).length : args.fresh ? 6 : 6 - p.agents.studies.length;
      const replies = args.steps && !studies ? args.steps.length : studies ? (studies === 1 ? 5 : 6) : 6 - p.agents.challenged.length;
      const seen = Math.min(text, 600_000) + tokens(JSON.stringify(p.records)) * 0.7;
      calls = studies + replies; fresh = seen * 1.25 * (studies && replies ? 2 : 1) + calls * 2500; cached = seen * Math.max(0, calls - 2); output = calls * 4500;
      note = args.steps ? (studies ? 'This agent studies the book again. The other five keep their findings and answer only its new proposals.' : 'This agent answers the others\' proposals again. Nothing else is asked.')
        : studies === 6 ? 'Twelve requests: six separate studies, then each agent answers the other five. A dispute about a fact adds one more.' : 'Finished studies are used as they are. A dispute about a fact adds one more request.';
      break;
    }
    case 'continuity': calls = Math.max(1, args.scenes?.length ?? 1); fresh = calls * 6000; output = calls * 1200; break;
    case 'agentReview': { const seen = Math.min(text, 400_000) + bible + plan + script; fresh = seen * 1.25 + 2500; output = 5500; break; }
    case 'agentRevise': fresh = 16_000 + bible + plan; output = 6500; break;
    case 'agents': {
      // The low end is one round in which all six approve. The high end uses every round allowed.
      const { maxRounds, requests } = p.agents.limits;
      const seen = Math.min(text, 400_000) + bible + plan + script;
      const round = { fresh: seen * 1.25 + 12_000, cached: seen * 5, output: 32_000 };
      const fix = { fresh: 45_000, cached: (bible + plan) * 3, output: 26_000 };
      const most = maxRounds * 6 + (maxRounds - 1) * 5;
      calls = 6;
      const at = (r: number) => costOf(s, { input: round.fresh * r + fix.fresh * (r - 1), cachedInput: round.cached * r + fix.cached * (r - 1), cacheWrite: 0, output: (round.output * r + fix.output * (r - 1)) * effort });
      const lo = at(1);
      const hi = at(maxRounds);
      return { calls, input: Math.round(round.fresh + round.cached), output: Math.round(round.output * effort), costLow: lo === null ? null : lo * 0.6, costHigh: hi === null ? null : hi * 1.5, note: `That is one round. Up to ${maxRounds} ${maxRounds === 1 ? 'round is' : 'rounds are'} allowed, about ${Math.min(requests || most, most)} requests at most. The six agents share one API key and one model. Each has its own role and its own request.` };
    }
    case 'handoff': { const rows = (p.plan?.scenes.length ?? 10); calls = 1 + (args.artifact === 'treatment' ? Math.ceil(rows / 8) - 1 : 0) + 7; fresh = (Math.min(text, 200_000) + bible) * 1.5 + 30_000; cached = (Math.min(text, 200_000) + bible) * 6; output = 24_000 + (args.artifact === 'treatment' ? rows * 900 : args.artifact === 'outline' ? 14_000 : 4000); note = 'This includes one round of review by the six agents. What rests on it is reviewed again when the work goes on.'; break; }
    case 'council': {
      const seen = Math.min(text, 200_000) + (args.artifact === 'guide' ? script * 3 : bible + plan);
      if (args.agent) { fresh = seen * 1.25; output = 5000; break; }
      const { maxRounds } = p.agents.limits;
      calls = 6; fresh = seen * 1.25 + 9000; cached = seen * 5; output = 27_000;
      note = `That is one round of six reviews. Corrections and up to ${maxRounds} rounds are allowed, within the limits you set. Later rounds look only at what changed.`;
      break;
    }
    case 'design': {
      const people = args.characters?.length ?? (args.looks ? 0 : Math.max(1, p.records.characters.length));
      calls = Math.ceil(people / 6) + (args.looks ? 1 : p.plan?.sequences.length ?? 0);
      fresh = calls * 9000 + bible; cached = calls * bible; output = people * 2200 + (args.looks?.length ?? p.plan?.scenes.length ?? 0) * 900;
      break;
    }
    case 'guide': {
      const n = args.scenes?.length || p.guide?.sections.length || p.approvedPlan?.scenes.length || 1;
      calls = Math.ceil(n / 6) + 6; fresh = script * 4 + calls * 4000; cached = script * 5; output = n * 1100 + 24_000;
      note = 'This includes one round of review by the six agents.';
      break;
    }
    case 'research': fresh = 25_000; output = 2500; note = 'Your question is sent, and nothing from the book. Up to five searches are billed at about $0.01 each.'; break;
    case 'prepare': return whole(p, s, text, effort);
    case 'bible': calls = args.groups?.length || GROUPS.length; fresh = Math.min(text, 120_000) + 20_000 + text * 0.6; cached = fresh * 4; output = 40_000; break;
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
  return { calls, input: Math.round(fresh + cached), output: Math.round(output), costLow: c === null ? null : c * 0.6, costHigh: c === null ? null : c * 1.8, note };
}

/** The whole way from the book to the guide. It counts only what is not there yet, and sizes what does not exist from the length of the book and the film. */
function whole(p: Project, s: ProviderSettings, text: number, effort: number): Estimate {
  const minutes = p.brief?.runtime || Math.min(120, Math.max(8, Math.round(text / 900)));
  const scenes = p.approvedPlan?.scenes.length ?? p.plan?.scenes.length ?? Math.max(3, Math.round(minutes / 2));
  const seen = Math.min(text, 400_000);
  const bible = p.bible ? tokens(bibleText(p.bible)) : Math.min(60_000, 6000 + text * 0.1);
  const plan = scenes * 450;
  const script = minutes * 260;
  const steps: { on: boolean; calls: number; fresh: number; cached: number; output: number }[] = [];
  const add = (on: boolean, calls: number, fresh: number, cached: number, output: number) => steps.push({ on, calls, fresh, cached, output });
  const council = (k: ArtifactKey, size: number) => add(!isCleared(p, ADAPTERS[k]), 9, (seen + size) * 1.25 + 30_000, (seen + size) * 6, 45_000);
  const units = Math.ceil(text / 6000);
  const left = p.records.units.length ? unreadParagraphs(p).length / Math.max(1, p.storyParagraphs().length) : 1;
  add(left > 0, Math.ceil(units * left) + Math.ceil(units / 2), text * left + units * 15_000, units * units * 800, units * 10_500);
  add(!p.records.settled, 6, seen + units * 3000, seen * 5, units * 3500);
  council('reading', units * 4000);
  add(!p.agents.studiedAt, 14, seen * 2.5 + 35_000, seen * 10, 60_000);
  add(!p.bible, GROUPS.length, seen * 0.6 + 40_000, seen * 0.6 * (GROUPS.length - 1), 45_000);
  council('bible', bible);
  add(!p.design, 3, bible + 25_000, bible * 2, 25_000);
  add(!p.plan, 5 + Math.ceil(minutes / 14), seen + bible + 60_000, (seen + bible) * 2 + bible * Math.ceil(minutes / 14), 12_000 + scenes * 1800);
  if (!madeBefore(p)) {
    add(!p.handoffs.mandate, 1, seen + bible + 12_000, 0, 4000);
    council('mandate', bible);
    add(!p.handoffs.outline, 5, (seen + bible) * 1.5 + 30_000, (seen + bible) * 3, 9000 + units * 2500);
    council('outline', bible + plan / 2);
    if (!passed(p, 'beats')) council('beats', bible + plan);
    add(!p.plan || staleVisuals(p).length > 0, Math.ceil(scenes / 6), seen + plan * 2, (seen + plan) * Math.ceil(scenes / 6), scenes * 900);
    if (!passed(p, 'treatment')) council('treatment', plan * 2);
  }
  council('plan', bible + plan);
  add(!p.design?.looks.length, Math.ceil(minutes / 14), bible + scenes * 900, bible * Math.ceil(minutes / 14), scenes * 1100);
  if (!madeBefore(p)) add(!p.design?.lookbook?.length || !p.design.movement?.length, 1 + Math.ceil(scenes / 8), seen + script + 20_000, (seen + script) * Math.ceil(scenes / 8), 3000 + scenes * 450);
  council('design', bible + plan + script);
  add(p.drafts.length < scenes, scenes, bible + plan + scenes * 8000, (bible + plan) * scenes, scenes * 2200 + minutes * 420);
  add(!p.review.runs.length, 10, bible + plan + 10 * (script + 2000), (bible + plan) * 10, 55_000);
  add(!consensus(p).approved, 14, (seen + bible + plan + script) * 2, (seen + bible + plan + script) * 9, 80_000);
  add(!p.guide, Math.ceil(scenes / 6), script * 2 + scenes * 600, 0, scenes * 1100);
  council('guide', script * 3);
  const todo = steps.filter((x) => x.on);
  const sum = (k: 'calls' | 'fresh' | 'cached' | 'output') => todo.reduce((n, x) => n + x[k], 0);
  const output = sum('output') * effort;
  const c = costOf(s, { input: sum('fresh'), cachedInput: sum('cached'), cacheWrite: 0, output });
  return {
    calls: sum('calls'), input: Math.round(sum('fresh') + sum('cached')), output: Math.round(output), costLow: c === null ? null : c * 0.5, costHigh: c === null ? null : c * 2.5,
    note: `This is everything still to do, with one or two rounds of review at each step. It is a rough guess, because nobody knows yet how much the agents will correct. ${p.meta.spendLimit ? `The work stops at the project limit of $${p.meta.spendLimit}.` : 'This project has no spending limit.'} Each step is saved, so you can stop at any point.`,
  };
}
