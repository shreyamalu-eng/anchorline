"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { TradeRow } from "../lib/dashboard/data";
import { eventName, EXIT_LABEL, minutes, pct, signedUsd, tone, usd } from "../lib/dashboard/format";
import { ist, longDate } from "../lib/time";

export type ShownTrade = TradeRow & { nowPrice: number | null };
type SortKey = "entryAt" | "ticker" | "positionPct" | "result" | "score";
const STATUS = { pending: "Waiting to fill", open: "Open", closed: "Closed" };
/** Closed trades show the booked result, open ones the result so far. */
const result = (t: ShownTrade) => {
  if (t.status === "closed") return { usd: t.pnl, pct: t.returnPct };
  if (!t.entryPrice || !t.nowPrice) return { usd: null, pct: null };
  return { usd: (t.nowPrice - t.entryPrice) * t.qty, pct: (t.nowPrice / t.entryPrice - 1) * 100 };
};

export function Trades({ trades }: { trades: ShownTrade[] }) {
  const [show, setShow] = useState<"all" | "open" | "closed">("all");
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: "entryAt", down: true });
  const [chosen, setChosen] = useState<ShownTrade | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const rows = useMemo(() => {
    const value = (t: ShownTrade) => (sort.key === "result" ? result(t).pct ?? -Infinity : sort.key === "entryAt" ? t.entryAt ?? `${t.entryDate}T23:59` : t[sort.key]);
    return trades.filter((t) => show === "all" || (show === "closed") === (t.status === "closed"))
      .toSorted((a, b) => { const [x, y] = [value(a), value(b)]; return (x < y ? -1 : x > y ? 1 : 0) * (sort.down ? -1 : 1); });
  }, [trades, show, sort]);
  const open = (t: ShownTrade) => { setChosen(t); dialog.current?.showModal(); };
  // A line on the home page links straight to its trade.
  useEffect(() => {
    const t = trades.find((x) => location.hash === `#trade-${x.id}`);
    if (t) open(t);
  // Only on arrival: refreshed figures must not reopen a closed drawer.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const head = (key: SortKey, label: string, right = false) => (
    <th scope="col" aria-sort={sort.key === key ? (sort.down ? "descending" : "ascending") : "none"} className={`bg-raised px-3 py-2 text-xs font-medium first:rounded-l-md last:rounded-r-md ${right ? "text-right" : "text-left"}`}>
      <button onClick={() => setSort((s) => ({ key, down: s.key === key ? !s.down : key !== "ticker" }))} className="inline-flex min-h-6 items-center gap-1 hover:text-ink">{label} <span aria-hidden className={sort.key === key ? "text-ink" : "text-faint"}>{sort.key === key ? (sort.down ? "↓" : "↑") : "↕"}</span></button>
    </th>
  );
  const Result = ({ t }: { t: ShownTrade }) => {
    const r = result(t);
    return r.pct === null ? <span className="text-muted">Not yet</span> : <span className={`font-medium ${tone(r.pct)}`}>{pct(r.pct)} <span className="font-normal">({signedUsd(r.usd ?? 0)})</span></span>;
  };
  return (
    <>
      <div role="group" aria-label="Show trades" className="segment mb-4">
        {(["all", "open", "closed"] as const).map((k) => (
          <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{k === "all" ? "All trades" : k === "open" ? "Open" : "Closed"}</button>
        ))}
      </div>
      {rows.length === 0 && <p className="text-sm text-muted">No {show} trades.</p>}
      {rows.length > 0 && <div className="hidden md:block">
        <table className="w-full text-[13px]">
          <thead className="text-muted"><tr>
            {head("ticker", "Stock")}{head("entryAt", "Bought")}{head("positionPct", "Size", true)}<th scope="col" className="px-3 py-2 text-right font-medium">Price in, out</th>{head("result", "Result", true)}<th scope="col" className="px-3 py-2 text-left font-medium">News</th>{head("score", "Score", true)}
          </tr></thead>
          <tbody>{rows.map((t) => (
            <tr key={t.id} onClick={() => open(t)} className="cursor-pointer border-b border-line align-top transition-colors hover:bg-raised">
              <td className="px-3 py-3"><button onClick={(e) => { e.stopPropagation(); open(t); }} className="ticker rounded text-ink hover:underline">{t.ticker}</button><div className="text-xs text-muted">{STATUS[t.status]}</div></td>
              <td className="px-3 py-3">{t.entryAt ? ist(t.entryAt) : longDate(t.entryDate)}<div className="text-xs text-muted">{t.exitAt ? `Sold ${ist(t.exitAt)}` : `Sell by ${longDate(t.holdUntil)}`}</div></td>
              <td className="px-3 py-3 text-right">{t.positionPct.toFixed(1)}%<div className="text-xs text-muted">{t.qty} shares</div></td>
              <td className="px-3 py-3 text-right">{t.entryPrice ? usd(t.entryPrice) : "n/a"}<div className="text-xs text-muted">{t.exitPrice ? usd(t.exitPrice) : t.nowPrice ? `now ${usd(t.nowPrice)}` : ""}</div></td>
              <td className="px-3 py-3 text-right"><Result t={t} /><div className="text-xs text-muted">{t.exitReason ? EXIT_LABEL[t.exitReason] : ""}</div></td>
              <td className="max-w-56 px-3 py-3">{eventName(t.eventType)}<div className="truncate text-xs"><a href={t.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="link">{t.source}<span className="sr-only"> about {t.ticker}, opens in a new tab</span></a></div></td>
              <td className="px-3 py-3 text-right">{t.score.toFixed(2)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>}
      <ul className="divide-y divide-line md:hidden">
        {rows.map((t) => (
          <li key={t.id} className="py-3">
            <button onClick={() => open(t)} className="block w-full text-left">
              <span className="flex justify-between gap-3"><span className="ticker">{t.ticker}</span><span className="text-sm"><Result t={t} /></span></span>
              <span className="mt-1 block text-sm text-muted">{STATUS[t.status]}, {t.positionPct.toFixed(1)}% of portfolio. {eventName(t.eventType)}, {t.source}.</span>
            </button>
          </li>
        ))}
      </ul>
      <dialog ref={dialog} onClick={(e) => { if (e.target === dialog.current) dialog.current.close(); }} aria-labelledby="trade-title" className="ml-auto mr-0 h-dvh max-h-none w-full max-w-xl border-l border-line bg-surface text-ink shadow-[var(--shadow-pop)]">
        {chosen && <Detail t={chosen} onClose={() => dialog.current?.close()} />}
      </dialog>
    </>
  );
}

function Detail({ t, onClose }: { t: ShownTrade; onClose: () => void }) {
  const [why, ...rest] = t.reason.split("\n\n");
  const entry = t.orders.find((o) => o.role === "entry");
  const steps = ([["News published", t.publishedAt], ["Found by the system", t.detectedAt], ["Checked and decided", t.decidedAt], ["Order sent", entry?.submittedAt], ["Bought", t.entryAt ?? entry?.filledAt], ["Sold", t.exitAt]] as const)
    .flatMap(([label, at]) => (at ? [{ label, at }] : []));
  const parts: [string, string][] = [["Importance", `${t.materiality} of 5`], ["Surprise", `${t.surprise} of 5`], ["AI confidence", t.confidence.toFixed(2)], [`Trust in ${t.source}`, t.sourceTrust.toFixed(2)], ["Trust in this kind of news", t.eventTrust.toFixed(2)], ["Final score", t.score.toFixed(2)]];
  return (
    <div className="p-5 sm:p-7">
      <div className="flex items-start justify-between gap-4">
        <div><p className="eyebrow">Trade</p><h2 id="trade-title" className="ticker mt-0.5 text-3xl">{t.ticker}</h2><p className="text-sm text-muted">{STATUS[t.status]}. Decided under rules version {t.version}.</p></div>
        <button onClick={onClose} className="btn btn-ghost">Close</button>
      </div>
      <p className="mt-5 leading-relaxed">{why}</p>
      <div className="mt-5 rounded-xl border border-line bg-raised p-4">
        <p className="font-medium">{t.headline}</p>
        <p className="mt-2"><a href={t.url} target="_blank" rel="noopener noreferrer" className="link break-words">Read it on {t.source}<span className="sr-only"> (opens in a new tab)</span></a></p>
        <p className="mt-1 text-xs text-muted">{t.linkVerifiedAt ? `Link checked ${ist(t.linkVerifiedAt)}` : "Link not checked"}</p>
      </div>
      <h3 className="mt-7 font-semibold">From news to trade</h3>
      <ol className="mt-3">
        {steps.map((s, i) => (
          <li key={s.label} className="relative flex justify-between gap-4 border-l-2 border-line pb-4 pl-5 text-sm last:border-transparent last:pb-0">
            <span aria-hidden className="absolute -left-[7px] top-1 h-3 w-3 rounded-full border-2 border-surface bg-ink ring-2 ring-signal" />
            <span>{s.label}{i > 0 && Date.parse(s.at) >= Date.parse(steps[i - 1]!.at) && <span className="block text-xs text-muted">{minutes(steps[i - 1]!.at, s.at)} later</span>}</span><span className="text-right text-muted">{ist(s.at)}</span>
          </li>
        ))}
      </ol>
      <h3 className="mt-7 font-semibold">How it scored</h3>
      <dl className="mt-2 text-sm">{parts.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b border-line/70 py-1.5"><dt className="text-muted">{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl>
      <h3 className="mt-7 font-semibold">Orders at the broker</h3>
      <ul className="mt-2 space-y-2 text-sm">
        {t.orders.length === 0 && <li className="text-muted">No order recorded yet.</li>}
        {t.orders.map((o) => <li key={o.id}><span className="font-medium">{{ entry: "Buy", take_profit: "Profit target", stop_loss: "Stop-loss", exit: "Sell", trim: "Trim" }[o.role] ?? o.role}</span>: {o.qty} shares, {o.status.replace(/_/g, " ")}{o.price ? ` at ${usd(o.price)}` : ""}<span className="block break-all font-mono text-[11px] text-muted">{o.id}</span></li>)}
      </ul>
      <details className="mt-7 text-sm"><summary className="w-fit py-1 font-medium hover:underline">Full written reason</summary><div className="mt-2 space-y-3 whitespace-pre-line break-words text-muted">{rest.map((p, i) => <p key={i}>{p}</p>)}</div></details>
    </div>
  );
}
