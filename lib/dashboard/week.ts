import { nyDate } from "../time";
import type { TradeRow } from "./data";

const OPEN = 9 * 60 + 30, CLOSE = 16 * 60; // New York minutes
const nyMinutes = (t: string | Date) => {
  const [h, m] = new Date(t).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" }).split(":").map(Number);
  return h! * 60 + m!;
};

/** Where a moment falls on the week, counted in trading days: 1.5 is halfway through the second session. */
export function placeOnWeek(t: string | Date, days: readonly string[]): number {
  const date = nyDate(t), i = days.indexOf(date);
  if (i === -1) { const next = days.findIndex((d) => d > date); return next === -1 ? days.length : next; }
  return i + Math.min(Math.max((nyMinutes(t) - OPEN) / (CLOSE - OPEN), 0), 1);
}

export interface WeekLine { id: number; from: number; to: number; sellBy: number; status: TradeRow["status"] }
export interface Week { days: { date: string; state: "missed" | "past" | "today" | "ahead" }[]; now: number; lines: WeekLine[] }

/** One line per trade: from its purchase to its sale (or to now), with its sell-by day at the far end. */
export function pilotWeek(trades: readonly TradeRow[], days: readonly string[], now: Date, liveSince: string | null): Week {
  const today = nyDate(now), live = liveSince ? nyDate(liveSince) : today, at = placeOnWeek(now, days);
  return {
    days: days.map((date) => ({ date, state: date < live ? "missed" : date < today ? "past" : date === today ? "today" : "ahead" })),
    now: at,
    lines: trades.map((t) => {
      const from = t.entryAt ? placeOnWeek(t.entryAt, days) : Math.max(days.indexOf(t.entryDate), 0);
      const last = days.indexOf(t.holdUntil);
      const to = t.exitAt ? placeOnWeek(t.exitAt, days) : t.status === "pending" ? from : at;
      return { id: t.id, from, to: Math.max(to, from), sellBy: last === -1 ? days.length : last + 1, status: t.status };
    }).sort((a, b) => a.from - b.from || a.id - b.id),
  };
}
