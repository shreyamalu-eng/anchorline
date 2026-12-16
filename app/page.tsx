import Link from "next/link";
import { Performance } from "../components/charts";
import { BrokerNotice, Card, Change, PageHeader, RulesNotice } from "../components/ui";
import { WeekBoard } from "../components/WeekBoard";
import { getPilot, TARGET_TRADES } from "../lib/dashboard/data";
import { pct, signedUsd, usd } from "../lib/dashboard/format";
import { gapText } from "../lib/dashboard/words";
import { ist } from "../lib/time";

export const dynamic = "force-dynamic";
const span = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

export default async function Home() {
  const p = await getPilot();
  const last = p.runs.find((r) => r.status === "success" && !r.practice);
  const late = p.health.filter((h) => h.state === "late");
  const broken = p.checks.filter((c) => c.ok === false).length;
  const dayPct = p.dayPnl === null ? null : (p.dayPnl / (p.equity - p.dayPnl)) * 100;
  const views = [
    { href: "/karthik", title: "Investment head", who: "Karthik", text: "Every trade with its news link and reason, plus rules, emails, cost and run history.", figure: `${p.completed} of ${TARGET_TRADES} trades completed` },
    { href: "/family", title: "Family view", who: "Each family's contact", text: "What one family's share was worth at the start, and what it is worth now.", figure: `${p.families.length} families` },
    { href: "/owner", title: "Owner summary", who: "Mr Anand", text: "The result on one page, in plain words.", figure: `${usd(p.equity, 0)}, ${pct(p.totalReturnPct)}` },
  ];
  const account: [string, string, string?][] = [
    ["Cash", usd(p.cash), `${((p.cash / p.equity) * 100).toFixed(1)}% of the portfolio`],
    ["Holdings", String(p.positions.length), p.positions.length === 1 ? "stock held now" : "stocks held now"],
    ["Trades completed", `${p.completed} of ${TARGET_TRADES}`, "the committee's minimum"],
    ["Rules", broken ? `${broken} broken` : "All kept", `version ${p.version}`],
    ["Emergency stop", p.killSwitch ? "On" : "Off", p.killSwitch ? "no new buys" : "buying allowed"],
    ["Last run", last ? ist(last.at) : "None yet", last?.job],
  ];
  return (
    <>
      <BrokerNotice p={p} /><RulesNotice change={p.latestChange} />
      <PageHeader p={p} title="Overview" sub={`Anchorline Capital's news-driven paper-trading pilot, ${span(p.pilotStart)} to ${span(p.pilotEnd)}.`} />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Performance eyebrow="Portfolio value" value={usd(p.equity)} unit="%" mainName="Pilot" spyName="S&P 500 (SPY)" label="Return of the pilot and of the S&P 500 since the pilot began"
          rows={p.points.map((x) => ({ at: x.at, main: x.pilot, spy: x.spy }))}
          pills={<>
            <Change value={dayPct}>{p.dayPnl === null ? "Today n/a" : `${signedUsd(p.dayPnl)} (${pct(dayPct)}) today`}</Change>
            <Change value={p.totalReturnPct}>{pct(p.totalReturnPct)} since the start</Change>
            <span className="text-muted">{gapText(p)} against the S&P 500</span>
          </>} />

        <Card title="Account" note="From the broker's own figures" className="rise rise-2">
          <dl className="divide-y divide-line">
            {account.map(([k, v, help]) => (
              <div key={k} className="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
                <dt className="text-[13px] text-muted">{k}</dt>
                <dd className="text-right"><span className={`text-sm font-semibold ${k === "Rules" && broken ? "text-loss" : k === "Emergency stop" && p.killSwitch ? "text-caution" : ""}`}>{v}</span>{help && <span className="block text-[11px] text-muted">{help}</span>}</dd>
              </div>
            ))}
          </dl>
          <Link href="/karthik" className="btn btn-primary mt-5 w-full">See every trade</Link>
        </Card>
      </div>

      {late.length > 0 && <p role="status" className="mt-5 rounded-xl border border-caution/20 bg-caution-wash px-4 py-3 text-sm text-caution">Overdue: {late.map((h) => h.label.toLowerCase()).join(", ")}. The next run makes up any missed sales first. Every holding also keeps a stop-loss at the broker.</p>}

      <Card title="Pilot week" note="Every trade drawn from the day it was bought to the day it must be sold by" className="rise rise-3 mt-5"><WeekBoard p={p} /></Card>

      <h2 className="mb-3 mt-8 text-[15px] font-semibold">Views</h2>
      <ul className="rise rise-4 grid gap-4 md:grid-cols-3">
        {views.map((v) => (
          <li key={v.href} className="card group relative flex flex-col p-5 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[var(--shadow-pop)]">
            <p className="eyebrow">For {v.who}</p>
            <h3 className="mt-1 text-base font-semibold"><Link href={v.href} className="after:absolute after:inset-0 after:rounded-[12px]">{v.title}</Link></h3>
            <p className="mt-1.5 flex-1 text-[13px] text-muted">{v.text}</p>
            <p className="mt-5 flex items-center justify-between text-sm font-semibold">{v.figure}<span aria-hidden className="transition-transform duration-200 group-hover:translate-x-1">→</span></p>
          </li>
        ))}
      </ul>
    </>
  );
}
