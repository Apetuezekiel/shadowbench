import { describe, expect, it } from 'vitest';
import { evaluateGate } from '../src/gate.js';
import { compareRuns, summarize } from '../src/metrics.js';
import { runShadow } from '../src/runner.js';
import type { Agent, DecisionCase, RunRecord } from '../src/types.js';

const cands = [
  { id: 'a', name: 'Ada Okafor' },
  { id: 't', name: 'Tunde Bakare' },
  { id: 'm', name: 'Maria Silva' },
];
const mk = (id: string, humanPick: string, segment = 'x'): DecisionCase => ({ id, candidates: cands, humanPick, segment });

describe('runShadow', () => {
  it('uses the agent pick when the guard passes', async () => {
    const [r] = await runShadow([mk('c1', 't')], () => ({ pick: 2, reason: 'Tunde Bakare is free' }), { label: 'v' });
    expect(r).toMatchObject({ agentPickId: 't', finalPickId: 't', source: 'agent', humanPick: 't', segment: 'x' });
  });

  it('falls back to the first candidate when the reason names someone else', async () => {
    const [r] = await runShadow([mk('c1', 't')], () => ({ pick: 2, reason: 'Maria Silva is free' }), { label: 'v' });
    expect(r).toMatchObject({ agentPickId: 't', finalPickId: 'a', source: 'fallback' });
    expect(r?.guard.code).toBe('reason_names_other');
  });

  it('uses a custom fallback', async () => {
    const [r] = await runShadow([mk('c1', 't')], () => ({ pick: 9, reason: 'x' }), {
      label: 'v',
      fallback: () => 'm',
    });
    expect(r).toMatchObject({ agentPickId: null, finalPickId: 'm', source: 'fallback' });
  });

  it('records an agent that throws as agent_error and falls back', async () => {
    const [r] = await runShadow(
      [mk('c1', 'a')],
      () => {
        throw new Error('model unavailable');
      },
      { label: 'v' },
    );
    expect(r).toMatchObject({ agent: null, finalPickId: 'a', source: 'fallback', error: 'model unavailable' });
    expect(r?.guard.code).toBe('agent_error');
  });

  it('times out a slow agent', async () => {
    const slow: Agent = () => new Promise((res) => setTimeout(() => res({ pick: 1, reason: 'Ada Okafor' }), 200));
    const [r] = await runShadow([mk('c1', 'a')], slow, { label: 'v', timeoutMs: 20 });
    expect(r?.guard.code).toBe('agent_error');
    expect(r?.error).toMatch(/timed out/);
  });

  it('returns records in case order whatever order decisions finish in', async () => {
    const cases = Array.from({ length: 12 }, (_, i) => mk(`c${i}`, 'a'));
    const agent: Agent = (c) =>
      new Promise((res) => setTimeout(() => res({ pick: 1, reason: 'Ada Okafor' }), (12 - Number(c.id.slice(1))) * 3));
    const out = await runShadow(cases, agent, { label: 'v', concurrency: 5 });
    expect(out.map((r) => r.caseId)).toEqual(cases.map((c) => c.id));
  });

  it('maps a ranking to ids and drops numbers that are not candidates', async () => {
    const [r] = await runShadow([mk('c1', 'a')], () => ({ pick: 1, reason: 'Ada Okafor', ranking: [1, 7, 3] }), {
      label: 'v',
    });
    expect(r?.rankingIds).toEqual(['a', 'm']);
  });
});

/** Hand-built run: `pattern` is one char per case, A = agent right, W = agent wrong, R = rejected. */
function fakeRun(label: string, pattern: string): RunRecord[] {
  return [...pattern].map((ch, i) => {
    const rejected = ch === 'R';
    const right = ch === 'A';
    return {
      caseId: `c${i}`,
      label,
      segment: i % 2 ? 'odd' : 'even',
      agent: { pick: 1, reason: 'x', ranking: [1, 2, 3] },
      agentPickId: right ? 'h' : 'o',
      guard: rejected
        ? { ok: false, code: 'reason_names_other', mentioned: [] }
        : { ok: true, code: 'ok', mentioned: [] },
      finalPickId: rejected ? 'f' : right ? 'h' : 'o',
      source: rejected ? 'fallback' : 'agent',
      rankingIds: right ? ['h', 'o'] : ['o', 'p', 'q', 'h'],
      humanPick: 'h',
      latencyMs: i,
    };
  });
}

