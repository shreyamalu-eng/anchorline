import { workingCapPct } from "../conditions";
import { getConfig } from "../config";
import { sql } from "../db";
import { buildReport, type ReportTrade } from "../email/report";
import { sendEmail } from "../email/mailbox";
import { collect } from "../pipeline/collect";
import { decide } from "../pipeline/decide";
import { extract } from "../pipeline/extract";
import { pacedMinScore } from "../pipeline/score";
import { tradingHalted, type RiskState } from "../risk/engine";
import { getAccount, getAccountConfig, getCalendar, getClock, getDailyBars, getOrders, getPositions } from "../tools/alpaca";
import { hoursAgo, longDate } from "../time";
import type { RunState } from "./state";

const START_EQUITY = 100_000;
const MAX_ITEMS = 210; // 14 batches, leaving one model call spare under the cap of 15
const NEWS_WINDOW_HOURS = 18;
const MIN_PREMARKET_MOVE_PCT = 0.5;

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** SPY's return since the close before the pilot began, so both sides start from the same moment. */
async function spyReturnPct(pilotStart: string): Promise<number | null> {
  const bars = (await getDailyBars(["SPY"], addDays(pilotStart, -7), hoursAgo(0.4))).SPY ?? [];
  const base = bars.filter((b) => b.t.slice(0, 10) < pilotStart).at(-1);
  const last = bars.at(-1);
  return base && last ? (last.c / base.c - 1) * 100 : null;
}

export async function premarket(s: RunState): Promise<void> {
  const c = getConfig();
  const [account, settings, clock, positions, openOrders, calendar, killRow, counts] = await Promise.all([
    getAccount(), getAccountConfig(), getClock(), getPositions(), getOrders("open"),
    getCalendar(c.PILOT_START, addDays(c.PILOT_END, 14)),
    sql`select value from settings where key = 'kill_switch'`,
    sql`select count(*) filter (where status = 'closed')::int as completed,
          count(*) filter (where entry_date = ${s.today} and status in ('pending','open','closed'))::int as today from trades`,
  ]);
  if (settings.max_margin_multiplier !== "1" || !settings.no_shorting) throw new Error("margin or shorting is enabled on the account");
  s.account = { equity: account.equity, lastEquity: account.last_equity, cash: account.cash };
  const days = calendar.map((d) => d.date);
  const completed = counts[0]!.completed as number;

  const buys = openOrders.filter((o) => o.side === "buy");
  const bars = buys.length ? await getDailyBars(buys.map((o) => o.symbol!), addDays(s.today, -7), hoursAgo(0.4)) : {};
  // Market orders carry no price, so reserve their cost at the last close plus 5%.
  const pendingBuyNotional = buys.reduce((sum, o) => sum + (o.qty ?? 0) * (o.limit_price ?? (bars[o.symbol!]?.at(-1)?.c ?? Infinity) * 1.05), 0);
  const risk: Omit<RiskState, "held" | "newThisRun"> = {
    // A missing row or anything but an explicit false counts as ON.
    killSwitch: killRow[0]?.value !== false,
    equity: account.equity, lastEquity: account.last_equity, startEquity: START_EQUITY, cash: account.cash, pendingBuyNotional,
    newToday: counts[0]!.today as number, slot: "premarket",
    minutesToClose: (Date.parse(clock.next_close) - Date.parse(clock.timestamp)) / 60_000,
    today: s.today, pilotStart: c.PILOT_START, pilotEnd: c.PILOT_END,
  };

  const dayNumber = days.indexOf(s.today) + 1;
  const minScore = pacedMinScore(s.conditions, completed, dayNumber);
  if (minScore < s.conditions.min_score) {
    s.notes.push(`Pacing: ${completed} of 20 trades completed, so the minimum score was relaxed from ${s.conditions.min_score.toFixed(2)} to ${minScore.toFixed(2)} (floor ${s.conditions.min_score_floor.toFixed(2)}).`);
  }

  const halted = tradingHalted({ ...risk, held: [], newThisRun: 0 }, s.conditions);
  if (halted) {
    s.notes.push(`No new trades were considered: ${halted}.`);
  } else {
    const { items, quotes, cikByTicker } = await collect(s, NEWS_WINDOW_HOURS, MAX_ITEMS);
    const labels = await extract(s, items);
    if (labels) {
      const heldTickers = [...new Set([...positions.map((p) => p.symbol), ...buys.map((o) => o.symbol!)])];
      await decide(s, { items, labels, quotes, cikByTicker, risk, heldTickers, calendar: days, slot: "premarket", minScore, minMovePct: MIN_PREMARKET_MOVE_PCT });
    }
  }

  const largest = Math.max(0, ...positions.map((p) => ((p.market_value ?? 0) / account.equity) * 100));
  await sql`insert into portfolio_snapshots (run_id, equity, cash, largest_position_pct, positions_json)
    values (${s.runId}, ${account.equity}, ${account.cash}, ${largest}, ${JSON.stringify(positions)})`;
  await sendReport(s, { dayNumber, completed, openPositions: positions.length, minScore });
}

