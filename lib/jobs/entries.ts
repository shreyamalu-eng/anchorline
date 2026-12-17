import { getConfig } from "../config";
import { sql } from "../db";
import { collect, type Quote } from "../pipeline/collect";
import { decide } from "../pipeline/decide";
import { extract } from "../pipeline/extract";
import { pacedMinScore } from "../pipeline/score";
import { tradingHalted, type EntrySlot, type RiskState } from "../risk/engine";
import { enforceCashOnlyAccount, getAccount, getAccountConfig, getCalendar, getClock, getDailyBars, getOrders, getPositions, getSnapshots, type Account, type Position } from "../tools/alpaca";
import { hoursAgo } from "../time";
import type { RunState } from "./state";

export const START_EQUITY = 100_000;
const MAX_ITEMS = 195; // 13 batches; under the cap of 15 that leaves one call for the second reading and one spare
const MIN_RELATIVE_VOLUME = 1.5;
const SESSION_MINUTES = 390;

export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Trading days from the pilot start to two weeks past its end, enough for any hold limit. */
export const pilotCalendar = async () => {
  const c = getConfig();
  return (await getCalendar(c.PILOT_START, addDays(c.PILOT_END, 14))).map((d) => d.date);
};

/** SPY's return since the close before the pilot began, so both sides start from the same moment. */
export async function spyReturnPct(pilotStart: string): Promise<number | null> {
  const bars = (await getDailyBars(["SPY"], addDays(pilotStart, -7), hoursAgo(0.4))).SPY ?? [];
  const base = bars.filter((b) => b.t.slice(0, 10) < pilotStart).at(-1);
  const last = bars.at(-1);
  return base && last ? (last.c / base.c - 1) * 100 : null;
}

export interface EntryContext {
  account: Account; positions: Position[]; calendar: string[]; heldTickers: string[]; completed: number; dayNumber: number; minScore: number;
  risk: Omit<RiskState, "held" | "newThisRun">;
}

/** Reads everything the risk engine needs, straight from Alpaca. Call after reconciling and after any sales. */
export async function loadContext(s: RunState, slot: EntrySlot): Promise<EntryContext> {
  const c = getConfig();
  const [account, settings, clock, positions, openOrders, calendar, kill, counts] = await Promise.all([
    getAccount(), getAccountConfig(), getClock(), getPositions(), getOrders("open"), pilotCalendar(),
    sql`select value from settings where key = 'kill_switch'`,
    sql`select count(*) filter (where status = 'closed')::int as completed,
          count(*) filter (where entry_date = ${s.today} and status in ('pending','open','closed'))::int as today from trades`,
  ]);
  // A fresh paper account allows margin and shorting. Switch both off (it only narrows what the account can do);
  // this throws, and so stops the run, if the broker does not accept it.
  if (settings.max_margin_multiplier !== "1" || !settings.no_shorting) await enforceCashOnlyAccount();
  s.account = { equity: account.equity, lastEquity: account.last_equity, cash: account.cash };

  const buys = openOrders.filter((o) => o.side === "buy");
  const bars = buys.length ? await getDailyBars(buys.map((o) => o.symbol!), addDays(s.today, -7), hoursAgo(0.4)) : {};
  // Market orders carry no price, so reserve their cost at the last close plus 5%.
  const pendingBuyNotional = buys.reduce((sum, o) => sum + (o.qty ?? 0) * (o.limit_price ?? (bars[o.symbol!]?.at(-1)?.c ?? Infinity) * 1.05), 0);
  const completed = counts[0]!.completed as number;
  const dayNumber = calendar.indexOf(s.today) + 1;
  const minScore = pacedMinScore(s.conditions, completed, dayNumber);
  return {
    account, positions, calendar, completed, dayNumber, minScore,
    heldTickers: [...new Set([...positions.map((p) => p.symbol), ...buys.map((o) => o.symbol!)])],
    risk: {
      // A missing row or anything but an explicit false counts as ON.
      killSwitch: kill[0]?.value !== false,
      equity: account.equity, lastEquity: account.last_equity, startEquity: START_EQUITY, cash: account.cash, pendingBuyNotional,
      newToday: counts[0]!.today as number, slot, minutesToClose: (Date.parse(clock.next_close) - Date.parse(clock.timestamp)) / 60_000,
      today: s.today, pilotStart: c.PILOT_START, pilotEnd: c.PILOT_END,
    },
  };
}

/** During the session, news counts only if buyers agree: above today's open, on at least 1.5x usual volume. */
export function intradayConfirmation(q: Pick<Quote, "price" | "today">, avgDailyVolume: number | null, minutesSinceOpen: number): string | null {
  if (!q.today || !avgDailyVolume) return "no volume data to confirm the news";
  if (q.price <= q.today.open) return "trading below today's open, so buyers have not confirmed the news";
  // Simple proxy: assumes volume arrives evenly. Prices are 15 minutes delayed, so the clock is too.
  const expected = avgDailyVolume * Math.min(Math.max(minutesSinceOpen - 15, 15) / SESSION_MINUTES, 1);
  const ratio = q.today.volume / expected;
  return ratio >= MIN_RELATIVE_VOLUME ? null : `volume only ${ratio.toFixed(1)}x normal (needs ${MIN_RELATIVE_VOLUME}x)`;
}

/** Collect, read, score, risk-check and place. Skips all of it, with a note, when a brake is on. */
export async function findTrades(s: RunState, x: EntryContext, o: { windowHours: number; minMovePct: number }): Promise<void> {
  const halted = tradingHalted({ ...x.risk, held: [], newThisRun: 0 }, s.conditions);
  if (halted) { s.notes.push(`No new trades were considered: ${halted}.`); return; }
  if (x.minScore < s.conditions.min_score) {
    s.notes.push(`Pacing: ${x.completed} of 20 trades completed, so the minimum score was relaxed from ${s.conditions.min_score.toFixed(2)} to ${x.minScore.toFixed(2)} (floor ${s.conditions.min_score_floor.toFixed(2)}).`);
  }
  const { items, quotes, cikByTicker } = await collect(s, o.windowHours, MAX_ITEMS);
  const labels = await extract(s, items);
  if (!labels) return;
  s.counts.analysed = labels.size;
  const confirm = x.risk.slot === "premarket" ? undefined : async (ticker: string, q: Quote) => {
    const past = ((await getDailyBars([ticker], addDays(s.today, -35), hoursAgo(0.4)))[ticker] ?? []).filter((b) => b.t.slice(0, 10) < s.today).slice(-20);
    const avg = past.length ? past.reduce((n, b) => n + b.v, 0) / past.length : null;
    return intradayConfirmation(q, avg, SESSION_MINUTES - x.risk.minutesToClose);
  };
  await decide(s, { items, labels, quotes, cikByTicker, risk: x.risk, heldTickers: x.heldTickers, calendar: x.calendar, slot: x.risk.slot, minScore: x.minScore, minMovePct: o.minMovePct, confirm,
    reread: (again) => extract(s, again) });
}

export async function snapshot(s: RunState): Promise<void> {
  const [account, positions, spy] = await Promise.all([getAccount(), getPositions(), getSnapshots(["SPY"]).catch(() => null)]);
  const largest = Math.max(0, ...positions.map((p) => ((p.market_value ?? 0) / account.equity) * 100));
  await sql`insert into portfolio_snapshots (run_id, equity, cash, spy_price, largest_position_pct, positions_json)
    values (${s.runId}, ${account.equity}, ${account.cash}, ${spy?.SPY?.latestTrade?.p ?? null}, ${largest}, ${JSON.stringify(positions)})`;
}