describe('summarize', () => {
  it('counts agreement, rejections and segments', () => {
    const s = summarize(fakeRun('v1', 'AAWRAW'));
    expect(s.total).toBe(6);
    expect(s.agreement).toMatchObject({ hits: 3, n: 6, rate: 0.5 });
    expect(s.rejections).toMatchObject({ hits: 1, n: 6 });
    expect(s.rejectionsByCode).toEqual({ reason_names_other: 1 });
    expect(s.fallbackAgreement).toMatchObject({ hits: 0, n: 1 });
    expect(s.top3).toMatchObject({ hits: 3, n: 6 });
    expect(s.bySegment.map((b) => [b.segment, b.agreement.hits, b.agreement.n])).toEqual([
      ['even', 2, 3],
      ['odd', 1, 3],
    ]);
  });

  it('leaves unscored decisions out of agreement but counts them in rejections', () => {
    const recs = fakeRun('v1', 'AR');
    delete recs[1]?.humanPick;
    const s = summarize(recs);
    expect(s.scored).toBe(1);
    expect(s.agreement.n).toBe(1);
    expect(s.rejections.n).toBe(2);
  });
});

describe('compareRuns', () => {
  it('pairs by case and counts fixed and broken', () => {
    const base = fakeRun('v1', 'AWWWWWWWWW' + 'A'.repeat(10));
    const cand = fakeRun('v2', 'WAAAAAAAAA' + 'A'.repeat(10));
    const cmp = compareRuns(base, cand);
    expect(cmp.paired).toBe(20);
    expect(cmp.fixed).toHaveLength(9);
    expect(cmp.broken).toEqual(['c0']);
    expect(cmp.diff).toBeCloseTo(8 / 20, 10);
    expect(cmp.pValue).toBeCloseTo(22 / 1024, 10);
    expect(cmp.verdict).toBe('improved');
  });

  it('calls a mirror-image change a regression', () => {
    const cmp = compareRuns(fakeRun('v2', 'WAAAAAAAAA'), fakeRun('v1', 'AWWWWWWWWW'));
    expect(cmp.verdict).toBe('regressed');
  });

  it('does not call a small change significant', () => {
    expect(compareRuns(fakeRun('a', 'AAWW'), fakeRun('b', 'AAAW')).verdict).toBe('no clear change');
  });

  it('counts cases present in only one run as unmatched', () => {
    const cmp = compareRuns(fakeRun('a', 'AAA'), fakeRun('b', 'AAAAA'));
    expect(cmp.paired).toBe(3);
    expect(cmp.unmatched).toBe(2);
  });
});

describe('evaluateGate', () => {
  const s = summarize(fakeRun('v', 'AAAAAAAWWR'));
  it('passes when every threshold holds', () => {
    expect(evaluateGate(s, { minAgreement: 0.6, maxRejectionRate: 0.1, minScored: 10 })).toEqual({
      pass: true,
      failures: [],
    });
  });

  it('names each threshold that fails', () => {
    const g = evaluateGate(s, { minAgreement: 0.8, maxRejectionRate: 0.05, minScored: 50 });
    expect(g.pass).toBe(false);
    expect(g.failures).toHaveLength(3);
    expect(g.failures.join('\n')).toMatch(/below the minimum 80.0%/);
  });

  it('fails a clear regression unless allowed', () => {
    const cmp = compareRuns(fakeRun('v1', 'AAAAAAAAAA'), fakeRun('v2', 'WWWWWWWWWA'));
    expect(evaluateGate(s, {}, cmp).failures[0]).toMatch(/fell 90.0 points against v1/);
    expect(evaluateGate(s, { failOnRegression: false }, cmp).pass).toBe(true);
  });
});