async function sendReport(s: RunState, x: { dayNumber: number; completed: number; openPositions: number; minScore: number }) {
  const c = getConfig();
  const a = s.account!;
  const [trades, closed, learned, cost, spy] = await Promise.all([
    sql`select t.ticker, t.qty, t.position_pct, t.reason, t.take_profit, t.stop_loss, t.hold_until, n.url, n.source
        from trades t join news_items n on n.id = t.news_item_id where t.id = any(${s.tradeIds}) order by t.id`,
    sql`select t.ticker, t.pnl, t.return_pct, t.excess_return_pct, t.exit_reason, n.url from trades t join news_items n on n.id = t.news_item_id
        where t.status = 'closed' and t.exit_at > now() - interval '24 hours' order by t.exit_at`,
    sql`select why from trust_history where created_at > now() - interval '24 hours' order by id`,
    sql`select coalesce(sum(cost_usd), 0)::float as usd from llm_calls`,
    spyReturnPct(c.PILOT_START).catch(() => null),
  ]);
  const newTrades: ReportTrade[] = trades.map((t) => ({
    ticker: t.ticker, qty: t.qty, positionPct: t.position_pct, url: t.url, source: t.source,
    why: /because ([\s\S]*?) Exit:/.exec(t.reason)?.[1]?.replace(/^./, (ch: string) => ch.toUpperCase()) ?? t.reason,
    exit: `$${Number(t.take_profit).toFixed(2)} target, $${Number(t.stop_loss).toFixed(2)} stop, or by ${longDate(new Date(t.hold_until).toLocaleDateString("en-CA"))}`,
  }));
  const k = s.conditions;
  const report = buildReport({
    state: s, dayNumber: x.dayNumber, practice: s.dryRun, equity: a.equity, dayPnl: a.equity - a.lastEquity,
    totalReturnPct: (a.equity / START_EQUITY - 1) * 100, spyReturnPct: spy, cashPct: (a.cash / a.equity) * 100,
    completed: x.completed, openPositions: x.openPositions, newTrades,
    closed: closed.map((t) => ({ ticker: t.ticker, pnl: Number(t.pnl), returnPct: t.return_pct, excessPct: t.excess_return_pct, exitReason: t.exit_reason, url: t.url })),
    trustChanges: learned.map((l) => l.why as string), minScore: x.minScore,
    rulesSummary: `Version ${s.conditionsVersion}: at most ${k.max_position_pct}% in one stock (we size to ${workingCapPct(k).toFixed(2)}%), at least ${k.cash_floor_pct}% cash, every position sold within ${k.max_hold_trading_days} trading days.${k.report_extra_notes ? ` ${k.report_extra_notes}` : ""}`,
    costToDateUsd: cost[0]!.usd as number, usdInr: c.USD_INR, dashboardUrl: c.DASHBOARD_URL,
  });
  // Practice reports stay with the operator: Karthik must never receive trades that did not happen.
  const to = s.dryRun ? c.GMAIL_ADDRESS : c.REPORT_TO;
  const log = (status: "sent" | "failed", messageId: string | null) => sql`
    insert into emails (direction, message_id, from_addr, to_addr, subject, body, classification, status, run_id)
    values ('out', ${messageId}, ${c.GMAIL_ADDRESS}, ${to}, ${report.subject}, ${report.text}, ${s.dryRun ? "practice_report" : "daily_report"}, ${status}, ${s.runId})`;
  try {
    await log("sent", await sendEmail({ to, ...report }));
  } catch (err) {
    await log("failed", null);
    throw err;
  }
}
