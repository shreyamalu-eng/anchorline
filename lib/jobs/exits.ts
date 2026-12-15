import type { Conditions } from "../conditions";
import { sql } from "../db";
import { trimQty } from "../risk/engine";
import { mustExitToday, tradingDaysHeld } from "../risk/hold";
import { cancelOrder, closePosition, getAccount, getOrders, getPositions, protectPosition, type Order, type Position } from "../tools/alpaca";
import { ApiError } from "../tools/retry";
import { nyDate } from "../time";
import { saveOrder } from "./reconcile";
import type { RunState } from "./state";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const FINISHED = new Set(["filled", "canceled", "expired", "rejected"]);

export interface HeldTrade { id: number; ticker: string; entryDate: string; takeProfit: number; stopLoss: number }
export interface ExitContext { calendar: readonly string[]; pilotEnd: string; pollMs?: number }

async function heldTrades(): Promise<Map<string, HeldTrade>> {
  const rows = await sql`select id, ticker, entry_at, to_char(entry_date, 'YYYY-MM-DD') as entry_date, take_profit, stop_loss from trades where status = 'open'`;
  return new Map(rows.map((r) => [r.ticker as string, { id: Number(r.id), ticker: r.ticker,
    // The real fill date, in case an order queued for one day filled on another.
    entryDate: r.entry_at ? nyDate(r.entry_at) : r.entry_date, takeProfit: Number(r.take_profit), stopLoss: Number(r.stop_loss) }]));
}

/** Cancels a ticker's open orders and waits until Alpaca releases the shares they reserve. */
async function releaseShares(ticker: string, pollMs: number): Promise<void> {
  for (let i = 0; i < 15; i++) {
    const open = (await getOrders("open")).filter((o) => o.symbol === ticker);
    if (open.length === 0) return;
    if (i === 0) for (const o of open) await cancelOrder(o.id);
    await sleep(pollMs);
  }
  throw new Error(`open orders on ${ticker} did not cancel`);
}

/** Sells a whole position. Returns false if it had already gone, e.g. the stop-loss filled first. */
async function sellAll(ticker: string, trade: HeldTrade | undefined, reason: "time" | "pilot_end" | "manual", pollMs: number): Promise<boolean> {
  await releaseShares(ticker, pollMs);
  if (!(await getPositions()).some((p) => p.symbol === ticker)) return false;
  // Recorded first, so the reason survives if we stop between the sale and saving it.
  if (trade) await sql`update trades set exit_reason = ${reason} where id = ${trade.id}`;
  let order: Order;
  try {
    order = await closePosition(ticker);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return false;
    throw err;
  }
  if (trade) await saveOrder(trade.id, ticker, "exit", order);
  return true;
}

const fail = (s: RunState, ticker: string, what: string, err: unknown) => {
  s.errors.push(`${ticker}: ${(err as Error).message}`);
  s.urgent.push(`${ticker}: ${what}. Please sell it by hand in the Alpaca paper account.`);
};

/**
 * Sells every position that has reached its hold limit, or everything on the last pilot day. With
 * `overdueOnly` it sells just those a missed run should already have sold. One failure never blocks the rest.
 */
export async function exitDue(s: RunState, c: Conditions, x: ExitContext, { overdueOnly = false } = {}): Promise<void> {
  const trades = await heldTrades();
  for (const p of await getPositions()) {
    const trade = trades.get(p.symbol);
    const lastDay = s.today >= x.pilotEnd;
    if (!trade && !lastDay) continue;
    const overdue = trade ? tradingDaysHeld(trade.entryDate, s.today, x.calendar) > c.max_hold_trading_days : s.today > x.pilotEnd;
    const due = lastDay || mustExitToday(trade!.entryDate, s.today, c.max_hold_trading_days, x.calendar, x.pilotEnd);
    if (overdueOnly ? !overdue : !due) continue;
    const why = lastDay ? "the pilot ends today" : `it reached the ${c.max_hold_trading_days}-day limit`;
    if (s.dryRun) { s.actions.push(`Would sell ${p.qty} ${p.symbol}: ${why}.`); continue; }
    try {
      if (await sellAll(p.symbol, trade, lastDay ? "pilot_end" : "time", x.pollMs ?? 1000)) s.actions.push(`Sold ${p.qty} ${p.symbol}: ${why}.`);
    } catch (err) {
      fail(s, p.symbol, `could not be sold although ${why}`, err);
    }
  }
}

async function trimOne(p: Position, qty: number, trade: HeldTrade, s: RunState, pollMs: number): Promise<void> {
  await releaseShares(p.symbol, pollMs);
  try {
    let order = await closePosition(p.symbol, qty);
    await saveOrder(trade.id, p.symbol, "trim", order);
    for (let i = 0; i < 15 && !FINISHED.has(order.status); i++) {
      await sleep(pollMs);
      order = (await getOrders("all", new Date(Date.now() - 3_600_000).toISOString())).find((o) => o.id === order.id) ?? order;
    }
    const left = (await getPositions()).find((x) => x.symbol === p.symbol);
    if (!left) return;
    const guard = await protectPosition({ ticker: p.symbol, qty: left.qty, takeProfit: trade.takeProfit, stopLoss: trade.stopLoss, clientOrderId: `anc-oco-${s.runId}-${p.symbol}` });
    await saveOrder(trade.id, p.symbol, "take_profit", guard);
    for (const leg of guard.legs ?? []) await saveOrder(trade.id, p.symbol, "stop_loss", leg);
  } catch (err) {
    // The old stop-loss is gone and a new one could not be placed. Unprotected shares are worse than no shares.
    s.errors.push(`${p.symbol} trim: ${(err as Error).message}`);
    await sellAll(p.symbol, trade, "manual", pollMs);
    s.notes.push(`${p.symbol} could not be trimmed safely, so the whole position was sold.`);
  }
}

/** Cuts positions above the size limit, after a price rise or after Karthik lowers it. Market hours only. */
export async function trimOversized(s: RunState, c: Conditions, x: ExitContext): Promise<void> {
  const [account, positions, trades] = [await getAccount(), await getPositions(), await heldTrades()];
  for (const p of positions) {
    const qty = p.current_price ? trimQty(p.qty, p.current_price, account.equity, c) : 0;
    const trade = trades.get(p.symbol);
    if (qty === 0 || !trade) continue;
    const what = `${qty} of ${p.qty} ${p.symbol} to stay under ${c.max_position_pct}% per stock`;
    if (s.dryRun) { s.actions.push(`Would sell ${what}.`); continue; }
    try {
      await trimOne(p, qty, trade, s, x.pollMs ?? 1000);
      s.actions.push(`Sold ${what}.`);
    } catch (err) {
      fail(s, p.symbol, "is over the size limit and could not be trimmed or sold", err);
    }
  }
}

/** Cancels buys that never filled, so nothing can open overnight. */
export async function cancelStrayBuys(s: RunState): Promise<void> {
  for (const o of (await getOrders("open")).filter((x) => x.side === "buy")) {
    if (!s.dryRun) await cancelOrder(o.id);
    s.actions.push(`${s.dryRun ? "Would cancel" : "Cancelled"} an unfilled buy order for ${o.symbol}.`);
  }
}

/** Confirms the account holds nothing. Market sells can take a few seconds to fill. */
export async function isFlat(pollMs = 2000): Promise<boolean> {
  for (let i = 0; i < 15; i++) {
    if ((await getPositions()).length === 0) return true;
    await sleep(pollMs);
  }
  return false;
}
