import type { RunRow } from "./data";

/** Must match .github/workflows/pilot.yml. Times are UTC. */
export const SCHEDULE = [
  { job: "premarket", label: "Evening report and trades", utc: "13:33" },
  { job: "intraday 1", label: "First market check", utc: "16:03" },
  { job: "intraday 2", label: "Second market check", utc: "18:03" },
  { job: "preclose", label: "Sales before the close", utc: "20:15" },
  { job: "postclose", label: "Results and learning", utc: "21:30" },
] as const;
/** GitHub may start a job late; only after this long is it called overdue. */
const GRACE_MIN = 60;

export interface JobHealth { job: string; label: string; lastOk: string | null; state: "ok" | "late" | "waiting" }

const slots = (calendar: readonly string[], utc: string) => calendar.map((d) => Date.parse(`${d}T${utc}:00Z`));

/** For each job: did it succeed at its most recent due time? Only judged from when the pilot went live. */
export function lastDue(runs: readonly RunRow[], now: Date, liveSince: string | null, calendar: readonly string[]): JobHealth[] {
  return SCHEDULE.map(({ job, label, utc }) => {
    const good = runs.filter((r) => r.job === job && r.status === "success" && !r.practice).map((r) => Date.parse(r.at));
    const last = good.length ? Math.max(...good) : null;
    const due = liveSince ? slots(calendar, utc).filter((t) => t >= Date.parse(liveSince) - GRACE_MIN * 60_000 && t + GRACE_MIN * 60_000 < now.getTime()).at(-1) : undefined;
    // A run a little before its slot counts: the backup trigger or a person may have started it.
    const state = due === undefined ? (last ? "ok" : "waiting") : last !== null && last >= due - 30 * 60_000 ? "ok" : "late";
    return { job, label, lastOk: last ? new Date(last).toISOString() : null, state };
  });
}

export function nextRun(now: Date, calendar: readonly string[], pilotEnd: string): { label: string; at: string } | null {
  const all = SCHEDULE.flatMap(({ label, utc }) => slots(calendar.filter((d) => d <= pilotEnd), utc).map((t) => ({ label, t }))).filter((x) => x.t > now.getTime()).sort((a, b) => a.t - b.t);
  return all[0] ? { label: all[0].label, at: new Date(all[0].t).toISOString() } : null;
}
