import type { AgentRun } from '../../shared/types';
import type { Ctx } from '../ai/ask';

/** Ends a run in an orderly way when its own budget is used. It is not a failure and nothing is lost. */
export class RunLimit extends Error {}

export function withinBudget(ctx: Pick<Ctx, 'project' | 'since'>, run: AgentRun | null) {
  if (!run) return;
  const p = ctx.project;
  const l = p.agents.limits;
  const used = p.usage.slice(run.usageFrom).filter((u) => run.artifact || u.stage === 'agents');
  const cost = used.reduce((n, u) => n + (u.cost ?? 0), 0);
  if (l.requests > 0 && used.length >= l.requests) throw new RunLimit(`This run has used its ${l.requests} requests.`);
  if (l.spend > 0 && cost >= l.spend) throw new RunLimit(`This run has used its budget of $${l.spend.toFixed(2)}.`);
  if (l.minutes > 0 && Date.now() - ctx.since > l.minutes * 60_000) throw new RunLimit(`This run has used its ${l.minutes} minutes.`);
}
