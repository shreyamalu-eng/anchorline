import Link from "next/link";
import type { Pilot } from "../lib/dashboard/data";
import { EXIT_LABEL, pct } from "../lib/dashboard/format";
import { pilotWeek } from "../lib/dashboard/week";
import { ist, longDate } from "../lib/time";

const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" });
const STATE = { missed: "Not running", past: "", today: "Today", ahead: "" };

/**
 * The pilot's signature: every trade as a line across the trading week, tied to the day it must be sold by. It is the
 * same bar-and-tick used for the limits, so one visual idea explains both.
 */
export function WeekBoard({ p }: { p: Pick<Pilot, "trades" | "positions" | "tradingDays" | "loadedAt" | "liveSince" | "next"> }) {
  const week = pilotWeek(p.trades, p.tradingDays, new Date(p.loadedAt), p.liveSince);
  const n = week.days.length;
  const x = (v: number) => `${(v / n) * 100}%`;
  const price = new Map(p.positions.map((q) => [q.symbol, q.current_price]));
  return (
    <section aria-label="The pilot week">
      <div className="relative">
        <div className="grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {week.days.map((d) => (
            <div key={d.date} className={`border-l border-line pb-3 pl-2 text-[13px] sm:pl-3 ${d.state === "today" ? "font-semibold text-ink" : "text-muted"}`}>
              {dayName(d.date)}<span className={`mt-0.5 block min-h-4 text-[11px] ${d.state === "today" ? "w-fit rounded-full bg-signal px-1.5 font-semibold text-ink" : "font-normal"}`}>{STATE[d.state]}</span>
            </div>
          ))}
        </div>
        <div className="relative min-h-44 pb-4">
          <div aria-hidden className="absolute inset-0">
            {week.days.map((d, i) => <div key={d.date} className={`absolute inset-y-0 border-l border-line ${d.state === "missed" ? "bg-[repeating-linear-gradient(135deg,#eef0f3_0_1px,transparent_1px_7px)]" : d.state === "today" ? "bg-signal-wash/60" : ""}`} style={{ left: x(i), width: x(1) }} />)}
            {week.now > 0 && week.now < n && <div className="absolute inset-y-0 w-px bg-ink" style={{ left: x(week.now) }}><span className="absolute -left-[3px] -top-1 h-[7px] w-[7px] rounded-full bg-ink" /></div>}
          </div>
          {week.lines.length === 0 ? (
            <p className="absolute top-7 max-w-64 rounded-lg border border-line bg-surface px-3 py-2 text-[13px] leading-relaxed text-muted shadow-sm" style={{ left: `calc(${x(Math.min(Math.ceil(week.now), n - 2))} + 0.75rem)` }}>
              No trades yet.{p.next ? ` The next run is around ${ist(p.next.at)}.` : ""} Each one will be drawn here, up to the day it must be sold.
            </p>
          ) : (
            <ol className="relative space-y-1 pt-3">
              {week.lines.map((l) => {
                const t = p.trades.find((k) => k.id === l.id)!;
                const now = price.get(t.ticker);
                const result = t.status === "closed" ? t.returnPct : t.entryPrice && now ? (now / t.entryPrice - 1) * 100 : null;
                const colour = t.status !== "closed" ? "bg-signal" : (result ?? 0) >= 0 ? "bg-gain" : "bg-loss";
                const right = l.from / n > 0.7;
                return (
                  <li key={l.id}>
                    <Link href={`/karthik#trade-${l.id}`} className="group relative block h-11">
                      <span className="absolute top-1 whitespace-nowrap text-sm" style={right ? { right: `calc(100% - ${x(l.sellBy)})` } : { left: x(l.from) }}>
                        <strong className="ticker text-ink group-hover:underline">{t.ticker}</strong>{" "}
                        <span className={result === null ? "text-muted" : result >= 0 ? "text-gain" : "text-loss"}>{result === null ? "waiting to fill" : pct(result, 1)}</span>
                        <span className="sr-only">, bought {t.entryAt ? ist(t.entryAt) : longDate(t.entryDate)}, {t.exitAt ? `sold ${ist(t.exitAt)}${t.exitReason ? `, ${EXIT_LABEL[t.exitReason]!.toLowerCase()}` : ""}` : `sell by ${longDate(t.holdUntil)}`}</span>
                      </span>
                      <span aria-hidden className="absolute top-8 h-px bg-line-strong" style={{ left: x(l.from), width: x(l.sellBy - l.from) }} />
                      <span aria-hidden className={`week-line absolute top-[1.8rem] h-1.5 min-w-1.5 rounded-full ${colour}`} style={{ left: x(l.from), width: x(l.to - l.from) }} />
                      <span aria-hidden className="absolute top-[1.4rem] h-5 w-0.5 -translate-x-full bg-ink" style={{ left: x(l.sellBy) }} />
                    </Link>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
      <p className="mt-3 text-xs text-muted">Each column is one US trading day. A line starts when a stock is bought and must end by its black tick. Yellow is still held, green and red are sold.</p>
    </section>
  );
}
