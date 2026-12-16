import type { ReactNode } from "react";
import type { Check, Pilot } from "../lib/dashboard/data";
import { ist } from "../lib/time";

export function Card({ title, note, action, children, className = "", flush = false }: { title?: string; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`card min-w-0 ${className}`}>
      {(title || action) && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-5 sm:px-6">
          <div>
            {title && <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>}
            {note && <p className="mt-0.5 text-[13px] text-muted">{note}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={flush ? "mt-4" : title || action ? "px-5 pb-5 pt-4 sm:px-6 sm:pb-6" : "p-5 sm:p-6"}>{children}</div>
    </section>
  );
}

/** A metric tile: label, value, and a readable note underneath. */
export function Stat({ label, value, help, className = "text-ink" }: { label: string; value: string; help: string; className?: string }) {
  return (
    <div className="card px-4 py-3.5">
      <dt className="eyebrow">{label}</dt>
      <dd className={`mt-1 text-xl font-semibold tracking-tight ${className}`}>{value}</dd>
      <dd className="mt-0.5 text-xs text-muted">{help}</dd>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-lg border border-dashed border-line-strong bg-raised px-6 py-10 text-center">
      <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6 text-faint" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M4 18h16M7 15V9m5 6V6m5 9v-4" strokeLinecap="round" /></svg>
      <p className="mt-3 font-semibold">{title}</p>
      <p className="mt-1 max-w-md text-sm text-muted">{children}</p>
    </div>
  );
}

const TONES = { plain: "bg-ground text-muted", sea: "bg-gain-wash text-gain", gain: "bg-gain-wash text-gain", caution: "bg-caution-wash text-caution", bad: "bg-loss-wash text-loss", signal: "bg-signal-wash text-signal-deep" };
export const Tag = ({ children, tone = "plain" }: { children: ReactNode; tone?: keyof typeof TONES }) => <span className={`chip ${TONES[tone]}`}>{children}</span>;

export function Outcome({ ok }: { ok: boolean | null }) {
  return ok === null ? <Tag tone="caution">? Not checked</Tag> : ok ? <Tag tone="gain">✓ Within</Tag> : <Tag tone="bad">✕ Broken</Tag>;
}

/** A change shown the way brokers show it: a coloured pill with an arrow. */
export function Change({ value, children }: { value: number | null; children: ReactNode }) {
  const flat = value === null || Math.abs(value) < 0.005;
  const cls = flat ? "bg-ground text-muted" : value! > 0 ? "bg-gain-wash text-gain" : "bg-loss-wash text-loss";
  return <span className={`chip ${cls}`}><span aria-hidden>{flat ? "•" : value! > 0 ? "▲" : "▼"}</span>{children}</span>;
}

/**
 * The anchor line: a measured figure drawn against the limit that holds it. The tick is the rule; the bar must stay
 * on the right side of it. Decorative for screen readers, because the same figures are in the text beside it.
 */
function Line({ value, limit, max, kind }: NonNullable<Check["gauge"]>) {
  const at = (n: number) => `${Math.min(Math.max((n / max) * 100, 0), 100)}%`;
  const broken = kind === "max" ? value > limit : value < limit;
  const outside = kind === "max" ? { left: at(limit), right: 0 } : { left: 0, width: at(limit) };
  return (
    <div aria-hidden className="relative mt-2.5 h-4">
      <div className="absolute inset-x-0 top-1 h-1.5 rounded-full bg-ground" />
      <div className="absolute top-1 h-1.5 rounded-full bg-[repeating-linear-gradient(135deg,#d3d6dc_0_2px,transparent_2px_5px)]" style={outside} />
      <div className={`absolute left-0 top-1 h-1.5 rounded-full transition-[width] duration-700 ${broken ? "bg-loss" : "bg-ink"}`} style={{ width: at(value) }} />
      <div className="absolute top-0 h-3.5 w-[3px] -translate-x-1/2 rounded-full bg-signal ring-2 ring-surface" style={{ left: at(limit) }} />
    </div>
  );
}

export function Checks({ checks }: { checks: Check[] }) {
  return (
    <ul className="divide-y divide-line">
      {checks.map((c) => (
        <li key={c.key} className="py-3.5 first:pt-0 last:pb-0">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium">{c.label}{c.gauge && <span className="font-semibold">: {c.gauge.unit === "%" ? c.gauge.value.toFixed(1) : c.gauge.value}{c.gauge.unit === " days" && c.gauge.value === 1 ? " day" : c.gauge.unit}</span>}</p>
              <p className="text-xs text-muted">{c.detail}</p>
            </div>
            <Outcome ok={c.ok} />
          </div>
          {c.gauge && <Line {...c.gauge} />}
        </li>
      ))}
    </ul>
  );
}

/** Page title row: what this page is, how fresh the numbers are, and when they next change. */
export function PageHeader({ p, title, sub, children }: { p: Pilot; title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="rise mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">{title}</h1>
        {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
        <AsOf p={p} />
      </div>
      {children}
    </div>
  );
}

export const AsOf = ({ p }: { p: Pilot }) => (
  <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={`live-dot relative h-2 w-2 rounded-full ${p.brokerOk ? "bg-gain" : "bg-caution"}`} />
      {p.brokerOk ? "Live from the broker" : "Last saved figures"} · {ist(p.loadedAt)}
    </span>
    <span aria-hidden className="hidden text-faint sm:inline">|</span>
    <span>{p.next ? `Next: ${p.next.label.toLowerCase()}, around ${ist(p.next.at)}` : "The pilot has finished"}</span>
  </p>
);

const Banner = ({ tone, children }: { tone: "caution" | "signal"; children: ReactNode }) => (
  <div role="status" className={`mb-5 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${tone === "caution" ? "border-caution/20 bg-caution-wash text-caution" : "border-signal/60 bg-signal-wash text-ink"}`}>
    <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${tone === "caution" ? "bg-caution" : "bg-signal-deep"}`} />
    <div>{children}</div>
  </div>
);

export const BrokerNotice = ({ p }: { p: Pilot }) => p.brokerOk ? null : (
  <Banner tone="caution">The broker is not answering right now. Money figures below are from the last saved record and may be out of date.</Banner>
);

/** Stays up for the rest of the pilot once the investment head changes a rule, so nobody reads old limits into new trades. */
export const RulesNotice = ({ change }: { change: Pilot["latestChange"] }) => change && (
  <Banner tone="signal"><strong className="font-semibold">Rules updated {ist(change.at)} by the investment head (version {change.version}).</strong> {change.summary}</Banner>
);
