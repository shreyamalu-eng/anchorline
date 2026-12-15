import type { ReactNode } from "react";
import type { Check, Pilot } from "../lib/dashboard/data";
import { ist } from "../lib/time";

export function Card({ title, note, children, className = "" }: { title?: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card min-w-0 p-5 sm:p-6 ${className}`}>
      {title && <h2 className="text-lg font-semibold">{title}</h2>}
      {note && <p className="mt-1 text-sm text-muted">{note}</p>}
      <div className={title ? "mt-5" : ""}>{children}</div>
    </section>
  );
}

/** A labelled figure. `help` is always readable, never hidden in a hover. */
export function Stat({ label, value, help, className = "text-ink" }: { label: string; value: string; help: string; className?: string }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={`mt-0.5 text-2xl font-semibold tracking-tight ${className}`}>{value}</dd>
      <dd className="mt-0.5 text-xs text-muted">{help}</dd>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="rounded-md bg-ground px-5 py-8"><p className="font-medium">{title}</p><p className="mt-1 max-w-prose text-sm text-muted">{children}</p></div>;
}

const TONES = { plain: "bg-ground text-ink", sea: "bg-sea-wash text-sea-deep", caution: "bg-caution-wash text-caution", bad: "bg-loss-wash text-loss" };
export const Tag = ({ children, tone = "plain" }: { children: ReactNode; tone?: keyof typeof TONES }) =>
  <span className={`inline-block whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>;

export function Outcome({ ok }: { ok: boolean | null }) {
  return ok === null ? <Tag tone="caution">? Not checked</Tag> : ok ? <Tag tone="sea">✓ Within</Tag> : <Tag tone="caution">✕ Broken</Tag>;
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
    <div aria-hidden className="relative mt-2 h-5">
      <div className="absolute inset-x-0 top-1.5 h-2 rounded-full bg-line/60" />
      <div className="absolute top-1.5 h-2 bg-[repeating-linear-gradient(135deg,#b9c6d1_0_2px,transparent_2px_6px)]" style={outside} />
      <div className={`absolute left-0 top-1.5 h-2 rounded-full ${broken ? "bg-caution" : "bg-sea"}`} style={{ width: at(value) }} />
      <div className="absolute top-0 h-5 w-0.5 bg-ink" style={{ left: at(limit) }} />
    </div>
  );
}

export function Checks({ checks }: { checks: Check[] }) {
  return (
    <ul className="space-y-5">
      {checks.map((c) => (
        <li key={c.key}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium">{c.label}{c.gauge && <span className="font-semibold">: {c.gauge.unit === "%" ? c.gauge.value.toFixed(1) : c.gauge.value}{c.gauge.unit}</span>}</p>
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

export const AsOf = ({ p }: { p: Pilot }) => (
  <p className="mt-2 text-sm text-muted">
    Figures from {ist(p.loadedAt)}.{p.next ? ` Next: ${p.next.label.toLowerCase()}, around ${ist(p.next.at)}.` : " The pilot has finished."}
  </p>
);

export const BrokerNotice = ({ p }: { p: Pilot }) => p.brokerOk ? null : (
  <p role="status" className="mb-6 rounded-md bg-caution-wash px-4 py-3 text-sm text-caution">The broker is not answering right now. Money figures below are from the last saved record and may be out of date.</p>
);

/** Stays up for the rest of the pilot once the investment head changes a rule, so nobody reads old limits into new trades. */
export const RulesNotice = ({ change }: { change: Pilot["latestChange"] }) => change && (
  <p role="status" className="mb-6 rounded-md bg-sea-wash px-4 py-3 text-sm text-sea-deep"><strong className="font-semibold">Rules updated {ist(change.at)} by the investment head (version {change.version}).</strong> {change.summary}</p>
);
