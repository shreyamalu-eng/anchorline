"use client";
import { useId, useMemo, useState, type ReactNode } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { pct, usd } from "../lib/dashboard/format";
import { ist } from "../lib/time";

const GAIN = "#0a8a4e", LOSS = "#cf3a2f", FLAT = "#0f1115", MARKET = "#8b919c", MUTED = "#5e6470", GRID = "#eef0f3", INK = "#0f1115";
const axis = { stroke: GRID, tick: { fill: MUTED, fontSize: 11 }, tickLine: false, axisLine: false } as const;
const dayLabel = (t: number) => new Date(t).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", timeZone: "Asia/Kolkata" });
const timeLabel = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });

type Row = { at: number; main: number; spy?: number | null };
export type Range = "1D" | "Pilot";

/** Round steps that cover the range, so zero is always on the grid when it is in range. */
function cleanTicks(lo: number, hi: number): number[] {
  const rough = (hi - lo) / 4 || 1, size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * size).find((s) => s >= rough)!;
  const first = Math.floor(lo / step), last = Math.ceil(hi / step);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toFixed(6)));
}

function Tip({ active, label, payload, unit, mainName, spyName }: { active?: boolean; label?: number; payload?: { dataKey?: string | number; value?: number | null }[]; unit: "%" | "$"; mainName: string; spyName?: string }) {
  if (!active || !payload?.length) return null;
  const f = (n: number) => (unit === "%" ? pct(n) : usd(n));
  const main = payload.find((x) => x.dataKey === "main")?.value, spy = payload.find((x) => x.dataKey === "spy")?.value;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[13px] shadow-[var(--shadow-pop)]">
      <p className="text-[11px] text-muted">{ist(new Date(label!))}</p>
      {typeof main === "number" && <p className="mt-1 flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-ink" /><strong>{f(main)}</strong><span className="text-muted">{mainName}</span></p>}
      {spyName && typeof spy === "number" && <p className="mt-0.5 flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ background: MARKET }} /><strong>{f(spy)}</strong><span className="text-muted">{spyName}</span></p>}
    </div>
  );
}

