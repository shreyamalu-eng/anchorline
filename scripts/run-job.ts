import { config } from "dotenv";
import { conditionsSchema } from "../lib/conditions";
import { getConfig } from "../lib/config";
import { sql } from "../lib/db";
import { sendAlerts } from "../lib/jobs/notify";
import { handleInbox } from "../lib/jobs/inbox";
import { premarket } from "../lib/jobs/premarket";
import { intraday, postclose, preclose } from "../lib/jobs/session";
import type { Job, RunState } from "../lib/jobs/state";
import { getCalendar, getClock } from "../lib/tools/alpaca";
import { nyDate } from "../lib/time";

/** Usage: pnpm job <job> [--force]. --force ignores the once-a-day lock; order ids still prevent duplicates. */
config({ path: ".env.local", quiet: true });
const c = getConfig();
const JOBS: Record<Job, (s: RunState) => Promise<void>> = { premarket, intraday, preclose, postclose, inbox: handleInbox };
const job = process.argv[2] as Job;
const run = JOBS[job];
if (!run) throw new Error(`unknown job "${job}"; available: ${Object.keys(JOBS).join(", ")}`);

const force = process.argv.includes("--force");
const clock = await getClock();
const today = nyDate(clock.timestamp);
if ((await getCalendar(today, today)).length === 0) {
  console.log(`${today} is not a trading day; nothing to do`);
  process.exit(0);
}
// Outside the session a sale would only queue for the next morning. A practice run may still rehearse it.
if ((job === "intraday" || job === "preclose") && !clock.is_open && !c.DRY_RUN) {
  console.log(`the market is closed, so ${job} cannot trade. The next run will sell anything overdue`);
  process.exit(job === "preclose" ? 1 : 0); // a late preclose is a real miss, so show it as failed
}
const ny = new Date(clock.timestamp).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" });
// Split between the 11:00 and 13:00 New York runs, so a delayed start still counts as the right one.
// The inbox check runs hourly by day, so its slot is the hour.
const slot = job === "inbox" ? new Date(clock.timestamp).getUTCHours() : job === "intraday" && ny >= "12:45" ? 2 : 1;

const [cond] = await sql`select version, params_json from conditions order by version desc limit 1`;
if (!cond) throw new Error("no conditions found; run pnpm migrate");

// A run killed midway would otherwise hold its lock all day.
await sql`update runs set status = 'failed', finished_at = now(), error = 'did not finish' where status = 'running' and started_at < now() - interval '45 minutes'`;
const [row] = await sql`insert into runs (job, slot, trade_date, forced, dry_run, conditions_version)
  values (${job}, ${slot}, ${today}, ${force}, ${c.DRY_RUN}, ${cond.version}) on conflict do nothing returning id, started_at`;
if (!row) {
  console.log(`${job} (slot ${slot}) already ran for ${today}; nothing to do`);
  process.exit(0);
}

const state: RunState = {
  runId: row.id, job, slot, today, dryRun: c.DRY_RUN, startedAt: new Date(row.started_at).toISOString(),
  conditionsVersion: cond.version, conditions: conditionsSchema.parse(cond.params_json), account: null,
  counts: { fetched: 0, filings: 0, eligible: 0, analysed: 0 }, dropped: {}, decisions: [], tradeIds: [], notes: [], errors: [], actions: [], urgent: [],
  learned: 0, llmCalls: 0, costUsd: 0,
};
let error: string | null = null;
try {
  await run(state);
} catch (err) {
  error = (err as Error).message;
  state.errors.push(error);
  process.exitCode = 1;
}
await sql`update runs set status = ${error ? "failed" : "success"}, finished_at = now(), error = ${error}, state_json = ${JSON.stringify(state)} where id = ${state.runId}`;
await sendAlerts(state, error).catch((err: Error) => console.log("alert email failed:", err.message));

console.log(`${job} slot ${slot} ${today} ${error ? `FAILED: ${error}` : "ok"} (dry run: ${c.DRY_RUN})`);
console.log("counts", state.counts, "dropped", state.dropped);
console.log(`model calls ${state.llmCalls}, cost $${state.costUsd.toFixed(4)}, trades learned from ${state.learned}`);
for (const d of state.decisions.slice(0, 25)) console.log(`${d.score.toFixed(2)} ${d.decision.padEnd(9)} ${d.ticker.padEnd(6)} ${d.headline.slice(0, 70)} | ${d.reason.slice(0, 110)}`);
for (const [k, v] of Object.entries({ actions: state.actions, notes: state.notes, urgent: state.urgent, errors: state.errors })) if (v.length) console.log(k, v);
