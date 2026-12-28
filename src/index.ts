export type { Agent, AgentDecision, Candidate, DecisionCase, GuardCode, GuardResult, RunRecord } from './types.js';
export { checkDecision, mentionedIndexes, type GuardOptions } from './guard.js';
export { decideOne, runShadow, type RunOptions } from './runner.js';
export { summarize, compareRuns, type RunSummary, type Comparison, type Rate, type Verdict } from './metrics.js';
export { evaluateGate, type GateThresholds, type GateResult } from './gate.js';
export { renderReport, type ReportInput } from './report.js';
export { readJsonl, writeJsonl } from './io.js';
export { wilson, mcnemarExact, pairedDiffInterval } from './stats.js';
export { generateDemoCases, demoAgentV1, demoAgentV2 } from './demo.js';