/** The portfolio chart: one filled line in the colour of its result, the market as a quiet dashed line, a crosshair on hover. */
export function AreaLines({ rows, unit, label, mainName, spyName, height = "h-64" }: { rows: Row[]; unit: "%" | "$"; label: string; mainName: string; spyName?: string; height?: string }) {
  const id = useId().replace(/:/g, "");
  const values = rows.flatMap((r) => [r.main, r.spy]).filter((v): v is number => typeof v === "number");
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  // Never zoom so far in that a few cents look like a crash.
  const least = unit === "%" ? 1 : Math.abs(hi) * 0.02;
  const pad = Math.max((least - (hi - lo)) / 2, 0);
  const ticks = cleanTicks(lo - pad, hi + pad);
  const first = rows[0]?.main ?? 0, last = rows.at(-1)?.main ?? 0;
  const colour = Math.abs(last - first) < (unit === "%" ? 0.005 : 0.005) ? FLAT : last > first ? GAIN : LOSS;
  const oneDay = rows.length > 1 && rows.at(-1)!.at - rows[0]!.at < 36 * 3_600_000;
  // One tick per day (the first reading of each IST day), so a day is never labelled twice.
  const days = oneDay ? undefined : [...new Map(rows.map((r) => [dayLabel(r.at), r.at])).values()];
  return (
    <figure className="chart-in">
      <div role="img" aria-label={label} className={height}>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 256 }}>
          <AreaChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} accessibilityLayer={false}>
            <defs>
              <linearGradient id={`fill-${id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={colour} stopOpacity={0.18} />
                <stop offset="100%" stopColor={colour} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis {...axis} dataKey="at" type="number" scale="time" domain={["dataMin", "dataMax"]} ticks={days} tickFormatter={oneDay ? timeLabel : dayLabel} minTickGap={32} />
            <YAxis {...axis} orientation="right" width={unit === "%" ? 52 : 72} domain={[ticks[0]!, ticks.at(-1)!]} ticks={ticks} interval={0} tickFormatter={(n: number) => (unit === "%" ? pct(n, 1) : usd(n, 0))} />
            {unit === "%" && <ReferenceLine y={0} stroke="#d3d6dc" strokeDasharray="3 3" />}
            <Tooltip cursor={{ stroke: INK, strokeWidth: 1, strokeDasharray: "3 3" }} content={<Tip unit={unit} mainName={mainName} spyName={spyName} />} />
            {spyName && <Line dataKey="spy" type="monotone" stroke={MARKET} strokeWidth={1.5} strokeDasharray="4 4" dot={false} activeDot={{ r: 3.5, fill: MARKET, stroke: "#fff", strokeWidth: 2 }} connectNulls isAnimationActive={false} />}
            <Area dataKey="main" type="monotone" stroke={colour} strokeWidth={2} fill={`url(#fill-${id})`} connectNulls animationDuration={700}
              dot={rows.length < 4 ? { r: 3.5, fill: colour, stroke: "#fff", strokeWidth: 2 } : false} activeDot={{ r: 5, fill: colour, stroke: "#fff", strokeWidth: 2 }} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {spyName && (
        <figcaption className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
          <span className="flex items-center gap-2"><span aria-hidden className="h-0.5 w-4 rounded" style={{ background: colour }} />{mainName}</span>
          <span className="flex items-center gap-2"><span aria-hidden className="h-0 w-4 border-t-[1.5px] border-dashed" style={{ borderColor: MARKET }} />{spyName}</span>
        </figcaption>
      )}
      <details className="mt-3 text-[13px]">
        <summary className="w-fit py-1 text-muted hover:text-ink">Show these numbers as a table</summary>
        <div tabIndex={0} role="region" aria-label={`${label}, table`} className="mt-2 max-h-60 overflow-auto rounded-lg border border-line">
          <table className="w-full">
            <thead className="sticky top-0 bg-raised"><tr className="text-left text-muted"><th className="px-3 py-2 font-medium">Time</th><th className="px-3 py-2 text-right font-medium">{mainName}</th>{spyName && <th className="px-3 py-2 text-right font-medium">{spyName}</th>}</tr></thead>
            <tbody>{rows.toReversed().map((r, i) => (
              <tr key={i} className="border-t border-line"><td className="px-3 py-1.5">{ist(new Date(r.at))}</td><td className="px-3 py-1.5 text-right">{unit === "%" ? pct(r.main) : usd(r.main)}</td>
                {spyName && <td className="px-3 py-1.5 text-right">{typeof r.spy === "number" ? pct(r.spy) : "n/a"}</td>}</tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/**
 * The portfolio panel: label, big figure, change pills and a range switch above a full-width chart.
 * "1D" keeps the last 24 hours; "Pilot" is the whole test window.
 */
export function Performance({ eyebrow, value, pills, rows, unit, label, mainName, spyName }:
  { eyebrow: string; value: string; pills: ReactNode; rows: Row[]; unit: "%" | "$"; label: string; mainName: string; spyName?: string }) {
  const [range, setRange] = useState<Range>("Pilot");
  const shown = useMemo(() => {
    if (range === "Pilot") return rows;
    const end = rows.at(-1)?.at ?? Date.now();
    const day = rows.filter((r) => r.at >= end - 24 * 3_600_000);
    return day.length >= 2 ? day : null;
  }, [range, rows]);
  return (
    <section className="card rise min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5 sm:px-6 sm:pt-6">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <p className="display mt-1.5 text-4xl font-semibold sm:text-5xl">{value}</p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">{pills}</div>
        </div>
        <div role="group" aria-label="Chart range" className="segment">
          {(["1D", "Pilot"] as const).map((r) => <button key={r} aria-pressed={range === r} onClick={() => setRange(r)}>{r === "Pilot" ? "Pilot week" : r}</button>)}
        </div>
      </div>
      <div className="px-2 pb-4 pt-4 sm:px-4">
        {shown ? <AreaLines key={range} rows={shown} unit={unit} label={label} mainName={mainName} spyName={spyName} /> :
          <p className="flex h-64 items-center justify-center text-sm text-muted">Fewer than two readings in the last 24 hours. Choose Pilot week.</p>}
      </div>
    </section>
  );
}

export function CostChart({ days }: { days: { day: string; usd: number; calls: number; tokens: number }[] }) {
  const rows = days.map((d) => ({ ...d, label: dayLabel(Date.parse(`${d.day}T06:00:00Z`)) }));
  return (
    <div role="img" aria-label={`AI cost per day: ${rows.map((r) => `${r.label} ${usd(r.usd)}`).join(", ")}`} className="h-52 max-w-xl">
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 560, height: 208 }}>
        <BarChart data={rows} margin={{ top: 20, right: 8, bottom: 0, left: 0 }} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis {...axis} dataKey="label" />
          <YAxis {...axis} width={48} tickCount={4} tickFormatter={(n: number) => usd(n)} />
          <Tooltip cursor={{ fill: "rgb(255 210 63 / 0.18)" }} content={({ active, payload }) => {
            const d = active ? (payload?.[0]?.payload as (typeof rows)[number] | undefined) : undefined;
            return d ? <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[13px] shadow-[var(--shadow-pop)]"><strong>{usd(d.usd, 4)}</strong><p className="text-muted">{d.label}: {d.calls} AI calls, {d.tokens.toLocaleString("en-US")} tokens</p></div> : null;
          }} />
          <Bar dataKey="usd" fill={INK} radius={[4, 4, 0, 0]} maxBarSize={22} animationDuration={600}>
            <LabelList dataKey="usd" position="top" fill={INK} fontSize={11} formatter={(v: unknown) => usd(Number(v))} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
