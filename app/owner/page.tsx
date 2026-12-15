import type { Metadata } from "next";
import Link from "next/link";
import { AsOf, BrokerNotice, Card, Checks, Stat, RulesNotice } from "../../components/ui";
import { getPilot, START, TARGET_TRADES, type TradeRow } from "../../lib/dashboard/data";
import { EXIT_LABEL, pct, signedUsd, tone, usd } from "../../lib/dashboard/format";
import { bestAndWorst, gapText, ownerSummary } from "../../lib/dashboard/words";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Owner summary" };

function Trade({ label, t, none }: { label: string; t: TradeRow | null; none: string }) {
  return (
    <div>
      <h3 className="text-sm text-muted">{label}</h3>
      {t ? <><p className="mt-1 text-2xl font-semibold tracking-tight">{t.ticker} <span className={tone(t.returnPct)}>{pct(t.returnPct)}</span></p>
        <p className="text-sm text-muted">{signedUsd(t.pnl ?? 0)}. {t.exitReason ? EXIT_LABEL[t.exitReason] : ""}</p>
        <p className="mt-1 text-sm"><a href={t.url} target="_blank" rel="noopener noreferrer" className="link">{t.headline}<span className="sr-only"> (opens in a new tab)</span></a></p></>
        : <p className="mt-1 text-sm">{none}</p>}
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
      <h1 className="display text-4xl font-semibold">Owner summary for Mr Anand</h1>
      <AsOf p={p} />
      <p className="mt-10 text-sm text-muted">Portfolio value</p>
      <p className="display text-6xl font-semibold sm:text-8xl">{usd(p.equity, 0)}</p>
      <p className="mt-5 max-w-[65ch] text-lg leading-relaxed">{ownerSummary(p, START)}</p>
      <dl className="mt-9 grid grid-cols-2 gap-x-6 gap-y-7 md:grid-cols-3">
        <Stat label="Total return" value={pct(p.totalReturnPct)} help="From $100,000" className={tone(p.totalReturnPct)} />
        <Stat label="Against the US market" value={gapText(p)} help={`S&P 500 (SPY) ${pct(p.spyReturnPct)}`} className={p.spyReturnPct === null ? "text-ink" : tone(p.totalReturnPct - p.spyReturnPct)} />
        <Stat label="Trades completed" value={`${p.completed} of ${TARGET_TRADES}`} help={`${p.trades.length - p.completed} open now`} />
      </dl>
      <div className="mt-10 grid items-start gap-6 lg:grid-cols-2">
        <Card title="Best and worst trade"><div className="grid gap-6 sm:grid-cols-2">
          <Trade label="Best" t={best} none="Nothing has been sold yet." />
          <Trade label="Worst" t={worst} none={best ? "Only one trade has been sold so far." : "Nothing has been sold yet."} />
        </div></Card>
        <Card title="What keeps the risk in check" note={failed ? `${failed} of ${p.checks.length} limits ${failed === 1 ? "is" : "are"} broken right now.` : unknown ? `${unknown} of ${p.checks.length} limits could not be checked just now.` : "Every limit is being kept right now. The black tick is the limit."}><Checks checks={p.checks} /></Card>
      </div>
      <p className="mt-6 text-sm"><Link href="/karthik" className="link">See every trade and its reason</Link></p>
    </>
  );
}
