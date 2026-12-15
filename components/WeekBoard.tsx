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
            <div key={d.date} className={`border-l border-white/20 pb-3 pl-2 text-sm sm:pl-3 ${d.state === "today" ? "font-semibold text-white" : "text-white/75"}`}>
              {dayName(d.date)}<span className="block min-h-4 text-xs font-normal">{STATE[d.state]}</span>
            </div>
          ))}
        </div>
        <div className="relative min-h-44 pb-4">
          <div aria-hidden className="absolute inset-0">
            {week.days.map((d, i) => <div key={d.date} className={`absolute inset-y-0 border-l border-white/20 ${d.state === "missed" ? "bg-[repeating-linear-gradient(135deg,rgb(255_255_255/0.1)_0_1px,transparent_1px_7px)]" : d.state === "today" ? "bg-white/5" : ""}`} style={{ left: x(i), width: x(1) }} />)}
            {week.now > 0 && week.now < n && <div className="absolute inset-y-0 w-px bg-white" style={{ left: x(week.now) }} />}
          </div>
          {week.lines.length === 0 ? (
            <p className="absolute top-7 max-w-64 bg-hull py-1 pr-3 text-sm leading-relaxed text-white/90" style={{ left: `calc(${x(Math.min(Math.ceil(week.now), n - 2))} + 0.75rem)` }}>
              No trades yet.{p.next ? ` The next run is around ${ist(p.next.at)}.` : ""} Each one will be drawn here, up to the day it must be sold.
            </p>
          ) : (
            <ol className="relative space-y-1 pt-3">
              {week.lines.map((l) => {
                const t = p.trades.find((k) => k.id === l.id)!;
                const now = price.get(t.ticker);
                const result = t.status === "closed" ? t.returnPct : t.entryPrice && now ? (now / t.entryPrice - 1) * 100 : null;
                const colour = t.status !== "closed" ? "bg-sea-light" : (result ?? 0) >= 0 ? "bg-gain-light" : "bg-loss-light";
                const right = l.from / n > 0.7;
                return (
                  <li key={l.id}>
                    <Link href={`/karthik#trade-${l.id}`} className="group relative block h-11">
                      <span className="absolute top-1 whitespace-nowrap text-sm" style={right ? { right: `calc(100% - ${x(l.sellBy)})` } : { left: x(l.from) }}>
                        <strong className="font-semibold text-white group-hover:underline">{t.ticker}</strong>{" "}
                        <span className={result === null ? "text-white/75" : result >= 0 ? "text-gain-light" : "text-loss-light"}>{result === null ? "waiting to fill" : pct(result, 1)}</span>
                        <span className="sr-only">, bought {t.entryAt ? ist(t.entryAt) : longDate(t.entryDate)}, {t.exitAt ? `sold ${ist(t.exitAt)}${t.exitReason ? `, ${EXIT_LABEL[t.exitReason]!.toLowerCase()}` : ""}` : `sell by ${longDate(t.holdUntil)}`}</span>
                      </span>
                      <span aria-hidden className="absolute top-8 h-px bg-white/35" style={{ left: x(l.from), width: x(l.sellBy - l.from) }} />
                      <span aria-hidden className={`week-line absolute top-[1.8rem] h-1.5 min-w-1.5 rounded-full ${colour}`} style={{ left: x(l.from), width: x(l.to - l.from) }} />
                      <span aria-hidden className="absolute top-[1.4rem] h-5 w-0.5 -translate-x-full bg-white" style={{ left: x(l.sellBy) }} />
                    </Link>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
      <p className="mt-3 text-sm text-white/75">Each column is one US trading day. A line starts when a stock is bought and must end by its white tick.</p>
    </section>
  );
}
