import { mcnemarExact, pairedDiffInterval, percentile, wilson, type Interval } from './stats.js';
import type { GuardCode, RunRecord } from './types.js';

export interface Rate {
  hits: number;
  n: number;
  rate: number;
  ci: Interval;
}

const rate = (hits: number, n: number): Rate => ({ hits, n, rate: n ? hits / n : 0, ci: wilson(hits, n) });

export interface RunSummary {
  label: string;
  /** Decisions logged. */
  total: number;
  /** Decisions that have a human pick to score against. */
  scored: number;
  /** Final pick (after the guard and fallback) matched the person. */
  agreement: Rate;
  /** The agent's own pick matched the person, before the guard. */
  rawAgreement: Rate;
  /** Person's pick was in the agent's top 3. Only over decisions with a ranking. */
  top3: Rate | null;
  /** Share of all decisions the guard rejected (including agent errors). */
  rejections: Rate;
  rejectionsByCode: Partial<Record<GuardCode, number>>;
  /** Of the rejected picks, how many would have matched the person anyway. */
  rejectedButMatched: number;
  /** Agreement of the fallback order on the decisions it handled. */
  fallbackAgreement: Rate;
  bySegment: Array<{ segment: string; agreement: Rate }>;
  latencyMs: { p50: number; p95: number };
}

export function summarize(records: readonly RunRecord[]): RunSummary {
  const label = records[0]?.label ?? 'run';
  const scored = records.filter((r) => r.humanPick !== undefined);
  const agree = scored.filter((r) => r.finalPickId === r.humanPick).length;
  const raw = scored.filter((r) => r.agentPickId === r.humanPick).length;

  const ranked = scored.filter((r) => r.rankingIds && r.rankingIds.length > 0);
  const top3Hits = ranked.filter((r) => (r.rankingIds as string[]).slice(0, 3).includes(r.humanPick as string)).length;

  const rejected = records.filter((r) => !r.guard.ok);
  const byCode: Partial<Record<GuardCode, number>> = {};
  for (const r of rejected) byCode[r.guard.code] = (byCode[r.guard.code] ?? 0) + 1;
  const rejectedButMatched = rejected.filter((r) => r.humanPick !== undefined && r.agentPickId === r.humanPick).length;

  const fb = scored.filter((r) => r.source === 'fallback');
  const fbHits = fb.filter((r) => r.finalPickId === r.humanPick).length;

  const segs = new Map<string, { hits: number; n: number }>();
  for (const r of scored) {
    if (r.segment === undefined) continue;
    const s = segs.get(r.segment) ?? { hits: 0, n: 0 };
    s.n++;
    if (r.finalPickId === r.humanPick) s.hits++;
    segs.set(r.segment, s);
  }
  const lat = records.map((r) => r.latencyMs);

  return {
    label,
    total: records.length,
    scored: scored.length,
    agreement: rate(agree, scored.length),
    rawAgreement: rate(raw, scored.length),
    top3: ranked.length ? rate(top3Hits, ranked.length) : null,
    rejections: rate(rejected.length, records.length),
    rejectionsByCode: byCode,
    rejectedButMatched,
    fallbackAgreement: rate(fbHits, fb.length),
    bySegment: [...segs.entries()]
      .map(([segment, s]) => ({ segment, agreement: rate(s.hits, s.n) }))
      .sort((a, b) => b.agreement.n - a.agreement.n || a.segment.localeCompare(b.segment)),
    latencyMs: { p50: percentile(lat, 50), p95: percentile(lat, 95) },
  };
}

export type Verdict = 'improved' | 'regressed' | 'no clear change';

export interface Comparison {
  baseline: string;
  candidate: string;
  /** Cases scored in both runs. */
  paired: number;
  /** Cases in one run but not the other; reported, not scored. */
  unmatched: number;
  baselineAgreement: Rate;
  candidateAgreement: Rate;
  /** Candidate minus baseline, as a proportion. */
  diff: number;
  diffCi: Interval;
  /** Exact McNemar p-value on the cases that changed. */
  pValue: number;
  verdict: Verdict;
  /** Baseline wrong, candidate right. */
  fixed: string[];
  /** Baseline right, candidate wrong. */
  broken: string[];
}

/**
 * Compare two runs on the same cases. Because both versions saw identical
 * cases, only the cases that flipped carry information, which makes this far
 * more sensitive than comparing two independent agreement rates.
 */
export function compareRuns(
  baseline: readonly RunRecord[],
  candidate: readonly RunRecord[],
  alpha = 0.05,
): Comparison {
  const base = new Map(baseline.filter((r) => r.humanPick !== undefined).map((r) => [r.caseId, r]));
  const fixed: string[] = [];
  const broken: string[] = [];
  let paired = 0;
  let baseHits = 0;
  let candHits = 0;
  const seen = new Set<string>();
  for (const r of candidate) {
    if (r.humanPick === undefined) continue;
    const b = base.get(r.caseId);
    if (!b) continue;
    seen.add(r.caseId);
    paired++;
    const bOk = b.finalPickId === b.humanPick;
    const cOk = r.finalPickId === r.humanPick;
    if (bOk) baseHits++;
    if (cOk) candHits++;
    if (bOk && !cOk) broken.push(r.caseId);
    if (!bOk && cOk) fixed.push(r.caseId);
  }
  const scoredCand = candidate.filter((r) => r.humanPick !== undefined).length;
  const unmatched = base.size - seen.size + (scoredCand - seen.size);
  const diff = paired ? (fixed.length - broken.length) / paired : 0;
  const pValue = mcnemarExact(broken.length, fixed.length);
  const verdict: Verdict = pValue < alpha ? (diff > 0 ? 'improved' : 'regressed') : 'no clear change';

  return {
    baseline: baseline[0]?.label ?? 'baseline',
    candidate: candidate[0]?.label ?? 'candidate',
    paired,
    unmatched,
    baselineAgreement: rate(baseHits, paired),
    candidateAgreement: rate(candHits, paired),
    diff,
    diffCi: pairedDiffInterval(broken.length, fixed.length, paired),
    pValue,
    verdict,
    fixed,
    broken,
  };
}
