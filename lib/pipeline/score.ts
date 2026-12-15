import type { Conditions, EventType } from "../conditions";
import { trustWeight, type Trust } from "../learning/trust";

export interface Extraction {
  event_type: EventType;
  direction: "bullish" | "bearish" | "neutral";
  materiality: number;
  surprise: number;
  already_priced_in: boolean;
  confidence: number;
}

const HALF_LIFE_HOURS = 12;

/** News loses half its weight every 12 hours. Future timestamps (clock skew) count as brand new. */
export const freshnessDecay = (ageHours: number) => 0.5 ** (Math.max(ageHours, 0) / HALF_LIFE_HOURS);

/** materiality x surprise is divided by 25 so 1.0 = a perfect story at neutral trust; the maximum is 2.25. */
export function score(e: Extraction, source: Trust, eventType: Trust, ageHours: number): number {
  return ((e.materiality * e.surprise) / 25) * e.confidence * trustWeight(source) * trustWeight(eventType) * freshnessDecay(ageHours);
}

/** Why this story should not be traded, or null if it passes. Every reason is stored and shown. */
export function skipReason(
  e: Extraction, value: number, movePct: number | null, c: Conditions, { minScore = c.min_score, minMovePct = -Infinity } = {},
): string | null {
  if (e.direction !== "bullish") return `${e.direction} news (long-only)`;
  if (e.event_type === "merger_target_cash_deal") return "cash-deal target: upside is capped";
  if (!c.allowed_event_types.includes(e.event_type)) return `event type ${e.event_type} is not allowed`;
  if (e.already_priced_in) return "already priced in";
  if (movePct === null) return "has not traded today, so the market has not confirmed the news";
  if (movePct > c.max_gap_pct) return `already up ${movePct.toFixed(1)}% (limit ${c.max_gap_pct}%)`;
  if (movePct < minMovePct) return `moved ${movePct.toFixed(1)}%, so the market has not confirmed the news (needs ${minMovePct > 0 ? `+${minMovePct}%` : "a rise"})`;
  if (value < minScore) return `score ${value.toFixed(2)} is below the minimum ${minScore.toFixed(2)}`;
  return null;
}

/** Behind schedule from day 3: lower the bar one notch, never below the floor. The report must say so. */
export function pacedMinScore(c: Conditions, completed: number, pilotDay: number, totalDays = 5, target = 20): number {
  const behind = pilotDay >= 3 && completed < (target * (pilotDay - 1)) / totalDays;
  return behind ? Math.min(c.min_score, Math.max(c.min_score - 0.05, c.min_score_floor)) : c.min_score;
}
