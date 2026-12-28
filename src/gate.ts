import type { Comparison, RunSummary } from './metrics.js';

export interface GateThresholds {
  /** Fail if final agreement is below this (0 to 1). */
  minAgreement?: number;
  /** Fail if the guard rejects more than this share of decisions (0 to 1). */
  maxRejectionRate?: number;
  /** Fail if the comparison against a baseline is a clear regression. Default true. */
  failOnRegression?: boolean;
  /** Fail if fewer than this many decisions were scored, so a tiny run cannot pass. */
  minScored?: number;
}

export interface GateResult {
  pass: boolean;
  failures: string[];
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

/** Turn a run (and optionally its comparison to a baseline) into pass or fail. */
export function evaluateGate(summary: RunSummary, thresholds: GateThresholds, comparison?: Comparison): GateResult {
  const failures: string[] = [];
  if (thresholds.minScored !== undefined && summary.scored < thresholds.minScored) {
    failures.push(`only ${summary.scored} scored decisions, need at least ${thresholds.minScored}`);
  }
  if (thresholds.minAgreement !== undefined && summary.agreement.rate < thresholds.minAgreement) {
    failures.push(`agreement ${pct(summary.agreement.rate)} is below the minimum ${pct(thresholds.minAgreement)}`);
  }
  if (thresholds.maxRejectionRate !== undefined && summary.rejections.rate > thresholds.maxRejectionRate) {
    failures.push(
      `guard rejected ${pct(summary.rejections.rate)} of decisions, above the maximum ${pct(thresholds.maxRejectionRate)}`,
    );
  }
  if (comparison && (thresholds.failOnRegression ?? true) && comparison.verdict === 'regressed') {
    failures.push(
      `agreement fell ${(-comparison.diff * 100).toFixed(1)} points against ${comparison.baseline} (p = ${comparison.pValue.toPrecision(2)})`,
    );
  }
  return { pass: failures.length === 0, failures };
}
