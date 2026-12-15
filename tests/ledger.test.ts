import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, expect, it, vi } from "vitest";
import type { RunState } from "../lib/jobs/state";

/** Reconcile and learn against a real Postgres built from our own migrations, with scripted broker replies. */
const h = vi.hoisted(() => ({ pg: null as unknown, orders: [] as unknown[], spy: [] as (number | null)[] }));

vi.mock("../lib/db", () => {
  // Lazy like Neon's client: a query runs when awaited, or together with others inside transaction().
  const query = (text: TemplateStringsArray, values: unknown[]) => {
    const run = async () => (await (h.pg as PGlite).query(text.reduce((s, t, i) => s + (i ? `$${i}` : "") + t, ""), values)).rows;
    return { run, then: (ok: (r: unknown) => unknown, no: (e: unknown) => unknown) => run().then(ok, no) };
  };
  const sql = (text: TemplateStringsArray, ...values: unknown[]) => query(text, values);
  sql.transaction = async (qs: ReturnType<typeof query>[]) => {
    await (h.pg as PGlite).query("begin");
    try { for (const q of qs) await q.run(); await (h.pg as PGlite).query("commit"); } catch (e) { await (h.pg as PGlite).query("rollback"); throw e; }
  };
  return { sql };
});
vi.mock("../lib/config", () => ({ getConfig: () => ({ GMAIL_ADDRESS: "pilot@x.test" }) }));
vi.mock("../lib/tools/alpaca", () => ({ getPositions: async () => [], getOrders: async () => h.orders, getPriceAt: async () => h.spy.shift() ?? null }));

const { reconcile } = await import("../lib/jobs/reconcile");
const { learn } = await import("../lib/learning/learn");

const pg = new PGlite();
h.pg = pg;
const state = () => ({ notes: [], errors: [], learned: 0 }) as unknown as RunState;
const rows = async (q: string) => (await pg.query(q)).rows as Record<string, unknown>[];
const leg = (id: string, type: string, status: string, filled: number, price: number | null, at: string | null = null) =>
  ({ id, client_order_id: id, type, status, qty: 50, filled_qty: filled, filled_avg_price: price, filled_at: at });

beforeAll(async () => {
  for (const f of readdirSync("db/migrations").sort()) await pg.exec(readFileSync(`db/migrations/${f}`, "utf8"));
  await pg.exec(`
    insert into conditions (version, params_json, changed_by, summary) values (1, '{}', 't', 't');
    insert into runs (id, job, trade_date, dry_run) values ('00000000-0000-0000-0000-000000000001', 'premarket', '2026-12-15', false);
    insert into news_items (source, external_id, url, headline, published_at) values ('prnewswire.com', '1', 'https://x.test', 'h', now());
    insert into candidates (run_id, news_item_id, ticker, event_type, direction, extraction_json, decision) values ('00000000-0000-0000-0000-000000000001', 1, 'ACME', 'major_contract', 'bullish', '{}', 'traded');
    insert into trades (ticker, status, candidate_id, news_item_id, conditions_version, client_order_id, qty, position_pct, reason, entry_date, hold_until, take_profit, stop_loss)
      values ('ACME', 'cancelled', 1, 1, 1, 'anc-1', 50, 5, 'r', '2026-12-15', '2026-12-17', 106, 96);`);
}, 60_000);

it("follows one trade from a lost reply, to open, to closed, to learned exactly once", async () => {
  // Our request looked like a failure, but the broker had accepted it and filled it.
  const entry = { ...leg("e1", "market", "filled", 50, 100, "2026-12-15T14:30:05Z"), client_order_id: "anc-1" };
  h.orders = [{ ...entry, legs: [leg("tp", "limit", "new", 0, null), leg("sl", "stop", "held", 0, null)] }];
  await reconcile(state());
  expect((await rows("select status, entry_price::float as p from trades"))[0]).toEqual({ status: "open", p: 100 });

  h.orders = [{ ...entry, legs: [leg("tp", "limit", "canceled", 0, null), leg("sl", "stop", "filled", 50, 96, "2026-12-16T16:00:00Z")] }];
  await reconcile(state());
  await reconcile(state());
  expect((await rows("select status, exit_reason, pnl::float as pnl, round(return_pct::numeric, 4)::float as ret from trades"))[0])
    .toEqual({ status: "closed", exit_reason: "stop_loss", pnl: -200, ret: -4 });
  expect(await rows("select role from orders order by role")).toEqual([{ role: "entry" }, { role: "stop_loss" }, { role: "take_profit" }]);

  // SPY prices not available yet: learn later rather than guess.
  const early = state();
  await learn(early);
  expect(early.learned).toBe(0);

  h.spy = [500, 495];
  const s = state();
  await learn(s);
  await learn(s);
  expect(s.learned).toBe(1);
  expect((await rows("select round(excess_return_pct::numeric, 4)::float as x from trades"))[0]).toEqual({ x: -3 });
  expect((await rows("select alpha, beta from source_trust"))[0]).toEqual({ alpha: 2, beta: 3 });
  expect(await rows("select why from trust_history order by id")).toEqual([
    { why: "prnewswire.com trust 0.50 → 0.40 after the ACME trade lagged SPY by 3.0%." },
    { why: "major contract trust 0.50 → 0.40 after the ACME trade lagged SPY by 3.0%." }]);
});

it("saves an emailed rule change, its log entry and its reply together, and only once", async () => {
  const { save } = await import("../lib/jobs/inbox");
  const { DEFAULT_CONDITIONS } = await import("../lib/conditions");
  const s = { runId: "00000000-0000-0000-0000-000000000001", conditionsVersion: 1, conditions: DEFAULT_CONDITIONS, actions: [] } as unknown as RunState;
  const mail = { messageId: "<k1>", from: "head@firm.test", fromName: "", subject: "Change", text: "max 5%", references: [], authResults: [], automatic: false };
  const next = { ...DEFAULT_CONDITIONS, max_position_pct: 5 };
  await save(s, mail, { classification: "condition_change", reply: { blocks: [], summary: "max 5%" }, next });
  expect(s.conditionsVersion).toBe(2);
  expect(s.conditions.max_position_pct).toBe(5);
  await expect(save(s, mail, { classification: "condition_change", reply: { blocks: [], summary: "again" }, next })).rejects.toThrow();
  expect(await rows("select version, (params_json->>'max_position_pct')::int as cap, changed_by from conditions where version > 1")).toEqual([{ version: 2, cap: 5, changed_by: "head@firm.test" }]);
  expect(await rows("select direction, classification, status, in_reply_to from emails order by id")).toEqual([
    { direction: "in", classification: "condition_change", status: "processed", in_reply_to: null }, { direction: "out", classification: "reply", status: "queued", in_reply_to: "<k1>" }]);
});
