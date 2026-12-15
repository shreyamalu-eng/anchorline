import type { Metadata } from "next";
import { ValueChart } from "../../components/charts";
import { AsOf, BrokerNotice, Card, Stat, RulesNotice } from "../../components/ui";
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
  const rows = p.points.map((x) => ({ at: x.at, value: h.start * (1 + x.pilot / 100) }));
  return (
    <>
      <BrokerNotice p={p} /><RulesNotice change={p.latestChange} />
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div><h1 className="display text-4xl font-semibold">{family.name}</h1><AsOf p={p} /></div>
        <form action="/family" className="flex items-end gap-2">
          <div><label htmlFor="family" className="block text-sm text-muted">Choose a family</label>
            <select key={family.id} id="family" name="f" defaultValue={family.id} className="mt-1 min-h-11 rounded-md border border-muted bg-surface px-3">{p.families.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
          <button className="min-h-11 rounded-md bg-sea-deep px-4 font-medium text-white hover:bg-hull">Show family</button>
        </form>
      </div>
      {f !== undefined && !asked && <p role="status" className="mt-5 rounded-md bg-caution-wash px-4 py-3 text-sm text-caution">That family number does not exist, so {family.name} is shown instead.</p>}
      {p.illustrative && <p className="mt-5 max-w-prose text-sm text-muted">Illustrative allocation: no real family list was supplied, so the portfolio is split equally between {p.families.length} example families.</p>}

      <p className="mt-10 text-sm text-muted">Worth now</p>
      <p className="display text-6xl font-semibold sm:text-7xl">{usd(h.value)}</p>
      <p className="mt-3 max-w-prose text-lg">{familySentence(h.gain)}</p>
      <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-7 md:grid-cols-4">
        <Stat label="Gain or loss" value={signedUsd(h.gain)} help={pct(h.gainPct)} className={tone(h.gainPct)} />
        <Stat label="Worth at the start" value={usd(h.start)} help={`${h.units.toLocaleString("en-US", { maximumFractionDigits: 2 })} units at $1.00`} />
        <Stat label="Share of the portfolio" value={`${family.sharePct.toFixed(2)}%`} help="Fixed for the pilot" />
        <Stat label="Value of one unit" value={`$${h.nav.toFixed(4)}`} help="Portfolio value ÷ 100,000" />
      </dl>
      <Card title="Value of this share" className="mt-10"><ValueChart rows={rows} name="Value of this share" /></Card>
    </>
  );
}
