import { sql } from "../db";
import { settle, type OrderRow } from "../pipeline/settle";
import { hoursAgo } from "../time";
import { getOrders, getPositions, type Order } from "../tools/alpaca";
import type { RunState } from "./state";

type Role = OrderRow["role"];

export async function saveOrder(tradeId: number, ticker: string, role: Role, o: Omit<Order, "legs">) {
  await sql`insert into orders (alpaca_order_id, client_order_id, trade_id, ticker, side, role, qty, filled_qty, filled_avg_price, status, submitted_at, filled_at)
    values (${o.id}, ${o.client_order_id}, ${tradeId}, ${ticker}, ${role === "entry" ? "buy" : "sell"}, ${role}, ${o.qty ?? 0}, ${o.filled_qty},
      ${o.filled_avg_price}, ${o.status}, ${o.submitted_at ?? null}, ${o.filled_at ?? null})
    on conflict (alpaca_order_id) do update set filled_qty = excluded.filled_qty, filled_avg_price = excluded.filled_avg_price,
      status = excluded.status, filled_at = excluded.filled_at, updated_at = now()`;
}

/**
 * Brings our records in line with Alpaca, which is the truth. Safe to run at any time and any number of times.
 * Also picks up trades whose order went through although our request appeared to fail.
 */
export async function reconcile(s: RunState): Promise<void> {
  const trades = await sql`select id, ticker, client_order_id, status, exit_reason, created_at from trades
    where status in ('pending','open') or (status = 'cancelled' and created_at > now() - interval '2 days') order by id`;
  const positions = await getPositions();
  if (trades.length > 0) {
    const since = Math.min(...trades.map((t) => new Date(t.created_at).getTime()));
    const live = await getOrders("all", hoursAgo(1, since));
    const byId = new Map(live.map((o) => [o.id, o]));
    const byClientId = new Map(live.map((o) => [o.client_order_id, o]));

    for (const t of trades) {
      const id = Number(t.id);
      const entry = byClientId.get(t.client_order_id);
      if (entry) await saveOrder(id, t.ticker, "entry", entry);
      const known = await sql`select alpaca_order_id, role from orders where trade_id = ${id}`;
      for (const k of known) {
        const o = byId.get(k.alpaca_order_id);
        if (!o) continue;
        if (k.role !== "entry") await saveOrder(id, t.ticker, k.role, o);
        for (const leg of o.legs ?? []) await saveOrder(id, t.ticker, leg.type?.startsWith("stop") ? "stop_loss" : "take_profit", leg);
      }

      const rows = await sql`select role, side, status, filled_qty, filled_avg_price, filled_at from orders where trade_id = ${id}`;
      if (rows.length === 0) {
        // Never reached the broker. Ten minutes rules out an order still in flight from another run.
        if (t.status === "pending" && Date.now() - new Date(t.created_at).getTime() > 600_000) await sql`update trades set status = 'cancelled' where id = ${id}`;
        continue;
      }
      const r = settle(rows.map((o) => ({ role: o.role, side: o.side, status: o.status, filledQty: Number(o.filled_qty),
        price: o.filled_avg_price === null ? null : Number(o.filled_avg_price), filledAt: o.filled_at ? new Date(o.filled_at).toISOString() : null })));
      if (r.status === "pending" || r.status === "cancelled") {
        await sql`update trades set status = ${r.status} where id = ${id}`;
      } else if (r.status === "open") {
        await sql`update trades set status = 'open', qty = ${r.qty}, entry_price = ${r.entryPrice}, entry_at = ${r.entryAt} where id = ${id}`;
      } else {
        const reason = r.exitRole === "take_profit" || r.exitRole === "stop_loss" ? r.exitRole : (t.exit_reason ?? "manual");
        await sql`update trades set status = 'closed', qty = ${r.qty}, entry_price = ${r.entryPrice}, entry_at = ${r.entryAt}, exit_price = ${r.exitPrice},
          exit_at = ${r.exitAt}, exit_reason = ${reason}, pnl = ${r.pnl}, return_pct = ${r.returnPct} where id = ${id}`;
      }
    }
  }
  const tracked = new Set((await sql`select ticker from trades where status in ('pending','open')`).map((r) => r.ticker as string));
  for (const p of positions) if (!tracked.has(p.symbol)) s.notes.push(`The account holds ${p.symbol}, which this system has no record of buying. Please check it.`);
}
