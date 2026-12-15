import { getConfig } from "../config";
import { sql } from "../db";
import { getAccount, getPositions } from "../tools/alpaca";
import { START_EQUITY } from "./entries";
import { sendAndLog } from "./notify";
import { spyReturnPct } from "./premarket";
import type { RunState } from "./state";

export interface Finished { ticker: string; returnPct: number; excessPct: number | null; pnl: number; exitReason: string; eventType: string; positionPct: number; hasLink: boolean }

const signed = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Conclusions taken from the numbers, including unflattering ones. No model writes these. */
export function lessons(trades: readonly Finished[]): string[] {
  if (trades.length === 0) return ["No trades were completed, so the pilot cannot say whether the approach works."];
  const judged = trades.filter((t) => t.excessPct !== null);
  const out: string[] = [];
  if (judged.length) {
    const beat = judged.filter((t) => t.excessPct! > 0).length;
    out.push(`${beat} of ${judged.length} trades beat the S&P 500 over the same hours; the average difference was ${signed(mean(judged.map((t) => t.excessPct!)))}. With this few trades, that could be luck either way.`);
  }
  const byType = new Map<string, number[]>();
  for (const t of judged) byType.set(t.eventType, [...(byType.get(t.eventType) ?? []), t.excessPct!]);
  const groups = [...byType].map(([k, v]) => ({ k: k.replaceAll("_", " "), n: v.length, avg: mean(v) })).sort((a, b) => b.avg - a.avg);
  const [top, bottom] = [groups[0], groups.at(-1)];
  if (top && bottom && top !== bottom) out.push(`The best kind of news was "${top.k}" (${signed(top.avg)} vs SPY, ${top.n} trades); the worst was "${bottom.k}" (${signed(bottom.avg)}, ${bottom.n} trades).`);
  const count = (r: string) => trades.filter((t) => t.exitReason === r).length;
  const other = trades.length - count("take_profit") - count("stop_loss");
  out.push(`${count("take_profit")} trades hit their profit target, ${count("stop_loss")} hit their stop-loss and ${other} were sold on time limits or size rules.${other > trades.length / 2 ? " Most never reached a target, so the target may be too far away for such short holds." : ""}`);
  return out;
}

export async function sendWrapUp(s: RunState): Promise<void> {
  const c = getConfig();
  const [account, positions, rows, trust, cost, spy] = await Promise.all([
    getAccount(), getPositions(),
    sql`select t.ticker, t.return_pct, t.excess_return_pct, t.pnl, t.exit_reason, t.position_pct, n.link_verified_at, c.event_type
      from trades t join news_items n on n.id = t.news_item_id join candidates c on c.id = t.candidate_id where t.status = 'closed' order by t.return_pct desc`,
    sql`select source, alpha / (alpha + beta) as trust from source_trust order by 2 desc`,
    sql`select coalesce(sum(cost_usd), 0)::float as usd from llm_calls`,
    spyReturnPct(c.PILOT_START).catch(() => null),
  ]);
  const t: Finished[] = rows.map((r) => ({ ticker: r.ticker, returnPct: r.return_pct, excessPct: r.excess_return_pct, pnl: Number(r.pnl), exitReason: r.exit_reason,
    eventType: r.event_type, positionPct: r.position_pct, hasLink: r.link_verified_at !== null }));
  const [best, worst] = [t[0], t.at(-1)];
  const wins = t.filter((x) => x.pnl > 0).length;
  const usd = cost[0]!.usd as number;
  const blocks: [string, string[]][] = [
    ["Result", [
      `The portfolio ended at $${account.equity.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, a return of ${signed((account.equity / START_EQUITY - 1) * 100)}${spy === null ? "" : `, against ${signed(spy)} for the S&P 500 (SPY)`}.`,
      `${t.length} trades were completed against a target of 20.${t.length ? ` ${wins} made money (${Math.round((wins / t.length) * 100)}%).` : ""}`,
      ...(best && worst ? [`Best: ${best.ticker} ${signed(best.returnPct)}. Worst: ${worst.ticker} ${signed(worst.returnPct)}.`] : []),
    ]],
    ["Rules", [
      positions.length === 0 ? "All positions are closed." : `${positions.length} positions are still open: ${positions.map((p) => p.symbol).join(", ")}.`,
      ...(t.length ? [`Largest position when bought: ${Math.max(...t.map((x) => x.positionPct)).toFixed(1)}% of the portfolio.`, `${t.filter((x) => x.hasLink).length} of ${t.length} trades have a verified news link.`] : []),
      account.cash >= 0 ? "No money was borrowed; margin is switched off at the broker." : `Cash is negative: $${account.cash.toFixed(2)}.`,
    ]],
    ["How trust in each source changed", trust.length ? trust.map((r) => `${r.source}: started at 0.50, ended at ${Number(r.trust).toFixed(2)}.`) : ["No source was tested by a completed trade."]],
    ["Lessons", lessons(t)],
    ["Cost", [`AI cost for the whole pilot: $${usd.toFixed(2)} (₹${(usd * c.USD_INR).toFixed(0)}). Hosting $0 (free tiers).`]],
  ];
  const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const footer = "Paper trading only. Not investment advice.";
  const text = [...blocks.flatMap(([h, ls]) => [h.toUpperCase(), ...ls.map((l) => `- ${l}`), ""]), footer].join("\n");
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#f4f6f8;font-family:Inter,Segoe UI,Arial,sans-serif;color:#1c2733">
<div style="max-width:600px;margin:0 auto;padding:20px 12px"><div style="background:#ffffff;border-radius:8px;padding:24px">
<h1 style="margin:0 0 16px;font-size:20px">Pilot wrap-up</h1>
${blocks.map(([h, ls]) => `<h2 style="margin:20px 0 8px;font-size:16px">${h}</h2>\n${ls.map((l) => `<p style="margin:0 0 8px;font-size:14px;line-height:1.5">${esc(l)}</p>`).join("\n")}`).join("\n")}
<p style="margin:24px 0 0;font-size:12px;color:#566473">${footer}</p></div></div></body></html>`;
  await sendAndLog(s.runId, s.dryRun ? "practice_wrap_up" : "wrap_up", { to: s.dryRun ? c.GMAIL_ADDRESS : c.REPORT_TO, subject: `${s.dryRun ? "[PRACTICE] " : ""}Anchorline pilot — final wrap-up`, text, html });
}
