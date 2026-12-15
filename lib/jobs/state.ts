import type { Conditions } from "../conditions";

export type Job = "premarket" | "intraday" | "preclose" | "postclose" | "inbox";

export interface Decision {
  ticker: string; score: number; decision: "traded" | "simulated" | "skipped" | "failed"; reason: string; headline: string; url: string;
}

/** Everything one run knows. Written to runs.state_json at the end so a failed run can be inspected. */
export interface RunState {
  runId: string;
  job: Job;
  slot: number;
  today: string;
  dryRun: boolean;
  startedAt: string;
  conditionsVersion: number;
  conditions: Conditions;
  account: { equity: number; lastEquity: number; cash: number } | null;
  counts: { fetched: number; filings: number; eligible: number; analysed: number };
  dropped: Record<string, number>;
  decisions: Decision[];
  tradeIds: number[];
  /** Plain-language problems that belong in the report, e.g. a source that was down. */
  notes: string[];
  errors: string[];
  /** Sales and cancellations made by this run. */
  actions: string[];
  /** A position that must be sold by hand. Emailed at once. */
  urgent: string[];
  learned: number;
  llmCalls: number;
  costUsd: number;
}

export const drop = (s: RunState, why: string, n = 1) => { s.dropped[why] = (s.dropped[why] ?? 0) + n; };
