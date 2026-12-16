import type { Metadata } from "next";
import Link from "next/link";
import { Performance } from "../../components/charts";
import { BrokerNotice, Card, Change, Checks, PageHeader, RulesNotice, Stat } from "../../components/ui";
import { getPilot, START, TARGET_TRADES, type TradeRow } from "../../lib/dashboard/data";
import { EXIT_LABEL, pct, signedUsd, tone, usd } from "../../lib/dashboard/format";
import { bestAndWorst, gapText, ownerSummary } from "../../lib/dashboard/words";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Owner summary" };

function Trade({ label, t, none }: { label: string; t: TradeRow | null; none: string }) {
  return (
    <div className="rounded-xl border border-line bg-raised p-4">
      <h3 className="eyebrow">{label}</h3>
      {t ? <><p className="mt-1 flex items-baseline gap-2"><span className="ticker text-xl">{t.ticker}</span><span className={`text-sm font-semibold ${tone(t.returnPct)}`}>{pct(t.returnPct)}</span></p>
        <p className="text-xs text-muted">{signedUsd(t.pnl ?? 0)}. {t.exitReason ? EXIT_LABEL[t.exitReason] : ""}</p>
        <p className="mt-2 text-[13px]"><a href={t.url} target="_blank" rel="noopener noreferrer" className="link">{t.headline}<span className="sr-only"> (opens in a new tab)</span></a></p></>
        : <p className="mt-1 text-sm text-muted">{none}</p>}
    </div>
  );
}

export default async function Owner() {
  const p = await getPilot();
  const { best, worst } = bestAndWorst(p.trades);
  const failed = p.checks.filter((c) => c.ok === false).length, unknown = p.checks.filter((c) => c.ok === null).length;
  return (
    <>
      <BrokerNotice p={p} /><RulesNotice change={p.latestChange} />
      <PageHeader p={p} title="Owner summary" sub="For Mr Anand: how the portfolio is doing, in one page." />

      <Performance eyebrow="Portfolio value" value={usd(p.equity, 0)} unit="%" mainName="Pilot" spyName="S&P 500 (SPY)" label="Return of the pilot and of the S&P 500 since the pilot began"
        rows={p.points.map((x) => ({ at: x.at, main: x.pilot, spy: x.spy }))}
        pills={<><Change value={p.totalReturnPct}>{pct(p.totalReturnPct)} since the start</Change><span className="text-muted">{gapText(p)} against the S&P 500</span></>} />

      <p className="rise rise-2 mt-5 max-w-[70ch] text-[15px] leading-relaxed">{ownerSummary(p, START)}</p>

      <dl className="rise rise-2 mt-5 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Total return" value={pct(p.totalReturnPct)} help="From $100,000" className={tone(p.totalReturnPct)} />
        <Stat label="Against the US market" value={gapText(p)} help={`S&P 500 (SPY) ${pct(p.spyReturnPct)}`} className={p.spyReturnPct === null ? "text-ink" : tone(p.totalReturnPct - p.spyReturnPct)} />
        <Stat label="Trades completed" value={`${p.completed} of ${TARGET_TRADES}`} help={`${p.trades.length - p.completed} open now`} />
      </dl>

      <div className="rise rise-3 mt-5 grid items-start gap-5 lg:grid-cols-2">
        <Card title="Best and worst trade"><div className="grid gap-3 sm:grid-cols-2">
          <Trade label="Best" t={best} none="Nothing has been sold yet." />
          <Trade label="Worst" t={worst} none={best ? "Only one trade has been sold so far." : "Nothing has been sold yet."} />
        </div></Card>
        <Card title="What keeps the risk in check" note={failed ? `${failed} of ${p.checks.length} limits ${failed === 1 ? "is" : "are"} broken right now.` : unknown ? `${unknown} of ${p.checks.length} limits could not be checked just now.` : "Every limit is being kept right now. The yellow tick is the limit."}><Checks checks={p.checks} /></Card>
      </div>
      <Link href="/karthik" className="btn btn-ghost mt-6">See every trade and its reason <span aria-hidden>→</span></Link>
    </>
  );
}
