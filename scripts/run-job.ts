import { config } from "dotenv";
import { conditionsSchema } from "../lib/conditions";
import { getConfig } from "../lib/config";
import { sql } from "../lib/db";
import { premarket } from "../lib/jobs/premarket";
import type { Job, RunState } from "../lib/jobs/state";
import { getCalendar, getClock } from "../lib/tools/alpaca";
import { nyDate } from "../lib/time";

/** Usage: pnpm job premarket [--force]. --force ignores the once-a-day lock; order ids still prevent duplicates. */
config({ path: ".env.local", quiet: true });
const c = getConfig();
const JOBS: Partial<Record<Job, (s: RunState) => Promise<void>>> = { premarket };
const job = process.argv[2] as Job;
const run = JOBS[job];
if (!run) throw new Error(`unknown job "${job}"; available: ${Object.keys(JOBS).join(", ")}`);
// Removed in Phase 4: until the exit job exists, a live position could outstay its 3-day limit.
if (!c.DRY_RUN) throw new Error("live trading is disabled until the exit jobs are built");

const force = process.argv.includes("--force");
const today = nyDate((await getClock()).timestamp);
if ((await getCalendar(today, today)).length === 0) {
  console.log(`${today} is not a trading day; nothing to do`);
  process.exit(0);
}
const [cond] = await sql`select version, params_json from conditions order by version desc limit 1`;
if (!cond) throw new Error("no conditions found; run pnpm migrate");

// A run killed midway would otherwise hold its lock all day.
await sql`update runs set status = 'failed', finished_at = now(), error = 'did not finish' where status = 'running' and started_at < now() - interval '45 minutes'`;
const [row] = await sql`insert into runs (job, slot, trade_date, forced, dry_run, conditions_version)
  values (${job}, 1, ${today}, ${force}, ${c.DRY_RUN}, ${cond.version}) on conflict do nothing returning id, started_at`;
if (!row) {
  console.log(`${job} already ran for ${today}; nothing to do`);
  process.exit(0);
}

const state: RunState = {
  runId: row.id, job, slot: 1, today, dryRun: c.DRY_RUN, startedAt: new Date(row.started_at).toISOString(),
  conditionsVersion: cond.version, conditions: conditionsSchema.parse(cond.params_json), account: null,
  counts: { fetched: 0, filings: 0, eligible: 0, analysed: 0 }, dropped: {}, decisions: [], tradeIds: [], notes: [], errors: [], llmCalls: 0, costUsd: 0,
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

console.log(`${job} ${today} ${error ? `FAILED: ${error}` : "ok"} (dry run: ${c.DRY_RUN})`);
console.log("counts", state.counts, "dropped", state.dropped);
console.log(`model calls ${state.llmCalls}, cost $${state.costUsd.toFixed(4)}`);
for (const d of state.decisions.slice(0, 25)) console.log(`${d.score.toFixed(2)} ${d.decision.padEnd(9)} ${d.ticker.padEnd(6)} ${d.headline.slice(0, 70)} | ${d.reason.slice(0, 110)}`);
if (state.notes.length) console.log("notes", state.notes);
if (state.errors.length) console.log("errors", state.errors);
