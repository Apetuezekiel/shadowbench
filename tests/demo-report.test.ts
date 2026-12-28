import { describe, expect, it } from 'vitest';
import { demoAgentV1, demoAgentV2, generateDemoCases } from '../src/demo.js';
import { compareRuns, summarize } from '../src/metrics.js';
import { renderReport } from '../src/report.js';
import { runShadow } from '../src/runner.js';
import type { DecisionCase, RunRecord } from '../src/types.js';

describe('demo data', () => {
  it('is deterministic for a seed and changes with the seed', () => {
    const a = JSON.stringify(generateDemoCases({ seed: 3, cases: 50 }));
    expect(JSON.stringify(generateDemoCases({ seed: 3, cases: 50 }))).toBe(a);
    expect(JSON.stringify(generateDemoCases({ seed: 4, cases: 50 }))).not.toBe(a);
  });

  it('gives every case a human pick that is one of its candidates', () => {
    for (const c of generateDemoCases()) {
      expect(c.candidates.map((x) => x.id)).toContain(c.humanPick);
    }
  });

  it('guard rejects exactly the injected id mix-ups and nothing else', async () => {
    // Ground truth, independent of the guard: the demo agents plant a mix-up
    // by picking their second choice while writing the reason for the first.
    const cases = generateDemoCases();
    for (const agent of [demoAgentV1, demoAgentV2]) {
      const recs = await runShadow(cases, agent, { label: 'x' });
      const planted = recs.filter((r) => r.agent && r.agent.ranking && r.agent.pick !== r.agent.ranking[0]);
      const rejected = recs.filter((r) => !r.guard.ok);
      expect(planted.length).toBeGreaterThan(0);
      expect(rejected.map((r) => r.caseId)).toEqual(planted.map((r) => r.caseId));
      expect(new Set(rejected.map((r) => r.guard.code))).toEqual(new Set(['reason_names_other']));
    }
  });

  it('shows v2 beating v1 on returning clients, where client history matters', async () => {
    const cases = generateDemoCases();
    const s1 = summarize(await runShadow(cases, demoAgentV1, { label: 'v1' }));
    const s2 = summarize(await runShadow(cases, demoAgentV2, { label: 'v2' }));
    const ret = (s: typeof s1) => s.bySegment.find((b) => b.segment === 'returning client')?.agreement.rate ?? 0;
    expect(ret(s2) - ret(s1)).toBeGreaterThan(0.1);
  });
});

describe('renderReport', () => {
  const hostile = '<script>alert(1)</script>';
  const cases: DecisionCase[] = [
    {
      id: 'c1',
      candidates: [
        { id: 'a', name: `Ada ${hostile}` },
        { id: 'b', name: 'Bola "Quote" Ade' },
      ],
      humanPick: 'a',
      segment: `seg ${hostile}`,
    },
  ];
  const rec: RunRecord = {
    caseId: 'c1',
    label: `v1 ${hostile}`,
    segment: `seg ${hostile}`,
    agent: { pick: 1, reason: `Bola "Quote" Ade ${hostile}` },
    agentPickId: 'a',
    guard: { ok: false, code: 'reason_names_other', mentioned: ['b'] },
    finalPickId: 'a',
    source: 'fallback',
    humanPick: 'a',
    latencyMs: 3,
  };

  it('escapes every piece of untrusted text', () => {
    const html = renderReport({ runs: [{ summary: summarize([rec]), records: [rec] }], cases, title: hostile });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('lists the rejected pick and highlights the name the reason used', () => {
    const html = renderReport({ runs: [{ summary: summarize([rec]), records: [rec] }], cases });
    expect(html).toContain('Reason names someone else');
    expect(html).toContain('<mark>Bola &quot;Quote&quot; Ade</mark>');
  });

  it('states the comparison verdict', () => {
    const r2 = { ...rec, label: 'v2', finalPickId: 'a' };
    const r1 = { ...rec, label: 'v1', finalPickId: 'b' };
    const html = renderReport({
      runs: [
        { summary: summarize([r1]), records: [r1] },
        { summary: summarize([r2]), records: [r2] },
      ],
      comparison: compareRuns([r1], [r2]),
    });
    expect(html).toMatch(/Verdict: <span class="verdict no-clear-change">no clear change<\/span>/);
  });
});
