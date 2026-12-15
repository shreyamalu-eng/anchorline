import type { Conditions } from "../conditions";
import { ist } from "../time";
import { TARGET_TRADES, type Pilot, type TradeRow } from "./data";
import { eventName, pct, usd } from "./format";

const list = (xs: string[]) => (xs.length ? xs.join(", ") : "none");

/** The rules in force, in plain words. */
export function ruleLines(r: Conditions): [string, string][] {
  return [
    ["Largest holding", `${r.max_position_pct}% of the portfolio`],
    ["Usual size of a new buy", `${r.target_pct}%`],
    ["Cash kept back", `at least ${r.cash_floor_pct}%`],
    ["Longest time held", `${r.max_hold_trading_days} trading days`],
    ["Take profit at", `+${r.tp_pct}%`],
    ["Stop the loss at", `−${r.sl_pct}%`],
    ["Lowest score to buy", r.min_score.toFixed(2)],
    ["Skip if already up by", `${r.max_gap_pct}%`],
    ["Stocks held at once", `up to ${r.max_open_positions}`],
    ["New buys", `up to ${r.max_new_per_run} a run, ${r.max_new_per_day} a day`],
    ["Stocks from one sector", `up to ${r.max_per_sector}`],
    ["Excluded stocks", list(r.excluded_tickers)],
    ["Excluded sectors", list(r.excluded_sectors)],
    ["Stocks allowed", r.allowed_universe === "all" ? "all US-listed" : r.allowed_universe === "sp500" ? "S&P 500 only" : list(r.allowed_universe)],
    ["New buys stop after a day down", `${r.daily_loss_stop_pct}%`],
    ["New buys stop after a total fall of", `${r.drawdown_stop_pct}%`],
    ["Kinds of news acted on", list(r.allowed_event_types.map((e) => eventName(e).toLowerCase()))],
  ];
}

/** Best and worst by return. With fewer than two sales there is nothing to compare. */
export function bestAndWorst(trades: readonly TradeRow[]): { best: TradeRow | null; worst: TradeRow | null } {
  const done = trades.filter((t) => t.status === "closed" && t.returnPct !== null).toSorted((a, b) => b.returnPct! - a.returnPct!);
  return { best: done[0] ?? null, worst: done.length > 1 ? done.at(-1)! : null };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The owner's paragraph, built from the figures by rule. No AI writes this. */
export function ownerSummary(p: Pick<Pilot, "equity" | "totalReturnPct" | "spyReturnPct" | "completed" | "wins" | "positions" | "trades" | "next">, start: number): string {
  const gain = p.equity - start;
  const flat = Math.abs(gain) < 0.5;
  const parts = [flat ? `The portfolio is worth ${usd(p.equity, 0)}, unchanged since the pilot began.` : `The portfolio is worth ${usd(p.equity, 0)}, ${gain > 0 ? "up" : "down"} ${usd(Math.abs(gain), 0)} since the pilot began.`];
  if (p.spyReturnPct !== null) {
    const gap = p.totalReturnPct - p.spyReturnPct;
    parts.push(`Over the same days the US market ${Math.abs(p.spyReturnPct) < 0.005 ? "was flat" : `${p.spyReturnPct > 0 ? "rose" : "fell"} ${Math.abs(p.spyReturnPct).toFixed(2)}%`}, so the pilot is ${Math.abs(gap) < 0.05 ? "level with it" : `${gap > 0 ? "ahead" : "behind"} by ${Math.abs(gap).toFixed(2)} percentage points`}.`);
  }
  if (p.completed === 0 && p.positions.length === 0) parts.push(`No trades have been made yet, so any difference from the market comes only from holding cash.${p.next ? ` The next run is around ${ist(p.next.at)}.` : ""}`);
  else {
    parts.push(p.completed ? `We have completed ${p.completed} of ${TARGET_TRADES} planned trades, and ${p.wins} made money.` : `None of the ${TARGET_TRADES} planned trades has been completed yet.`);
    parts.push(p.positions.length ? `We hold ${plural(p.positions.length, "stock")} now.` : "We hold no stocks now; everything is in cash.");
  }
  return parts.join(" ");
}

export const familySentence = (gain: number) => (Math.abs(gain) < 0.005 ? "Your family's share has not changed since the pilot began." : `Your family's share ${gain > 0 ? "grew" : "fell"} by ${usd(Math.abs(gain))} since the pilot began.`);

/** Unit accounting: a family's units never change, only the value of each unit. */
export function familyHolding(sharePct: number, equity: number, start: number) {
  const units = (sharePct / 100) * start;
  const nav = equity / start;
  return { units, nav, start: units, value: units * nav, gain: units * (nav - 1), gainPct: (nav - 1) * 100 };
}

export const gapText = (p: Pick<Pilot, "totalReturnPct" | "spyReturnPct">) => (p.spyReturnPct === null ? "n/a" : pct(p.totalReturnPct - p.spyReturnPct));
