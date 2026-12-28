/** One option the agent (and the person) can choose from. */
export interface Candidate {
  /** Stable id from your own system. Never shown to the model. */
  id: string;
  /** Full display name. The guard looks for this in the agent's reason. */
  name: string;
  /** Other ways a reason may refer to this candidate, such as a first name. */
  aliases?: string[];
}

/** A past or live decision: the options on the table and what the person chose. */
export interface DecisionCase {
  id: string;
  /**
   * Candidates in fallback order: the order your plain-code rules would pick in.
   * The agent refers to them by 1-based number, so it cannot invent an id.
   */
  candidates: Candidate[];
  /** Id of the candidate the person actually picked. Omit while still waiting for it. */
  humanPick?: string;
  /** Optional label to break results down by, such as client tier or region. */
  segment?: string;
  /** Anything your agent needs to decide. Passed through untouched. */
  context?: Record<string, unknown>;
}

/** What an agent returns. It names a candidate by number, never by id. */
export interface AgentDecision {
  /** 1-based index into `case.candidates`. */
  pick: number;
  /** The agent's stated reason. Checked against the pick by the guard. */
  reason: string;
  /** Optional full ranking, 1-based, best first. Enables top-k agreement. */
  ranking?: number[];
}

export type Agent = (c: DecisionCase) => AgentDecision | Promise<AgentDecision>;

export type GuardCode =
  | 'ok'
  /** The pick number is not one of the candidates. */
  | 'pick_out_of_range'
  /** The reason is empty. */
  | 'empty_reason'
  /** The reason names other candidates but not the one picked: the dangerous mismatch. */
  | 'reason_names_other'
  /** The reason names no candidate at all. */
  | 'reason_names_nobody'
  /** The agent threw or timed out, so there is no decision to check. */
  | 'agent_error';

export interface GuardResult {
  ok: boolean;
  code: GuardCode;
  /** Ids of candidates the reason mentions, in order of first mention. */
  mentioned: string[];
}

/** One line of a run log (JSONL): what the agent said, what was used, what the person did. */
export interface RunRecord {
  caseId: string;
  label: string;
  segment?: string;
  /** Raw agent output, or null if the agent threw. */
  agent: AgentDecision | null;
  /** Id the agent picked, if the number was valid. */
  agentPickId: string | null;
  guard: GuardResult;
  /** Id actually used: the agent's pick if the guard passed, else the fallback. */
  finalPickId: string;
  source: 'agent' | 'fallback';
  /** Ids in the agent's ranking order, if it gave one. */
  rankingIds?: string[];
  humanPick?: string;
  error?: string;
  latencyMs: number;
}
