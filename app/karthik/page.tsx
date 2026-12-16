import type { Metadata } from "next";
import { CostChart, Performance } from "../../components/charts";
import { Table } from "../../components/Table";
import { Tabs } from "../../components/Tabs";
import { Trades } from "../../components/Trades";
import { BrokerNotice, Card, Change, Checks, Empty, PageHeader, Stat, Tag, RulesNotice } from "../../components/ui";
import { getPilot, TARGET_TRADES, type IdeaRow, type Pilot, type TrustRow } from "../../lib/dashboard/data";
import { eventName, pct, signedUsd, tone, usd } from "../../lib/dashboard/format";
import { gapText, ruleLines } from "../../lib/dashboard/words";
import { ist } from "../../lib/time";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Investment head" };

const nextText = (p: Pilot) => (p.next ? `The next run is around ${ist(p.next.at)}.` : "The pilot has finished.");

function Ideas({ rows }: { rows: IdeaRow[] }) {
  return <Table label="News considered" columns={[{ label: "When" }, { label: "Stock" }, { label: "News", wide: true }, { label: "Score", right: true }, { label: "Decision", wide: true }]}
    rows={rows.map((k) => ({ key: k.id, cells: [
      ist(k.at), <span key="t" className="ticker">{k.ticker}</span>,
      <a key="u" href={k.url} target="_blank" rel="noopener noreferrer" className="link">{k.headline}<span className="sr-only"> (opens in a new tab)</span></a>,
      k.score.toFixed(2),
      <span key="d">{k.decision === "traded" ? <Tag tone="sea">Bought</Tag> : k.decision === "failed" ? <Tag tone="caution">Order failed</Tag> : <Tag>Skipped</Tag>} <span className="text-muted">{k.why}</span></span>,
    ] }))} />;
}

