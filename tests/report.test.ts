import { describe, expect, it } from "vitest";
import { DEFAULT_CONDITIONS } from "../lib/conditions";
import { buildReport, type ReportData } from "../lib/email/report";
import type { RunState } from "../lib/jobs/state";

const state = (o: Partial<RunState> = {}): RunState => ({
  runId: "r", job: "premarket", slot: 1, today: "2026-12-15", dryRun: false, startedAt: "", conditionsVersion: 1, conditions: DEFAULT_CONDITIONS,
  account: null, counts: { fetched: 214, filings: 30, eligible: 90, analysed: 90 }, dropped: {}, decisions: [], tradeIds: [], notes: [], errors: [], actions: [], urgent: [], learned: 0, llmCalls: 0, costUsd: 0.05, ...o,
});
const data = (o: Partial<ReportData> = {}): ReportData => ({
  state: state(), dayNumber: 2, practice: false, equity: 100_000, dayPnl: 0, totalReturnPct: 0, spyReturnPct: null, cashPct: 100, completed: 0,
  openPositions: 0, newTrades: [], earlierTrades: [], otherActivity: [], closed: [], trustChanges: [], rulesSummary: "v1", minScore: 0.45, costRecentUsd: 0.05, costToDateUsd: 0.1, usdInr: 85, ...o,
});

describe("evening report", () => {
  it("explains a quiet day with the best rejected idea", () => {
    const s = state({ decisions: [{ ticker: "XYZ", score: 0.31, decision: "skipped", reason: "score 0.31 is below the minimum 0.45", headline: "h", url: "https://x.test" }] });
    const r = buildReport(data({ state: s }));
    expect(r.subject).toBe("Anchorline pilot — Day 2 report — Tue, 15 Dec 2026 (0 new trades)");
    expect(r.text).toContain("Scanned 214 news articles and 30 SEC filings");
    expect(r.text).toContain("XYZ (score 0.31, minimum 0.45)");
  });
  it("gives the real reason when the kill switch stopped the run", () => {
    const r = buildReport(data({ state: state({ counts: { fetched: 0, filings: 0, eligible: 0, analysed: 0 }, notes: ["No new trades were considered: kill switch is on."] }) }));
    expect(r.text).toContain("No trades. No new trades were considered: kill switch is on.");
    expect(r.text).not.toContain("Scanned 0");
  });
  it("escapes news text and keeps the link in both versions", () => {
    const r = buildReport(data({ newTrades: [{ ticker: "ACME", qty: 5, positionPct: 6, why: "<script>x</script>", url: "https://n.test/a?b=1&c=2", source: "n.test", exit: "e" }] }));
    expect(r.html).not.toContain("<script>");
    expect(r.html).toContain('href="https://n.test/a?b=1&amp;c=2"');
    expect(r.text).toContain("https://n.test/a?b=1&c=2");
  });
  it("labels practice runs", () => expect(buildReport(data({ practice: true })).subject).toMatch(/^\[PRACTICE\]/));
});
