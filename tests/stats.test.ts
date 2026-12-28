import { describe, expect, it } from 'vitest';
import { mcnemarExact, pairedDiffInterval, percentile, wilson } from '../src/stats.js';

describe('wilson', () => {
  // Reference values from the closed-form Wilson interval (z = 1.96).
  it('matches published values', () => {
    const half = wilson(5, 10);
    expect(half.low).toBeCloseTo(0.2366, 4);
    expect(half.high).toBeCloseTo(0.7634, 4);
    const none = wilson(0, 10);
    expect(none.low).toBe(0);
    expect(none.high).toBeCloseTo(0.2775, 4);
  });

  it('stays within [0, 1] and contains the point estimate', () => {
    for (const [k, n] of [[0, 1], [1, 1], [3, 7], [99, 100], [110, 110]] as const) {
      const { low, high } = wilson(k, n);
      expect(low).toBeGreaterThanOrEqual(0);
      expect(high).toBeLessThanOrEqual(1);
      expect(low).toBeLessThanOrEqual(k / n);
      expect(high).toBeGreaterThanOrEqual(k / n);
    }
  });

  it('is the uninformative [0, 1] with no data', () => {
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
  });
});

describe('mcnemarExact', () => {
  it('matches hand-computed binomial tails', () => {
    // 6 discordant, all one way: 2 * (1/2)^6
    expect(mcnemarExact(0, 6)).toBeCloseTo(0.03125, 10);
    // 10 discordant, 1 vs 9: 2 * (C(10,0) + C(10,1)) / 2^10
    expect(mcnemarExact(1, 9)).toBeCloseTo(22 / 1024, 10);
    // Symmetric in b and c
    expect(mcnemarExact(9, 1)).toBeCloseTo(mcnemarExact(1, 9), 12);
  });

  it('caps at 1 and handles no discordant pairs', () => {
    expect(mcnemarExact(5, 5)).toBe(1);
    expect(mcnemarExact(0, 0)).toBe(1);
  });

  it('stays finite for large counts', () => {
    const p = mcnemarExact(400, 600);
    expect(p).toBeGreaterThan(0);
    expect(p).toBeLessThan(1e-9);
  });
});

describe('pairedDiffInterval', () => {
  it('is centred on (c - b) / n', () => {
    const { low, high } = pairedDiffInterval(10, 30, 200);
    expect((low + high) / 2).toBeCloseTo(0.1, 10);
    expect(low).toBeGreaterThan(0);
  });

  it('is zero width with no changes', () => {
    expect(pairedDiffInterval(0, 0, 50)).toEqual({ low: 0, high: 0 });
  });
});

describe('percentile', () => {
  it('uses nearest rank', () => {
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(percentile([5, 1, 3, 2, 4], 95)).toBe(5);
    expect(percentile([], 50)).toBe(0);
  });
});
