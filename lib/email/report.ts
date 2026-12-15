import type { RunState } from "../jobs/state";
import { longDate } from "../time";

export interface ReportTrade { ticker: string; qty: number; positionPct: number; why: string; url: string; source: string; exit: string }
export interface ClosedTrade { ticker: string; pnl: number; returnPct: number; excessPct: number | null; exitReason: string; url: string }
export interface ReportData {
  state: RunState;
  dayNumber: number;
  practice: boolean;
  equity: number; dayPnl: number; totalReturnPct: number; spyReturnPct: number | null; cashPct: number;
  completed: number; openPositions: number;
  newTrades: ReportTrade[];
  /** Opened by the intraday runs since the last report. */
  earlierTrades: ReportTrade[];
  /** Sales, trims and notes from runs since the last report. */
  otherActivity: string[];
  closed: ClosedTrade[];
  trustChanges: string[];
  rulesSummary: string;
  minScore: number;
  costRecentUsd: number; costToDateUsd: number; usdInr: number;
  dashboardUrl?: string;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
const EXIT: Record<string, string> = { take_profit: "hit its profit target", stop_loss: "hit its stop-loss", time: "reached the hold limit", pilot_end: "closed for the end of the pilot", trim: "trimmed to the size limit", manual: "closed manually" };

/** Why nothing was bought, from recorded counts and the best rejected idea. */
export function quietDay(s: RunState, minScore: number): string {
  // Stopped before any news was read: "scanned 0 articles" would hide the real reason.
  if (s.counts.fetched + s.counts.filings === 0 && s.notes.length) return s.notes.join(" ");
  const ideas = s.decisions.filter((d) => d.decision === "skipped").sort((a, b) => b.score - a.score);
  const scanned = `Scanned ${s.counts.fetched} news articles and ${s.counts.filings} SEC filings; ${s.counts.analysed} were about tradeable US stocks and were analysed.`;
  const top = ideas[0];
  return top ? `${scanned} None passed every rule. The strongest idea was ${top.ticker} (score ${top.score.toFixed(2)}, minimum ${minScore.toFixed(2)}): ${top.reason}.` : `${scanned} There was nothing to consider.`;
}

/** One section list drives both versions, so the HTML and plain text can never disagree. */
export function buildReport(r: ReportData): { subject: string; html: string; text: string } {
  const { state: s } = r;
  const n = r.newTrades.length;
  const subject = `${r.practice ? "[PRACTICE] " : ""}Anchorline pilot — Day ${r.dayNumber} report — ${longDate(s.today)} (${n} new trade${n === 1 ? "" : "s"})`;
  const kpis: [string, string][] = [
    ["Portfolio value", money(r.equity)],
    ["Change today", money(r.dayPnl)],
    ["Total return", pct(r.totalReturnPct)],
    ["S&P 500 (SPY), same period", r.spyReturnPct === null ? "not available" : pct(r.spyReturnPct)],
    ["Cash", `${r.cashPct.toFixed(1)}%`],
    ["Completed trades", `${r.completed} of 20`],
    ["Open positions", String(r.openPositions)],
  ];
  const line = (t: ReportTrade) => ({ text: `${t.ticker}: ${t.qty} shares, ${t.positionPct.toFixed(1)}% of portfolio. ${t.why} Exit: ${t.exit}.`, link: { label: `Read the news (${t.source})`, url: t.url } });
  const failed = s.decisions.filter((d) => d.decision === "failed");
  const sections: { title: string; lines: { text: string; link?: { label: string; url: string } }[] }[] = [
    {
      title: r.practice ? "Trades it would have placed" : "New trades for tonight's open",
      lines: n ? r.newTrades.map(line) : [{ text: `No trades. ${quietDay(s, r.minScore)}` }],
    },
    ...(r.earlierTrades.length ? [{ title: "Bought during the last session", lines: r.earlierTrades.map(line) }] : []),
    {
      title: "Trades closed since the last report",
      lines: r.closed.length ? r.closed.map((c) => ({
        text: `${c.ticker}: ${money(c.pnl)} (${pct(c.returnPct)}${c.excessPct === null ? "" : `, ${pct(c.excessPct)} vs SPY`}). It ${EXIT[c.exitReason] ?? c.exitReason}.`, link: { label: "Original news", url: c.url } }))
        : [{ text: "None." }],
    },
    ...(r.otherActivity.length ? [{ title: "Other activity", lines: r.otherActivity.map((text) => ({ text })) }] : []),
    { title: "What the system learned", lines: (r.trustChanges.length ? r.trustChanges : ["No change. Trust in each source is updated when a trade closes."]).map((text) => ({ text })) },
    { title: "Rules in force", lines: [{ text: r.rulesSummary }] },
    ...(s.notes.length || failed.length ? [{ title: "Please note", lines: [...s.notes.map((text) => ({ text })), ...failed.map((f) => ({ text: `${f.ticker}: ${f.reason}.` }))] }] : []),
    { title: "Running cost", lines: [{ text: `AI cost since the last report ${usd(r.costRecentUsd, r.usdInr)}; to date ${usd(r.costToDateUsd, r.usdInr)}. Hosting $0 (free tiers).` }] },
  ];
  const footer = "Paper trading only. Not investment advice.";
  const banner = r.practice ? "Practice run. No orders were sent." : null;

  const text = [
    ...(banner ? [banner, ""] : []), ...kpis.map(([k, v]) => `${k}: ${v}`), "",
    ...sections.flatMap((x) => [x.title.toUpperCase(), ...x.lines.map((l) => `- ${l.text}${l.link ? `\n  ${l.link.label}: ${l.link.url}` : ""}`), ""]),
    ...(r.dashboardUrl ? [`Dashboard: ${r.dashboardUrl}/karthik`, ""] : []), footer,
  ].join("\n");

  const cell = "padding:7px 0;border-bottom:1px solid #e5e9ee;font-size:14px";
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#f4f6f8;font-family:Inter,Segoe UI,Arial,sans-serif;color:#1c2733">
<div style="max-width:600px;margin:0 auto;padding:20px 12px"><div style="background:#ffffff;border-radius:8px;padding:24px">
${banner ? `<p style="margin:0 0 16px;padding:10px 12px;background:#fff6dd;border-radius:6px;font-size:14px">${banner}</p>` : ""}
<h1 style="margin:0 0 4px;font-size:20px">Day ${r.dayNumber} report</h1><p style="margin:0 0 16px;font-size:14px;color:#566473">${longDate(s.today)}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">
${kpis.map(([k, v]) => `<tr><td style="${cell};color:#566473">${esc(k)}</td><td align="right" style="${cell};font-weight:600;font-variant-numeric:tabular-nums">${esc(v)}</td></tr>`).join("\n")}
</table>
${sections.map((x) => `<h2 style="margin:24px 0 8px;font-size:16px">${esc(x.title)}</h2>\n${x.lines.map((l) =>
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.5">${esc(l.text)}${l.link ? `<br><a href="${esc(l.link.url)}" style="color:#0f5a75">${esc(l.link.label)}</a>` : ""}</p>`).join("\n")}`).join("\n")}
${r.dashboardUrl ? `<p style="margin:24px 0 0"><a href="${esc(r.dashboardUrl)}/karthik" style="color:#0f5a75;font-size:14px;font-weight:600">Open the dashboard</a></p>` : ""}
<p style="margin:24px 0 0;font-size:12px;color:#566473">${footer}</p></div></div></body></html>`;
  return { subject, html, text };
}

const usd = (n: number, rate: number) => `$${n.toFixed(4)} (₹${(n * rate).toFixed(2)})`;
