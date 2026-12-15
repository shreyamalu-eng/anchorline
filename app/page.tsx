import Link from "next/link";
import { BrokerNotice, RulesNotice } from "../components/ui";
import { WeekBoard } from "../components/WeekBoard";
import { getPilot, TARGET_TRADES } from "../lib/dashboard/data";
import { pct, usd } from "../lib/dashboard/format";
import { ist } from "../lib/time";

export const dynamic = "force-dynamic";

export default async function Home() {
  const p = await getPilot();
  const last = p.runs.find((r) => r.status === "success" && !r.practice);
  const late = p.health.filter((h) => h.state === "late");
  const views = [
    { href: "/karthik", title: "Investment Head (Karthik)", text: "Every trade with its news link and reason, plus rules, emails, cost and run history.", figure: `${p.completed} of ${TARGET_TRADES} trades completed` },
    { href: "/family", title: "Family view", text: "What one family's share was worth at the start, and what it is worth now.", figure: `${p.families.length} families` },
    { href: "/owner", title: "Owner summary (Mr Anand)", text: "The result on one page, in plain words.", figure: `${usd(p.equity, 0)}, ${pct(p.totalReturnPct)}` },
  ];
  const status = [
    ["Last run", last ? ist(last.at) : "None yet"],
    ["Next run", p.next ? `around ${ist(p.next.at)}` : "Pilot finished"],
    ["Emergency stop", p.killSwitch ? "On: no new buys" : "Off"],
    ["Rules version", String(p.version)],
  ];
  return (
    <>
      {/* The one dark field on the site: it runs edge to edge and belongs to the header above it. */}
      <div className="on-hull relative -mt-8 pb-10 pt-10 text-white before:absolute before:-top-1 before:bottom-0 before:left-1/2 before:-z-10 before:w-screen before:-translate-x-1/2 before:bg-hull sm:-mt-10 sm:pb-12 sm:pt-14">
        <h1 className="display max-w-[22ch] text-4xl font-semibold sm:text-6xl">Every trade has a reason and a sell-by date.</h1>
        <p className="mb-10 mt-4 text-sm text-white/75">Figures from {ist(p.loadedAt)}.</p>
        <WeekBoard p={p} />
      </div>
      <div className="mt-8"><BrokerNotice p={p} /><RulesNotice change={p.latestChange} /></div>
      <ul className="grid gap-4 md:grid-cols-3">
        {views.map((v) => (
          <li key={v.href} className="card relative flex flex-col p-6 transition-colors hover:border-sea">
            <h2 className="text-xl font-semibold"><Link href={v.href} className="after:absolute after:inset-0 after:rounded-[10px]">{v.title}</Link></h2>
            <p className="mt-2 flex-1 text-muted">{v.text}</p>
            <p className="mt-8 font-semibold text-sea-deep">{v.figure}</p>
          </li>
        ))}
      </ul>
      <section aria-label="System status" className="mt-8">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-4">
          {status.map(([k, v]) => <div key={k}><dt className="text-sm text-muted">{k}</dt><dd className="font-semibold">{v}</dd></div>)}
        </dl>
        {late.length > 0 && <p className="mt-5 rounded-md bg-caution-wash px-4 py-3 text-sm text-caution">Overdue: {late.map((h) => h.label.toLowerCase()).join(", ")}. The next run makes up any missed sales first. Every holding also keeps a stop-loss at the broker.</p>}
      </section>
    </>
  );
}
