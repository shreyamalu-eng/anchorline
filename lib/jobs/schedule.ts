import { sql } from "../db";
import type { Job, RunState } from "./state";

const DAY: { job: Job; slot: number; label: string }[] = [
  { job: "premarket", slot: 1, label: "pre-market" }, { job: "intraday", slot: 1, label: "first intraday" }, { job: "intraday", slot: 2, label: "second intraday" },
  { job: "preclose", slot: 1, label: "pre-close" }, { job: "postclose", slot: 1, label: "post-close" },
];

/** The run that should have finished just before this one. */
export function previousRun(job: Job, slot: number, today: string, calendar: readonly string[]) {
  const i = DAY.findIndex((d) => d.job === job && d.slot === slot);
  if (i > 0) return { ...DAY[i - 1]!, date: today };
  const date = calendar[calendar.indexOf(today) - 1];
  return date ? { ...DAY.at(-1)!, date } : null;
}

/** Records honestly that a scheduled run was missed. Its work is recovered by syncing and overdue exits. */
export async function noteMissedRun(s: RunState, calendar: readonly string[]): Promise<void> {
  const prev = previousRun(s.job, s.slot, s.today, calendar);
  if (!prev) return;
  const [r] = await sql`select exists (select 1 from runs where not dry_run and status = 'success' and id <> ${s.runId} and trade_date <= ${prev.date}) as live_before,
    exists (select 1 from runs where not dry_run and status = 'success' and job = ${prev.job} and slot = ${prev.slot} and trade_date = ${prev.date}) as done`;
  if (r!.live_before && !r!.done) s.notes.push(`The ${prev.label} run on ${prev.date} did not complete. This run checked for anything it left undone.`);
}
