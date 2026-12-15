import { type Conditions, workingCapPct } from "../conditions";

/** Room for the fill to come in above our reference price, since market orders queue for the open. */
export const SLIPPAGE_PCT = 2;

export type EntrySlot = "premarket" | "intraday1" | "intraday2";

export interface RiskState {
  killSwitch: boolean;
  equity: number;
  lastEquity: number;
  startEquity: number;
  /** Settled cash from the account. Never buying_power, which includes margin. */
  cash: number;
  /** Cost of buys submitted but not filled. Alpaca's `cash` does not yet reflect these. */
  pendingBuyNotional: number;
  /** Open positions and unfilled entries together. */
  held: readonly { ticker: string; sector: string | null }[];
  newThisRun: number;
  newToday: number;
  slot: EntrySlot;
  minutesToClose: number;
  today: string;
  pilotStart: string;
  pilotEnd: string;
}

export interface Candidate {
  ticker: string;
  sector: string | null;
  price: number;
  score: number;
}

export type RiskResult =
  | { ok: true; qty: number; notional: number; positionPct: number; takeProfit: number; stopLoss: number }
  | { ok: false; reason: string };

const no = (reason: string): RiskResult => ({ ok: false, reason });
const cents = (n: number) => Math.round(n * 100) / 100;

/** 5-8% around the default 7% target, scaled by how far the score clears the bar (2x the bar = top size). */
export function sizePct(score: number, c: Conditions): number {
  const strength = c.min_score > 0 ? Math.min(Math.max(score / c.min_score - 1, 0), 1) : 1;
  return c.target_pct * (5 / 7 + (3 / 7) * strength);
}

/** Account-level brakes. Checked once per run and again before every order. */
export function tradingHalted(s: RiskState, c: Conditions): string | null {
  if (s.killSwitch) return "kill switch is on";
  if (c.trading_paused) return "trading is paused by the current conditions";
  if (![s.equity, s.lastEquity, s.startEquity].every((n) => Number.isFinite(n) && n > 0)) return "account equity is unavailable";
  const day = (s.equity / s.lastEquity - 1) * 100;
  if (day <= -c.daily_loss_stop_pct) return `daily loss brake: ${day.toFixed(2)}% (limit -${c.daily_loss_stop_pct}%)`;
  const total = (s.equity / s.startEquity - 1) * 100;
  if (total <= -c.drawdown_stop_pct) return `drawdown brake: ${total.toFixed(2)}% from start (limit -${c.drawdown_stop_pct}%)`;
  return null;
}

/** The only path to an order. Pure: same inputs, same answer. Order of checks follows the spec. */
export function riskCheck(cand: Candidate, s: RiskState, c: Conditions): RiskResult {
  const halted = tradingHalted(s, c);
  if (halted) return no(halted);
  if (!Number.isFinite(cand.price) || cand.price <= 0) return no("no valid price");
  if (!Number.isFinite(cand.score)) return no("no valid score");

  if (s.held.some((h) => h.ticker === cand.ticker)) return no(`already holding or ordering ${cand.ticker}`);
  if (c.excluded_tickers.includes(cand.ticker)) return no(`${cand.ticker} is excluded by the conditions`);
  if (Array.isArray(c.allowed_universe) && !c.allowed_universe.includes(cand.ticker)) return no(`${cand.ticker} is outside the allowed universe`);
  if (c.excluded_sectors.length > 0) {
    // An unknown sector might be the banned one, so it cannot pass while a ban is active.
    if (!cand.sector) return no("sector unknown while a sector exclusion is active");
    if (c.excluded_sectors.includes(cand.sector.toLowerCase())) return no(`sector ${cand.sector} is excluded by the conditions`);
  }

  if (s.held.length >= c.max_open_positions) return no(`max open positions reached (${c.max_open_positions})`);
  if (s.newThisRun >= c.max_new_per_run) return no(`max new trades this run reached (${c.max_new_per_run})`);
  if (s.newToday >= c.max_new_per_day) return no(`max new trades today reached (${c.max_new_per_day})`);
  const sameSector = s.held.filter((h) => h.sector === cand.sector).length;
  if (sameSector >= c.max_per_sector) return no(`max positions in sector ${cand.sector ?? "unknown"} reached (${c.max_per_sector})`);

  if (s.today < s.pilotStart || s.today > s.pilotEnd) return no("outside the pilot window");
  if (s.minutesToClose <= 60) return no("no entries in the final trading hour");
  if (s.today === s.pilotEnd && s.slot === "intraday2") return no("no late entries on the final pilot day");

  const worstPrice = cand.price * (1 + SLIPPAGE_PCT / 100);
  const capPct = workingCapPct(c);
  const byTarget = (s.equity * sizePct(cand.score, c)) / 100 / cand.price;
  const byCap = (s.equity * capPct) / 100 / worstPrice;
  const qty = Math.floor(Math.min(byTarget, byCap));
  if (qty < 1) return no("one share would exceed the position size limit");

  const cashAfter = s.cash - s.pendingBuyNotional - qty * worstPrice;
  const floor = (s.equity * c.cash_floor_pct) / 100;
  if (cashAfter < floor || cashAfter < 0) return no(`cash after trade $${cashAfter.toFixed(0)} is below the floor $${floor.toFixed(0)}`);

  const notional = qty * cand.price;
  return {
    ok: true, qty, notional, positionPct: (notional / s.equity) * 100,
    takeProfit: cents(cand.price * (1 + c.tp_pct / 100)),
    stopLoss: cents(cand.price * (1 - c.sl_pct / 100)),
  };
}

/** Shares to sell so the position returns to the working cap; 0 when it is within it. */
export function trimQty(qty: number, price: number, equity: number, c: Conditions): number {
  const limit = (equity * workingCapPct(c)) / 100;
  return qty * price <= limit ? 0 : Math.min(qty, Math.ceil((qty * price - limit) / price));
}
