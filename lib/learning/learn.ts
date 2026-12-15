import { sql } from "../db";
import type { RunState } from "../jobs/state";
import { getPriceAt } from "../tools/alpaca";
import { PRIOR, trustValue, updateTrust, type Trust } from "./trust";

/** The sentence shown to Karthik. */
export const explainTrust = (key: string, before: number, after: number, ticker: string, excess: number) =>
  `${key} trust ${before.toFixed(2)} → ${after.toFixed(2)} after the ${ticker} trade ${excess > 0 ? "beat" : "lagged"} SPY by ${Math.abs(excess).toFixed(1)}%.`;

/** Compares each newly closed trade with SPY over the same minutes, then adjusts trust. Each trade counts once. */
export async function learn(s: RunState): Promise<void> {
  const closed = await sql`select t.id, t.ticker, t.entry_at, t.exit_at, t.return_pct, t.excess_return_pct, n.source, c.event_type
    from trades t join news_items n on n.id = t.news_item_id join candidates c on c.id = t.candidate_id
    where t.status = 'closed' and not exists (select 1 from trust_history h where h.trade_id = t.id) order by t.exit_at`;
  for (const t of closed) {
    let excess = t.excess_return_pct as number | null;
    if (excess === null) {
      if (!t.entry_at || !t.exit_at) continue;
      const [from, to] = await Promise.all([getPriceAt("SPY", new Date(t.entry_at).toISOString()), getPriceAt("SPY", new Date(t.exit_at).toISOString())]);
      // Too recent for the free data plan: a later run will pick this trade up.
      if (from === null || to === null) continue;
      const spy = (to / from - 1) * 100;
      excess = t.return_pct - spy;
      await sql`update trades set spy_return_pct = ${spy}, excess_return_pct = ${excess} where id = ${t.id}`;
    }
    const read = (r: Record<string, unknown> | undefined): Trust => (r ? { alpha: Number(r.alpha), beta: Number(r.beta) } : PRIOR);
    const source = read((await sql`select alpha, beta from source_trust where source = ${t.source}`)[0]);
    const event = read((await sql`select alpha, beta from event_type_trust where event_type = ${t.event_type}`)[0]);
    const [source2, event2] = [updateTrust(source, excess!), updateTrust(event, excess!)];
    const why = (key: string, a: Trust, b: Trust) => explainTrust(key, trustValue(a), trustValue(b), t.ticker, excess!);
    // One transaction: the history row's unique key stops the same trade being counted twice.
    await sql.transaction([
      sql`insert into trust_history (trade_id, kind, key, trust_before, trust_after, why) values
        (${t.id}, 'source', ${t.source}, ${trustValue(source)}, ${trustValue(source2)}, ${why(t.source, source, source2)}),
        (${t.id}, 'event_type', ${t.event_type}, ${trustValue(event)}, ${trustValue(event2)}, ${why(String(t.event_type).replaceAll("_", " "), event, event2)})`,
      sql`insert into source_trust (source, alpha, beta) values (${t.source}, ${source2.alpha}, ${source2.beta})
        on conflict (source) do update set alpha = excluded.alpha, beta = excluded.beta, updated_at = now()`,
      sql`insert into event_type_trust (event_type, alpha, beta) values (${t.event_type}, ${event2.alpha}, ${event2.beta})
        on conflict (event_type) do update set alpha = excluded.alpha, beta = excluded.beta, updated_at = now()`,
    ]);
    s.learned++;
  }
}
