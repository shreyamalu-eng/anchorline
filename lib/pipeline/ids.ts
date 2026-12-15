import { createHash } from "node:crypto";

/** Same ticker, story and day always give the same id, so Alpaca itself rejects a duplicate order. */
export function clientOrderId(ticker: string, clusterId: string, date: string): string {
  return `anc-${createHash("sha256").update(`${ticker}|${clusterId}|${date}`).digest("hex").slice(0, 32)}`;
}
