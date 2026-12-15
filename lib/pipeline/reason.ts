import type { Conditions, EventType } from "../conditions";
import { trustValue, type Trust } from "../learning/trust";
import { ist, longDate } from "../time";

export const EVENT_LABEL: Record<EventType, string> = {
  earnings_beat_raise: "strong results", guidance_raise: "a raised forecast", fda_approval: "a regulatory approval",
  major_contract: "a major contract", index_inclusion: "index inclusion", buyback: "a share buyback", merger_acquirer: "an acquisition",
  merger_target_cash_deal: "a cash takeover offer", analyst_upgrade: "an analyst upgrade", product_launch: "a product launch",
  guidance_cut: "a lowered forecast", offering_dilution: "a share offering", legal_regulatory_negative: "legal or regulatory trouble", other: "company news",
};

export interface ReasonInput {
  ticker: string; qty: number; positionPct: number; price: number; movePct: number | null;
  headline: string; source: string; url: string; publishedAt: string; linkNote: string; linkCheckedAt: string;
  eventType: EventType; keyFact: string; thesis: string;
  materiality: number; surprise: number; confidence: number; freshness: number; score: number; minScore: number;
  sourceTrust: Trust; eventTrust: Trust; corroboration: { source: string; url: string }[];
  conditionsVersion: number; conditions: Conditions; takeProfit: number; stopLoss: number; holdUntil: string;
}

const day = (d: string) => longDate(d).replace(/ \d{4}$/, "");

/** One line for emails and tables. */
export const shortReason = (r: ReasonInput) =>
  `${r.source} reported ${EVENT_LABEL[r.eventType]}: ${r.keyFact.replace(/\.$/, "")}.`;

/** The stored, checkable reason. Built only from recorded fields, so it cannot claim anything we did not see. */
export function writeReason(r: ReasonInput): string {
  const move = r.movePct === null ? "" : ` The stock was ${r.movePct >= 0 ? "up" : "down"} ${Math.abs(r.movePct).toFixed(1)}% on the day when we decided.`;
  return [
    `Buy ${r.qty} shares of ${r.ticker} (${r.positionPct.toFixed(1)}% of the portfolio) because ${shortReason(r)}${move} Exit: $${r.takeProfit.toFixed(2)} target (+${r.conditions.tp_pct}%), $${r.stopLoss.toFixed(2)} stop (-${r.conditions.sl_pct}%), or by the close on ${day(r.holdUntil)}.`,
    `News: "${r.headline}" (${r.source}, published ${ist(r.publishedAt)})\n${r.url}\nLink checked ${ist(r.linkCheckedAt)}: ${r.linkNote}.`,
    ...(r.corroboration.length ? [`Also reported by: ${r.corroboration.map((c) => `${c.source} (${c.url})`).join(", ")}`] : []),
    `Score ${r.score.toFixed(2)} (minimum ${r.minScore.toFixed(2)}): materiality ${r.materiality}/5, surprise ${r.surprise}/5, confidence ${r.confidence.toFixed(2)}, freshness ${r.freshness.toFixed(2)}, trust in ${r.source} ${trustValue(r.sourceTrust).toFixed(2)}, trust in this event type ${trustValue(r.eventTrust).toFixed(2)}. Two separate AI readings agreed; the lower score is used.`,
    `Rules: version ${r.conditionsVersion}. Maximum ${r.conditions.max_position_pct}% per stock, cash at least ${r.conditions.cash_floor_pct}%, sold within ${r.conditions.max_hold_trading_days} trading days. All passed.`,
    `AI reader's view (not used as a fact): ${r.thesis}`,
  ].join("\n\n");
}
