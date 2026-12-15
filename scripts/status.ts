import { config } from "dotenv";
import { sql } from "../lib/db";
import { getAccount, getAccountConfig, getClock, getOrders, getPositions, type Order } from "../lib/tools/alpaca";
import { ist } from "../lib/time";

/** Usage: pnpm status. Read-only view of the paper account, the brakes and the latest runs. */
config({ path: ".env.local", quiet: true });
const [a, k, positions, orders, clock, settings, [rules], runs] = await Promise.all([
  getAccount(), getAccountConfig(), getPositions(), getOrders("open"), getClock(),
  sql`select value from settings where key = 'kill_switch'`,
  sql`select version, params_json as p from conditions order by version desc limit 1`,
  sql`select job, slot, status, dry_run, forced, started_at, error from runs order by started_at desc limit 6`,
]);

console.log(`Paper account: $${a.equity.toFixed(2)}, cash $${a.cash.toFixed(2)}, margin x${k.max_margin_multiplier}, shorting ${k.no_shorting ? "off" : "ON"}, ${a.trading_blocked ? "BLOCKED" : "active"}`);
console.log(`Market ${clock.is_open ? "open" : "closed"}; kill switch ${settings[0]?.value === false ? "off" : "ON"}`);
console.log(`Rules v${rules?.version}: max ${rules?.p.max_position_pct}% per stock, hold ${rules?.p.max_hold_trading_days} days, minimum score ${rules?.p.min_score}`);

console.log(`Positions (${positions.length}):`);
for (const p of positions) {
  const share = ((p.market_value ?? 0) / a.equity) * 100;
  console.log(`  ${p.symbol} ${p.qty} @ $${p.avg_entry_price.toFixed(2)}, now $${p.current_price?.toFixed(2)}, ${share.toFixed(1)}% of portfolio, P&L $${p.unrealized_pl?.toFixed(2)}`);
}

const exit = (o: Pick<Order, "type" | "limit_price" | "stop_price" | "status">) => `${o.type} ${o.limit_price ?? o.stop_price ?? ""} ${o.status}`;
console.log(`Open orders (${orders.length}):`);
for (const o of orders) console.log(`  ${o.side} ${o.qty} ${o.symbol} ${[exit(o), ...(o.legs ?? []).map(exit)].join(" + ")}`);

console.log("Latest runs:");
for (const r of runs) {
  console.log(`  ${ist(r.started_at)} ${r.job} ${r.slot}: ${r.status}, ${r.dry_run ? "practice" : "LIVE paper"}${r.forced ? ", by hand" : ""}${r.error ? `, ${r.error}` : ""}`);
}
