import { checkDecision, type GuardOptions } from './guard.js';
import type { Agent, AgentDecision, Candidate, DecisionCase, RunRecord } from './types.js';

export interface RunOptions {
  /** Name for this agent version, such as "v2-client-history". */
  label: string;
  guard?: GuardOptions;
  /**
   * Who to use when the agent's pick is rejected or the agent fails.
   * Default: the first candidate, since `candidates` is in rule order.
   */
  fallback?: (c: DecisionCase) => string;
  /** How many cases to decide at once. Default 4. Use 1 for strict ordering. */
  concurrency?: number;
  /** Give up on a single decision after this long. Default: no limit. */
  timeoutMs?: number;
}

const firstCandidate = (c: DecisionCase): string => {
  const first = c.candidates[0];
  if (!first) throw new Error(`case ${c.id} has no candidates`);
  return first.id;
};

function withTimeout<T>(p: Promise<T>, ms: number | undefined): Promise<T> {
  if (!ms) return p;
  let timer: NodeJS.Timeout | undefined;
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

/** Decide one case: call the agent, check its reason, fall back if it fails. */
export async function decideOne(c: DecisionCase, agent: Agent, opts: RunOptions): Promise<RunRecord> {
  const fallback = opts.fallback ?? firstCandidate;
  const started = performance.now();
  let decision: AgentDecision | null = null;
  let error: string | undefined;
  try {
    decision = await withTimeout(Promise.resolve().then(() => agent(c)), opts.timeoutMs);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const latencyMs = Math.round(performance.now() - started);

  const guard = decision
    ? checkDecision(decision, c.candidates, opts.guard)
    : { ok: false as const, code: 'agent_error' as const, mentioned: [] };
  const picked: Candidate | undefined = decision ? c.candidates[decision.pick - 1] : undefined;
  const agentPickId = picked && Number.isInteger(decision?.pick) ? picked.id : null;
  const finalPickId = guard.ok && agentPickId ? agentPickId : fallback(c);

  const rec: RunRecord = {
    caseId: c.id,
    label: opts.label,
    agent: decision,
    agentPickId,
    guard,
    finalPickId,
    source: guard.ok && agentPickId ? 'agent' : 'fallback',
    latencyMs,
  };
  if (c.segment !== undefined) rec.segment = c.segment;
  if (c.humanPick !== undefined) rec.humanPick = c.humanPick;
  if (error !== undefined) rec.error = error;
  if (decision?.ranking) {
    rec.rankingIds = decision.ranking
      .map((n) => c.candidates[n - 1]?.id)
      .filter((id): id is string => typeof id === 'string');
  }
  return rec;
}

/**
 * Run an agent over a set of cases in shadow mode: nothing it decides is acted
 * on, every decision is recorded beside what the person chose. Results come
 * back in case order regardless of concurrency.
 */
export async function runShadow(
  cases: readonly DecisionCase[],
  agent: Agent,
  opts: RunOptions,
): Promise<RunRecord[]> {
  const out = new Array<RunRecord>(cases.length);
  const width = Math.max(1, Math.min(opts.concurrency ?? 4, cases.length));
  let next = 0;
  const worker = async () => {
    while (next < cases.length) {
      const i = next++;
      out[i] = await decideOne(cases[i] as DecisionCase, agent, opts);
    }
  };
  await Promise.all(Array.from({ length: width }, worker));
  return out;
}
