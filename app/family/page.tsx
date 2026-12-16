import type { Metadata } from "next";
import { Performance } from "../../components/charts";
import { BrokerNotice, Change, PageHeader, RulesNotice, Stat } from "../../components/ui";
import { getPilot, START } from "../../lib/dashboard/data";
import { pct, signedUsd, tone, usd } from "../../lib/dashboard/format";
import { familyHolding, familySentence } from "../../lib/dashboard/words";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Family view" };

export default async function Family({ searchParams }: { searchParams: Promise<{ f?: string | string[] }> }) {
  const [{ f }, p] = await Promise.all([searchParams, getPilot()]);
  const asked = f === undefined ? undefined : p.families.find((x) => String(x.id) === f);
  const family = asked ?? p.families[0];
  if (!family) return <h1 className="text-2xl font-semibold">No families are set up yet.</h1>;
  const h = familyHolding(family.sharePct, p.equity, START);
  const rows = p.points.map((x) => ({ at: x.at, main: h.start * (1 + x.pilot / 100) }));
  return (
    <>
      <BrokerNotice p={p} /><RulesNotice change={p.latestChange} />
      <PageHeader p={p} title={family.name} sub="Your family's share of the pilot portfolio.">
        <form action="/family" className="flex items-end gap-2">
          <div><label htmlFor="family" className="eyebrow block">Choose a family</label>
            <select key={family.id} id="family" name="f" defaultValue={family.id} className="mt-1 min-h-10 rounded-lg border border-line bg-surface px-3 text-sm font-medium hover:border-line-strong">{p.families.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
          <button className="btn btn-primary">Show family</button>
        </form>
      </PageHeader>
      {f !== undefined && !asked && <p role="status" className="mb-5 rounded-xl border border-caution/20 bg-caution-wash px-4 py-3 text-sm text-caution">That family number does not exist, so {family.name} is shown instead.</p>}

      <Performance eyebrow="Worth now" value={usd(h.value)} unit="$" mainName="Value of this share" label="Value of this family's share since the pilot began" rows={rows}
        pills={<><Change value={h.gainPct}>{signedUsd(h.gain)} ({pct(h.gainPct)})</Change><span className="text-muted">{familySentence(h.gain)}</span></>} />

      <dl className="rise rise-2 mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Gain or loss" value={signedUsd(h.gain)} help={pct(h.gainPct)} className={tone(h.gainPct)} />
        <Stat label="Worth at the start" value={usd(h.start)} help={`${h.units.toLocaleString("en-US", { maximumFractionDigits: 2 })} units at $1.00`} />
        <Stat label="Share of the portfolio" value={`${family.sharePct.toFixed(2)}%`} help="Fixed for the pilot" />
        <Stat label="Value of one unit" value={`$${h.nav.toFixed(4)}`} help="Portfolio value ÷ 100,000" />
      </dl>
      {p.illustrative && <p className="mt-5 max-w-prose text-xs text-muted">Illustrative allocation: no real family list was supplied, so the portfolio is split equally between {p.families.length} example families.</p>}
    </>
  );
}