function Trust({ title, rows, name }: { title: string; rows: TrustRow[]; name: (k: string) => string }) {
  return (
    <div>
      <h3 className="font-semibold">{title}</h3>
      {rows.length === 0 ? <p className="mt-2 text-sm text-muted">All at the starting 0.50.</p> : (
        <ul className="mt-3 space-y-3 text-sm">
          {rows.map((r) => (
            <li key={r.key}>
              <div className="flex justify-between gap-3"><span>{name(r.key)} <span className="text-muted">({r.trades} {r.trades === 1 ? "trade" : "trades"})</span></span><strong>{r.trust.toFixed(2)}</strong></div>
              <div aria-hidden className="relative mt-1.5 h-1.5 rounded-full bg-ground"><div className="h-1.5 rounded-full bg-ink" style={{ width: `${r.trust * 100}%` }} /><div className="absolute -top-1 left-1/2 h-3.5 w-[3px] -translate-x-1/2 rounded-full bg-signal ring-2 ring-surface" /></div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default async function Karthik() {
  const p = await getPilot();
  const now = new Map(p.positions.map((x) => [x.symbol, x.current_price]));
  const trades = p.trades.map((t) => ({ ...t, nowPrice: t.status === "open" ? now.get(t.ticker) ?? null : null }));
  const open = p.trades.filter((t) => t.status !== "closed").length;
  const top = p.checks.find((c) => c.key === "size")?.gauge;
  const live = p.runs.filter((r) => !r.practice);
  const practice = p.runs.filter((r) => r.practice);
  const recent = 30;

  const runTable = (rows: typeof p.runs, label: string) => <Table label={label} columns={[{ label: "Started" }, { label: "Job" }, { label: "Result" }, { label: "Took", right: true }, { label: "AI cost", right: true }, { label: "Notes", wide: true }]}
    rows={rows.map((r) => ({ key: r.id, cells: [ist(r.at), `${r.job}${r.manual ? " (by hand)" : ""}`,
      r.status === "success" ? <Tag key="s" tone="sea">✓ Finished</Tag> : r.status === "running" ? <Tag key="s">Running</Tag> : <Tag key="s" tone="caution">✕ {r.status}</Tag>,
      r.seconds === null ? "n/a" : `${r.seconds} s`, usd(r.costUsd, 4), r.notes.length ? <span key="n" className="text-muted">{r.notes.join(" ")}</span> : <span key="n" className="text-muted">None</span>] }))} />;

  return (
    <>
      <BrokerNotice p={p} /><RulesNotice change={p.latestChange} />
      <PageHeader p={p} title="Investment head" sub="For Karthik: every trade, its reason, the rules and the cost of running the system." />
      {p.killSwitch && <p role="status" className="mb-5 rounded-xl border border-caution/20 bg-caution-wash px-4 py-3 text-sm font-medium text-caution">The emergency stop is on. No new stocks will be bought; current holdings are still sold on time.</p>}


      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Performance eyebrow="Return since the pilot began" value={pct(p.totalReturnPct)} unit="%" mainName="Pilot" spyName="S&P 500 (SPY)" label="Return of the pilot and of the S&P 500 since the pilot began"
          rows={p.points.map((x) => ({ at: x.at, main: x.pilot, spy: x.spy }))}
          pills={<><Change value={p.dayPnl}>{p.dayPnl === null ? "Today n/a" : `${signedUsd(p.dayPnl)} today`}</Change><span className="text-muted">{gapText(p)} against the S&P 500. Both start at zero.</span></>} />
        <Card title="Inside the rules?" note="From the broker's own figures. The yellow tick is the limit." className="rise rise-2"><Checks checks={p.checks} /></Card>
      </div>

      <dl className="rise rise-2 mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Portfolio value" value={usd(p.equity)} help={p.dayPnl === null ? "Last saved figure" : `${signedUsd(p.dayPnl)} since the last close`} />
        <Stat label="Total return" value={pct(p.totalReturnPct)} help="From $100,000.00" className={tone(p.totalReturnPct)} />
        <Stat label="Against the S&P 500" value={gapText(p)} help={`S&P 500 (SPY) ${pct(p.spyReturnPct)}`} className={p.spyReturnPct === null ? "text-ink" : tone(p.totalReturnPct - p.spyReturnPct)} />
        <Stat label="Cash" value={`${((p.cash / p.equity) * 100).toFixed(1)}%`} help={usd(p.cash)} />
        <Stat label="Trades completed" value={`${p.completed} of ${TARGET_TRADES}`} help={`${open} open now`} />
        <Stat label="Win rate" value={p.completed ? `${Math.round((p.wins / p.completed) * 100)}%` : "n/a"} help={p.completed ? `${p.wins} of ${p.completed} made money` : "No sales yet"} />
        <Stat label="Largest holding" value={top ? `${top.value.toFixed(1)}%` : "n/a"} help={`Limit ${p.rules.max_position_pct}%`} />
        <Stat label="AI cost today" value={usd(p.costTodayUsd)} help={`₹${(p.costTodayUsd * p.usdInr).toFixed(2)} at ₹${p.usdInr} to $1`} />
      </dl>

      <div className="mt-5">
        <Tabs label="Pilot records" items={[
          { id: "trades", label: "Trades", count: trades.length, panel: trades.length ? <><p className="mb-4 text-sm text-muted">Choose a stock to see why it was bought, how it scored and its order numbers.</p><Trades trades={trades} /></> : <Empty title="No trades yet">{nextText(p)} A trade appears here once verified news passes every rule.</Empty> },
          { id: "considered", label: "Considered", count: p.ideas.length, panel: p.ideas.length ? <><Ideas rows={p.ideas.slice(0, recent)} />{p.ideas.length > recent && <details className="mt-4 text-sm"><summary className="w-fit py-1 font-medium hover:underline">Show {p.ideas.length - recent} older items</summary><Ideas rows={p.ideas.slice(recent)} /></details>}</> : <Empty title="Nothing considered yet">{nextText(p)} Every piece of good news the system weighs is listed here, with the reason it was bought or skipped.</Empty> },
          { id: "trust", label: "Trust", panel: <>
            <p className="max-w-prose text-sm text-muted">Every source and kind of news starts at 0.50. When a trade beats the S&P 500 its trust goes up, and when it lags its trust goes down. Higher trust means a higher score next time.</p>
            <div className="mt-6 grid gap-8 md:grid-cols-2"><Trust title="News sources" rows={p.sources} name={(k) => k} /><Trust title="Kinds of news" rows={p.events} name={eventName} /></div>
            <h3 className="mt-8 font-semibold">What changed, and why</h3>
            {p.trustLog.length ? <ul className="mt-2 divide-y divide-line text-sm">{p.trustLog.map((l, i) => <li key={i} className="py-2"><span className="text-muted">{ist(l.at)}:</span> {l.why}</li>)}</ul> : <p className="mt-2 text-sm text-muted">No changes yet. The first comes after the first sale.</p>}
          </> },
          { id: "rules", label: "Rules", panel: <>
            <h3 className="font-semibold">In force now: version {p.version}</h3>
            <dl className="mt-3 grid gap-x-10 text-sm md:grid-cols-2">{ruleLines(p.rules).map(([k, v]) => <div key={k} className="flex justify-between gap-6 border-b border-line/70 py-2"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}</dl>
            <h3 className="mb-2 mt-8 font-semibold">Every version</h3>
            <Table label="Rule versions" columns={[{ label: "Version" }, { label: "From" }, { label: "Changed by" }, { label: "What changed", wide: true }, { label: "Email behind it", wide: true }]}
              rows={p.versions.map((v) => ({ key: v.version, cells: [v.version, ist(v.at), v.by, v.summary, v.emailSubject ?? <span key="e" className="text-muted">None</span>] }))} />
          </> },
          { id: "emails", label: "Emails", count: p.emails.length, panel: <>
            <p className="mb-4 max-w-prose text-sm text-muted">Only mail about the pilot is recorded. Message text is not shown, and other people's addresses are shortened.</p>
            {p.emails.length ? <Table label="Emails" columns={[{ label: "When" }, { label: "Direction" }, { label: "Who" }, { label: "Subject", wide: true }, { label: "Type" }, { label: "Action", wide: true }]}
              rows={p.emails.map((e) => ({ key: e.id, cells: [ist(e.at), e.incoming ? "Received" : e.status === "sent" ? "Sent" : `Out, ${e.status.replace(/_/g, " ")}`, e.who, e.subject, e.kind, <span key="a" className="text-muted">{e.action ?? "None"}</span>] }))} /> : <Empty title="No emails yet">The first evening report appears here after it is sent.</Empty>}
          </> },
          { id: "cost", label: "Cost", panel: p.costDays.length ? <>
            <p className="mb-4 max-w-prose text-sm text-muted">The AI reads news and emails. So far it has cost {usd(p.costTotalUsd)} (₹{(p.costTotalUsd * p.usdInr).toFixed(2)}), including practice runs. Everything else runs on free plans.</p>
            <CostChart days={p.costDays} />
            <div className="mt-6"><Table label="AI cost by day" columns={[{ label: "Day" }, { label: "AI calls", right: true }, { label: "Tokens", right: true }, { label: "Cost", right: true }]} rows={p.costDays.toReversed().map((d) => ({ key: d.day, cells: [d.day, d.calls, d.tokens.toLocaleString("en-US"), usd(d.usd, 4)] }))} /></div>
            <p className="mt-3 text-sm text-muted">The Runs tab shows the cost of each run.</p>
          </> : <Empty title="No AI cost yet">Cost appears after the first run reads the news.</Empty> },
          { id: "runs", label: "Runs", panel: <>
            <h3 className="font-semibold">Last successful run of each job</h3>
            <ul className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">{p.health.map((h) => <li key={h.job} className="flex items-start justify-between gap-3 rounded-xl border border-line bg-raised p-3"><span><span className="font-medium">{h.label}</span><span className="block text-muted">{h.lastOk ? ist(h.lastOk) : "Not run yet"}</span></span>{h.state === "ok" ? <Tag tone="sea">✓ On time</Tag> : h.state === "late" ? <Tag tone="caution">! Overdue</Tag> : <Tag>Waiting</Tag>}</li>)}</ul>
            <h3 className="mb-2 mt-8 font-semibold">Live runs</h3>
            {live.length ? runTable(live, "Live runs") : <p className="text-sm text-muted">None yet. {nextText(p)}</p>}
            {practice.length > 0 && <details className="mt-6 text-sm"><summary className="w-fit py-1 font-medium hover:underline">Show {practice.length} practice runs (no orders placed)</summary><div className="mt-2">{runTable(practice, "Practice runs")}</div></details>}
          </> },
        ]} />
      </div>
    </>
  );
}
