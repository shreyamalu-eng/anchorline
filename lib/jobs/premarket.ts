import { workingCapPct } from "../conditions";
import { getConfig } from "../config";
import { sql } from "../db";
import { buildReport, type ReportTrade } from "../email/report";
import { learn } from "../learning/learn";
import { getDailyBars } from "../tools/alpaca";
import { hoursAgo, longDate } from "../time";
import { addDays, findTrades, loadContext, snapshot, START_EQUITY, type EntryContext } from "./entries";
import { exitDue } from "./exits";
import { resendFailed, sendAndLog } from "./notify";
import { reconcile } from "./reconcile";
import { noteMissedRun } from "./schedule";
import type { RunState } from "./state";

/** SPY's return since the close before the pilot began, so both sides start from the same moment. */
export async function spyReturnPct(pilotStart: string): Promise<number | null> {
  const bars = (await getDailyBars(["SPY"], addDays(pilotStart, -7), hoursAgo(0.4))).SPY ?? [];
  const base = bars.filter((b) => b.t.slice(0, 10) < pilotStart).at(-1);
  const last = bars.at(-1);
  return base && last ? (last.c / base.c - 1) * 100 : null;
}

export async function premarket(s: RunState): Promise<void> {
  await resendFailed(s);
  await reconcile(s);
  await learn(s);
  let x = await loadContext(s, "premarket");
  await noteMissedRun(s, x.calendar);
  await exitDue(s, s.conditions, { calendar: x.calendar, pilotEnd: getConfig().PILOT_END }, { overdueOnly: true });
  if (s.actions.length) x = await loadContext(s, "premarket");
  try {
    await findTrades(s, x, { windowHours: 18, minMovePct: 0.5 });
  } catch (err) {
    // The report must go out every evening, including the evening something broke.
    s.errors.push((err as Error).message);
    s.notes.push("A technical problem stopped the search for new trades tonight. Existing positions keep their stop-losses.");
  }
  await snapshot(s);
  await sendReport(s, x);
}

async function sendReport(s: RunState, x: EntryContext) {
  const c = getConfig();
  const [last] = await sql`select max(created_at) as at from emails where classification = 'daily_report' and status = 'sent'`;
  const since = last?.at ? new Date(last.at).toISOString() : hoursAgo(24);
  const [trades, closed, learned, runs, cost, spy] = await Promise.all([
    sql`select t.id, t.ticker, t.qty, t.position_pct, t.reason, t.take_profit, t.stop_loss, to_char(t.hold_until, 'YYYY-MM-DD') as hold_until, n.url, n.source
        from trades t join news_items n on n.id = t.news_item_id
        where t.id = any(${s.tradeIds}) or (t.status in ('pending','open','closed') and t.created_at > ${since}) order by t.id`,
    sql`select t.ticker, t.pnl, t.return_pct, t.excess_return_pct, t.exit_reason, n.url from trades t join news_items n on n.id = t.news_item_id
        where t.status = 'closed' and t.exit_at > ${since} order by t.exit_at`,
    sql`select why from trust_history where created_at > ${since} order by id`,
    sql`select state_json->'notes' as notes, state_json->'actions' as actions from runs
        where dry_run = ${s.dryRun} and id <> ${s.runId} and not forced and job <> 'premarket' and finished_at > ${since} order by started_at`,
    sql`select coalesce(sum(cost_usd), 0)::float as total, coalesce(sum(cost_usd) filter (where created_at > ${since}), 0)::float as recent from llm_calls`,
    spyReturnPct(c.PILOT_START).catch(() => null),
  ]);
  const row = (t: Record<string, any>): ReportTrade => ({
    ticker: t.ticker, qty: t.qty, positionPct: t.position_pct, url: t.url, source: t.source,
    why: /because ([\s\S]*?) Exit:/.exec(t.reason)?.[1]?.replace(/^./, (ch: string) => ch.toUpperCase()) ?? t.reason,
    exit: `$${Number(t.take_profit).toFixed(2)} target, $${Number(t.stop_loss).toFixed(2)} stop, or by ${longDate(t.hold_until)}`,
  });
  const tonight = new Set(s.tradeIds);
  const k = s.conditions;
  const a = s.account!;
  const report = buildReport({
    state: s, dayNumber: x.dayNumber, practice: s.dryRun, equity: a.equity, dayPnl: a.equity - a.lastEquity,
    totalReturnPct: (a.equity / START_EQUITY - 1) * 100, spyReturnPct: spy, cashPct: (a.cash / a.equity) * 100,
    completed: x.completed, openPositions: x.positions.length,
    newTrades: trades.filter((t) => tonight.has(Number(t.id))).map(row),
    earlierTrades: trades.filter((t) => !tonight.has(Number(t.id))).map(row),
    closed: closed.map((t) => ({ ticker: t.ticker, pnl: Number(t.pnl), returnPct: t.return_pct, excessPct: t.excess_return_pct, exitReason: t.exit_reason, url: t.url })),
    otherActivity: [...runs.flatMap((r) => [...(r.actions ?? []), ...(r.notes ?? [])] as string[]), ...s.actions],
    trustChanges: learned.map((l) => l.why as string), minScore: x.minScore,
    rulesSummary: `Version ${s.conditionsVersion}: at most ${k.max_position_pct}% in one stock (we size to ${workingCapPct(k).toFixed(2)}%), at least ${k.cash_floor_pct}% cash, every position sold within ${k.max_hold_trading_days} trading days.${k.report_extra_notes ? ` ${k.report_extra_notes}` : ""}`,
    costRecentUsd: cost[0]!.recent as number, costToDateUsd: cost[0]!.total as number, usdInr: c.USD_INR, dashboardUrl: c.DASHBOARD_URL,
  });
  // Practice reports stay with the operator: Karthik must never receive trades that did not happen.
  await sendAndLog(s.runId, s.dryRun ? "practice_report" : "daily_report", { to: s.dryRun ? c.GMAIL_ADDRESS : c.REPORT_TO, ...report });
}
