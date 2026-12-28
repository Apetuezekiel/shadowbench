# shadowbench

[![CI](https://github.com/Apetuezekiel/shadowbench/actions/workflows/ci.yml/badge.svg)](https://github.com/Apetuezekiel/shadowbench/actions/workflows/ci.yml)

Run an AI agent in **shadow mode** beside the people who make the call today, and find out, with numbers you can defend, whether it is ready to make the call itself.

- **Agreement with confidence intervals.** How often the agent picks what the person picked, with a 95% interval, overall and by segment.
- **A reason/choice guard.** The agent picks by candidate number, and the pick stands only if its own reason names that person. A pick whose reason describes someone else is rejected, and a fixed fallback order decides instead.
- **Paired comparison of versions.** Replay the same past cases through a new prompt or model, and get a verdict that separates a real improvement from noise.
- **A CI gate.** Fail a pull request if agreement drops, the guard rejects too much, or the run is too small to judge.
- **A one-file HTML report** you can attach to a PR or send to the people whose decisions you are measuring.

TypeScript, zero runtime dependencies, works with any agent: an LLM call, a rules engine, or a script.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/report-dark.png">
  <img alt="shadowbench report: v2 agrees with people on 66.3% of decisions, up from 53.3%, with 95% confidence intervals per version and per segment" src="docs/report-light.png" width="820">
</picture>

## Why it exists

I built an AI agent that assigns freelancers to projects for an agency. Before it was allowed to assign anyone, it ran in shadow mode: it made a pick for every real project, and nothing happened with it except that I compared it with what the project manager actually did.

- **It agreed 52% of the time.** Most misses had one cause: managers keep the person a client already knows. After I gave the agent each client's history, a replay of the same projects agreed 66% of the time.
- **The agent went live after the shadow period.**
- **Reading its decision logs, I found that on 2 of 110 picks the model returned one person's id while its reason described someone else.** Either half could have been the real intent, so neither could be trusted. The fix was to make the model answer with candidate numbers, and reject any pick whose reason does not name that person.

shadowbench is a clean, general version of those checks, written from scratch so anyone can use them.

## Try it in 30 seconds

No model and no API key needed: the demo is a simulated assignment desk.

```bash
pnpm install && pnpm build
node dist/cli.js demo
```

```
Simulated assignment desk: 240 past decisions, people vs two agent versions.

  v1 skills only       agreement 53.3% (128/240, 95% CI 47.0% to 59.5%)  top-3 87.9%  guard rejections 5
  v2 + client history  agreement 66.3% (159/240, 95% CI 60.1% to 71.9%)  top-3 98.8%  guard rejections 3

  v2 + client history vs v1 skills only: +12.9 points (95% CI 6.0 to 19.8, p < 0.001, 240 paired, 53 fixed, 22 broken)  improved

  Guard caught case_0059: picked Diego Torres, but the reason says
    "Chen Wei rates 5/5 on motion and has 20 hours booked this week, the best balance on this shortlist."
    Fallback used instead: Chen Wei

  Wrote demo-output/report.html and the run logs beside it.
```

Then swap the two versions to see the gate block a regression:

```bash
node dist/cli.js gate demo-output/v1.jsonl --baseline demo-output/v2.jsonl
```

```
  v1 skills only vs v2 + client history: -12.9 points (95% CI -19.8 to -6.0, p < 0.001, 240 paired, 22 fixed, 53 broken)  regressed
  FAIL: agreement fell 12.9 points against v2 + client history (p = 0.00045)
```

It exits with code 1, so CI fails.

**About the demo numbers.** They are simulated. People, clients and both agents are generated with a fixed seed. The simulation is shaped like the real case above (managers usually keep a client's freelancer), so the numbers land in a similar range, but they come from no real system or model. Every agent in the demo plants an id mix-up about 2% of the time, and a test checks that the guard rejects exactly those picks and nothing else.

## How it works

### 1. Your cases

A case is the shortlist and, once known, what the person picked. Candidates are listed in the order your plain-code rules would pick them, which doubles as the fallback order.

```json
{"id": "case_0059", "segment": "new client",
 "candidates": [{"id": "fl_04", "name": "Chen Wei", "aliases": ["Chen"]}, {"id": "fl_11", "name": "Diego Torres"}],
 "humanPick": "fl_04",
 "context": {"skill": "motion", "client": "Client Q"}}
```

### 2. Your agent

Any function that takes a case and returns a candidate **number**, a reason, and optionally a full ranking:

```ts
import type { Agent } from 'shadowbench';

export const decide: Agent = async (c) => {
  // call your model, your rules engine, anything
  return { pick: 2, reason: 'Diego Torres has the lightest week.', ranking: [2, 1] };
};
```

Numbers instead of ids means the model can never invent an id or pick someone who was not on the list. [`examples/llm-agent.mjs`](examples/llm-agent.mjs) wraps any OpenAI-compatible endpoint (a local Ollama model, DeepSeek or OpenAI). It numbers the candidates, fences the case text as data rather than instructions, and validates the reply.

### 3. The guard

`checkDecision` finds every candidate the reason mentions: full names and aliases, ignoring case and accents, on word boundaries, plus "candidate 2" and "#2". Then:

| Reason mentions | Result |
|---|---|
| the picked candidate (others too is fine: "Ada over Tunde") | accepted |
| other candidates but not the pick | rejected: `reason_names_other` |
| nobody | rejected: `reason_names_nobody` (configurable) |
| (pick is not a candidate number) | rejected: `pick_out_of_range` |
| (agent threw or timed out) | `agent_error` |

When two candidates share an alias (two people called Ada), that alias names neither of them. Overlapping matches go to the longest name, so "Ada Lin" never counts as a mention of "Ada Obi".

### 4. The numbers

- **Agreement** uses the Wilson score interval, which stays honest at small samples and near 0% or 100%.
- **Raw vs final agreement** shows what the guard and fallback changed.
- **Top-3** shows how often the person's pick was in the agent's top three, which matters if the agent will suggest rather than decide.
- **Version comparison is paired.** Both versions saw identical cases, so only the cases that flipped carry information. shadowbench counts fixed and broken cases and runs an exact McNemar test on them. This is far more sensitive than comparing two separate percentages, and it lists the flipped cases so you can read them.

## CLI

```
shadowbench demo    [--out dir] [--cases n] [--seed n]
shadowbench run     --cases cases.jsonl --agent agent.mjs --label v2 --out v2.jsonl [--concurrency n] [--timeout ms]
shadowbench report  run.jsonl [candidate.jsonl] [--cases cases.jsonl] [--out report.html]
shadowbench gate    run.jsonl [--baseline base.jsonl] [--min-agreement 0.6] [--max-rejections 0.05] [--min-scored n] [--allow-regression]
```

[`examples/gate-workflow.yml`](examples/gate-workflow.yml) is a GitHub Actions job that replays past cases through the base branch's agent and the PR's agent, gates the PR, and uploads the report.

## Library

```ts
import { runShadow, summarize, compareRuns, evaluateGate, renderReport } from 'shadowbench';

const base = await runShadow(cases, currentAgent, { label: 'prod', concurrency: 8, timeoutMs: 20_000 });
const next = await runShadow(cases, candidateAgent, { label: 'next' });
const cmp = compareRuns(base, next);
const gate = evaluateGate(summarize(next), { minAgreement: 0.6, maxRejectionRate: 0.02 }, cmp);
```

Every decision is written as one JSON line (`RunRecord`): the raw agent output, the guard result, the pick actually used and where it came from, the person's pick and the latency. The log is the audit trail.

## What this shows

What this project is evidence of, for anyone reviewing my work:

- **Shipping AI into a real workflow without betting on it.** Shadow mode first, measured agreement before go-live, rules in code with the final say, and a fixed fallback whenever the model's output can't be trusted.
- **Evaluation done properly.** Confidence intervals rather than bare percentages, a paired test for version changes, per-segment breakdowns that show *where* a change helped, and a CI gate so a prompt change cannot quietly make things worse.
- **Guardrails that come from a real failure,** not from a checklist: the reason/choice check exists because I saw a model's id and its explanation disagree in production.
- **Plain, dependency-free TypeScript** with strict types, a small public API, a CLI, a self-contained accessible report (light and dark, keyboard focus, escaped untrusted text), and CI on Node 20, 22 and 24.
- **Tests that have been seen to fail.** Each key check was confirmed by breaking the code it protects and watching the suite go red: turning the guard off, skipping regex escaping, dropping the longest-match rule, removing the two-sided factor in the McNemar test, removing HTML escaping, making the runner ignore the guard, and making the CLI gate always exit 0.

## Status and limits

- 61 tests, including end-to-end CLI runs against the built package. The LLM example is tested with a stubbed HTTP endpoint. It has not yet been run against a real model, so this repo makes no claim about any model's accuracy.
- Agreement measures matching people, not being right. People are sometimes wrong, so read the disagreements before treating a low number as a bad agent. That is what the "cases that changed" table is for.
- The guard proves the reason names the pick, not that the reason is true.
- The paired interval is a normal approximation. With very few flipped cases, trust the exact p-value over the interval.
- Not yet published to npm.

## Development

```bash
pnpm install
pnpm test        # builds, then runs the suite (CLI tests use the fresh build)
pnpm typecheck
```

MIT licensed.
