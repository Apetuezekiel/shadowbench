/** Two-sided 95% normal quantile. */
export const Z95 = 1.959963984540054;

export interface Interval {
  low: number;
  high: number;
}

/**
 * Wilson score interval for a proportion. Unlike the textbook p ± z·se, it
 * stays inside [0, 1] and behaves at small n and at 0% or 100%.
 */
export function wilson(successes: number, n: number, z = Z95): Interval {
  if (n === 0) return { low: 0, high: 1 };
  const p = successes / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  // At 0% or 100% the bound is exact; pin it so float rounding cannot drift past the estimate.
  return {
    low: successes === 0 ? 0 : Math.max(0, centre - half),
    high: successes === n ? 1 : Math.min(1, centre + half),
  };
}

function logChoose(n: number, k: number): number {
  let s = 0;
  for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i);
  return s;
}

/**
 * Exact two-sided McNemar test on the discordant pairs of a paired comparison:
 * `b` cases only the old version got right, `c` cases only the new one did.
 * Under "no real difference" each discordant case is a fair coin.
 */
export function mcnemarExact(b: number, c: number): number {
  const n = b + c;
  if (n === 0) return 1;
  const k = Math.min(b, c);
  let tail = 0;
  for (let i = 0; i <= k; i++) tail += Math.exp(logChoose(n, i) - n * Math.LN2);
  return Math.min(1, 2 * tail);
}

/**
 * 95% interval for the change in agreement between two versions scored on the
 * same cases (paired Wald interval on the difference of proportions).
 */
export function pairedDiffInterval(b: number, c: number, n: number, z = Z95): Interval {
  if (n === 0) return { low: 0, high: 0 };
  const diff = (c - b) / n;
  const se = Math.sqrt(Math.max(0, b + c - ((c - b) ** 2) / n)) / n;
  return { low: Math.max(-1, diff - z * se), high: Math.min(1, diff + z * se) };
}

/** Nearest-rank percentile of an unsorted list. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1] as number;
}
