import type { EventType } from "../conditions";
import { EVENT_LABEL } from "../pipeline/reason";

export const usd = (n: number, digits = 2) => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export const signedUsd = (n: number) => `${n > 0 ? "+" : ""}${usd(n)}`;
/** Rounds before choosing the sign, so a tiny loss never shows as "−0.00%". */
export const pct = (n: number | null, digits = 2) => {
  if (n === null) return "n/a";
  const v = Number(n.toFixed(digits));
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(digits)}%`;
};
export const tone = (n: number | null) => (n === null || Math.abs(n) < 0.005 ? "text-ink" : n > 0 ? "text-gain" : "text-loss");
export const eventName = (e: string) => {
  const x = (EVENT_LABEL[e as EventType] ?? e).replace(/^an? /, "");
  return x.charAt(0).toUpperCase() + x.slice(1);
};
export const EXIT_LABEL: Record<string, string> = {
  take_profit: "Hit profit target", stop_loss: "Hit stop-loss", time: "Reached time limit", pilot_end: "Pilot ended", trim: "Trimmed to size limit", manual: "Sold by hand",
};
export const minutes = (from: string, to: string) => {
  const m = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60_000));
  return m < 1 ? "under a minute" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`;
};
