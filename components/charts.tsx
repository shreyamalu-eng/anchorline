"use client";
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { pct, usd } from "../lib/dashboard/format";
import { ist } from "../lib/time";

const SEA = "#0078a3", MARKET = "#b7791f", MUTED = "#4d6074", GRID = "#e3e9ef", INK = "#14273a";
const axis = { stroke: GRID, tick: { fill: MUTED, fontSize: 12 }, tickLine: false } as const;
const dayLabel = (t: number) => new Date(t).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

interface Series { key: string; name: string; color: string }
type Row = { at: number } & Record<string, number | null>;

function Tip({ active, label, payload, series, format }: { active?: boolean; label?: number; payload?: { dataKey?: string | number; value?: number | null }[]; series: Series[]; format: (n: number) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2 text-sm shadow-md">
      <p className="text-xs text-muted">{ist(new Date(label!))}</p>
      {series.map((s) => {
        const v = payload.find((x) => x.dataKey === s.key)?.value;
        return typeof v === "number" && <p key={s.key} className="mt-1 flex items-center gap-2"><span className="h-0.5 w-4" style={{ background: s.color }} /><strong>{format(v)}</strong><span className="text-muted">{s.name}</span></p>;
      })}
    </div>
  );
}

/** Round steps that cover the range, so zero is always on the grid when it is in range. */
function cleanTicks(lo: number, hi: number): number[] {
  const rough = (hi - lo) / 4, size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * size).find((s) => s >= rough)!;
  const first = Math.floor(lo / step), last = Math.ceil(hi / step);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toFixed(6)));
}

/** Lines over time on one shared axis, with the same numbers available as a table. */
export function TimeLines({ rows, series, unit, label }: { rows: Row[]; series: Series[]; unit: "%" | "$"; label: string }) {
  const format = (n: number) => (unit === "%" ? pct(n) : usd(n));
  const values = rows.flatMap((r) => series.map((s) => r[s.key])).filter((v): v is number => typeof v === "number");
  // Never zoom so far in that a few cents look like a crash.
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  const least = unit === "%" ? 1 : Math.abs(hi) * 0.02;
  const pad = Math.max((least - (hi - lo)) / 2, 0);
  const ticks = cleanTicks(lo - pad, hi + pad);
  const days = [...new Map(rows.map((r) => [dayLabel(r.at), r.at])).values()];
  return (
    <figure>
      {series.length > 1 && (
        <figcaption className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {series.map((s) => <span key={s.key} className="flex items-center gap-2"><span aria-hidden className="h-0.5 w-5" style={{ background: s.color }} />{s.name}</span>)}
        </figcaption>
      )}
      <div role="img" aria-label={label} className="h-64">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 560, height: 208 }}>
          <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis {...axis} dataKey="at" type="number" scale="time" domain={["dataMin", "dataMax"]} ticks={days} tickFormatter={dayLabel} minTickGap={24} />
            <YAxis {...axis} axisLine={false} width={unit === "%" ? 52 : 64} domain={[ticks[0]!, ticks.at(-1)!]} ticks={ticks} interval={0} tickFormatter={(n: number) => (unit === "%" ? pct(n, 1) : usd(n, 0))} />
            {unit === "%" && <ReferenceLine y={0} stroke={MUTED} strokeWidth={1} />}
            <Tooltip cursor={{ stroke: MUTED, strokeWidth: 1 }} content={<Tip series={series} format={format} />} />
            {series.map((s) => <Line key={s.key} dataKey={s.key} type="linear" stroke={s.color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" connectNulls isAnimationActive={false}
              dot={rows.length < 4 ? { r: 4, fill: s.color, stroke: "#fff", strokeWidth: 2 } : false} activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-3 text-sm">
        <summary className="w-fit py-1 text-sea-deep">Show these numbers as a table</summary>
        <div tabIndex={0} role="region" aria-label={`${label}, table`} className="mt-2 max-h-60 overflow-auto">
          <table className="w-full">
            <thead><tr className="border-b border-line text-left text-muted"><th className="py-1.5 pr-4 font-medium">Time</th>{series.map((s) => <th key={s.key} className="py-1.5 pl-4 text-right font-medium">{s.name}</th>)}</tr></thead>
            <tbody>{rows.toReversed().map((r, i) => <tr key={i} className="border-b border-line/60"><td className="py-1.5 pr-4">{ist(new Date(r.at))}</td>{series.map((s) => <td key={s.key} className="py-1.5 pl-4 text-right">{typeof r[s.key] === "number" ? format(r[s.key]!) : "n/a"}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

export const ReturnChart = ({ points }: { points: { at: number; pilot: number; spy: number | null }[] }) =>
  <TimeLines rows={points.map((p) => ({ at: p.at, pilot: p.pilot, spy: p.spy }))} unit="%" label="Return of the pilot and of the S&P 500 since the pilot began"
    series={[{ key: "pilot", name: "Pilot", color: SEA }, { key: "spy", name: "S&P 500 (SPY)", color: MARKET }]} />;

export const ValueChart = ({ rows, name }: { rows: { at: number; value: number }[]; name: string }) =>
  <TimeLines rows={rows.map((r) => ({ at: r.at, value: r.value }))} unit="$" label={`${name} since the pilot began`} series={[{ key: "value", name, color: SEA }]} />;

export function CostChart({ days }: { days: { day: string; usd: number; calls: number; tokens: number }[] }) {
  const rows = days.map((d) => ({ ...d, label: dayLabel(Date.parse(`${d.day}T06:00:00Z`)) }));
  return (
    <div role="img" aria-label={`AI cost per day: ${rows.map((r) => `${r.label} ${usd(r.usd)}`).join(", ")}`} className="h-52 max-w-xl">
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 560, height: 208 }}>
        <BarChart data={rows} margin={{ top: 20, right: 8, bottom: 0, left: 0 }} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis {...axis} dataKey="label" />
          <YAxis {...axis} axisLine={false} width={48} tickCount={4} tickFormatter={(n: number) => usd(n)} />
          <Tooltip cursor={{ fill: "rgb(0 120 163 / 0.06)" }} content={({ active, payload }) => {
            const d = active ? (payload?.[0]?.payload as (typeof rows)[number] | undefined) : undefined;
            return d ? <div className="rounded-md border border-line bg-surface px-3 py-2 text-sm shadow-md"><strong>{usd(d.usd, 4)}</strong><p className="text-muted">{d.label}: {d.calls} AI calls, {d.tokens.toLocaleString("en-US")} tokens</p></div> : null;
          }} />
          <Bar dataKey="usd" fill={SEA} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
            <LabelList dataKey="usd" position="top" fill={INK} fontSize={12} formatter={(v: unknown) => usd(Number(v))} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
