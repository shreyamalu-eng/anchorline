/** Works out where a trade stands from its orders. Pure, so every partial-fill case can be tested. */
export interface OrderRow { role: "entry" | "take_profit" | "stop_loss" | "exit" | "trim"; side: "buy" | "sell"; status: string; filledQty: number; price: number | null; filledAt: string | null }

export type Settlement =
  | { status: "pending" } | { status: "cancelled" }
  | { status: "open"; entryPrice: number; entryAt: string | null; qty: number }
  | { status: "closed"; entryPrice: number; entryAt: string | null; qty: number; exitPrice: number; exitAt: string | null; pnl: number; returnPct: number; exitRole: OrderRow["role"] };

const DEAD = new Set(["canceled", "expired", "rejected", "suspended"]);

export function settle(orders: readonly OrderRow[]): Settlement {
  const buys = orders.filter((o) => o.side === "buy");
  const sells = orders.filter((o) => o.side === "sell" && o.filledQty > 0 && o.price !== null);
  const bought = buys.reduce((n, o) => n + o.filledQty, 0);
  if (bought === 0) return buys.length > 0 && buys.every((o) => DEAD.has(o.status)) ? { status: "cancelled" } : { status: "pending" };

  const avg = (rows: readonly OrderRow[]) => rows.reduce((n, o) => n + o.filledQty * (o.price ?? 0), 0) / rows.reduce((n, o) => n + o.filledQty, 0);
  const filled = buys.filter((o) => o.filledQty > 0);
  const entryPrice = avg(filled);
  const entryAt = filled[0]!.filledAt;
  const sold = sells.reduce((n, o) => n + o.filledQty, 0);
  if (sold < bought) return { status: "open", entryPrice, entryAt, qty: bought };

  const exitPrice = avg(sells);
  const last = sells.toSorted((a, b) => (a.filledAt ?? "").localeCompare(b.filledAt ?? "")).at(-1)!;
  return { status: "closed", entryPrice, entryAt, qty: bought, exitPrice, exitAt: last.filledAt, pnl: (exitPrice - entryPrice) * bought,
    returnPct: (exitPrice / entryPrice - 1) * 100, exitRole: last.role };
}
