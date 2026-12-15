import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONDITIONS as D } from "../lib/conditions";
import type { RunState } from "../lib/jobs/state";
import { ApiError } from "../lib/tools/retry";

/** A small stand-in for the broker: open orders reserve shares, exactly the behaviour that makes exits tricky. */
const broker = vi.hoisted(() => ({
  log: [] as string[],
  positions: [] as { symbol: string; qty: number; current_price: number }[],
  open: [] as { id: string; symbol: string; side: string }[],
  trades: [] as Record<string, unknown>[],
  failSell: null as Error | null,
  failProtect: false,
}));

vi.mock("../lib/db", () => ({
  sql: async (text: TemplateStringsArray) => (text.join("?").startsWith("select id, ticker, entry_at") ? broker.trades : []),
}));
vi.mock("../lib/tools/alpaca", () => {
  const order = (id: string, qty: number) => ({ id, client_order_id: id, status: "filled", qty, filled_qty: qty, filled_avg_price: 100, legs: [] });
  return {
    getAccount: async () => ({ equity: 100_000 }),
    getPositions: async () => broker.positions.map((p) => ({ ...p })),
    getOrders: async () => [...broker.open],
    cancelOrder: async (id: string) => { broker.log.push(`cancel ${id}`); broker.open = broker.open.filter((o) => o.id !== id); },
    closePosition: async (ticker: string, qty?: number) => {
      if (broker.failSell) throw broker.failSell;
      if (broker.open.some((o) => o.symbol === ticker)) throw new ApiError("t", 403, "insufficient qty available");
      const p = broker.positions.find((x) => x.symbol === ticker)!;
      const n = qty ?? p.qty;
      p.qty -= n;
      broker.positions = broker.positions.filter((x) => x.qty > 0);
      broker.log.push(`sell ${n} ${ticker}`);
      return order(`s-${ticker}`, n);
    },
    protectPosition: async (o: { ticker: string; qty: number; stopLoss: number }) => {
      if (broker.failProtect) throw new ApiError("t", 422, "rejected");
      broker.log.push(`protect ${o.qty} ${o.ticker} at ${o.stopLoss}`);
      return order("oco", o.qty);
    },
  };
});

const { cancelStrayBuys, exitDue, trimOversized } = await import("../lib/jobs/exits");

const CAL = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21"];
const x = { calendar: CAL, pilotEnd: "2026-12-18", pollMs: 0 };
const run = (today: string, dryRun = false) => ({ runId: "r", today, dryRun, actions: [], urgent: [], errors: [], notes: [] }) as unknown as RunState;
const hold = (ticker: string, entry: string, qty = 50, price = 100) => {
  broker.positions.push({ symbol: ticker, qty, current_price: price });
  broker.open.push({ id: `tp-${ticker}`, symbol: ticker, side: "sell" }, { id: `sl-${ticker}`, symbol: ticker, side: "sell" });
  broker.trades.push({ id: broker.trades.length + 1, ticker, entry_at: `${entry}T15:00:00Z`, entry_date: entry, take_profit: "106", stop_loss: "96" });
};

beforeEach(() => Object.assign(broker, { log: [], positions: [], open: [], trades: [], failSell: null, failProtect: false }));

describe("timed exits", () => {
  it("cancels the bracket before selling, and only sells what is due", async () => {
    hold("OLD", "2026-12-14");
    hold("NEW", "2026-12-15");
    const s = run("2026-12-16");
    await exitDue(s, D, x);
    expect(broker.log).toEqual(["cancel tp-OLD", "cancel sl-OLD", "sell 50 OLD"]);
    expect(broker.positions.map((p) => p.symbol)).toEqual(["NEW"]);
    expect(s.actions).toEqual(["Sold 50 OLD: it reached the 3-day limit."]);
  });
  it("applies a shorter limit from Karthik to positions already held", async () => {
    hold("NEW", "2026-12-15");
    await exitDue(run("2026-12-16"), { ...D, max_hold_trading_days: 2 }, x);
    expect(broker.positions).toEqual([]);
  });
  it("recovers a missed sale, but leaves today's due sales for the pre-close run", async () => {
    hold("LATE", "2026-12-14");
    hold("TODAY", "2026-12-15");
    await exitDue(run("2026-12-17"), D, x, { overdueOnly: true });
    expect(broker.positions.map((p) => p.symbol)).toEqual(["TODAY"]);
  });
  it("sells everything on the last day, even a holding it has no record of", async () => {
    hold("NEW", "2026-12-18");
    broker.positions.push({ symbol: "MYSTERY", qty: 5, current_price: 10 });
    await exitDue(run("2026-12-18"), D, x);
    expect(broker.positions).toEqual([]);
  });
  it("asks for help when a sale fails, and still tries the others", async () => {
    hold("A", "2026-12-14");
    hold("B", "2026-12-14");
    broker.failSell = new ApiError("alpaca.close_position", 500, "down");
    const s = run("2026-12-16");
    await exitDue(s, D, x);
    expect(s.urgent).toHaveLength(2);
  });
  it("accepts that the stop-loss may have sold it first", async () => {
    hold("A", "2026-12-14");
    broker.failSell = new ApiError("alpaca.close_position", 404, "position does not exist");
    const s = run("2026-12-16");
    await exitDue(s, D, x);
    expect(s.urgent).toEqual([]);
    expect(s.actions).toEqual([]);
  });
  it("touches nothing in a practice run", async () => {
    hold("A", "2026-12-14");
    broker.open.push({ id: "buy", symbol: "Z", side: "buy" });
    const s = run("2026-12-16", true);
    await exitDue(s, D, x);
    await trimOversized(s, { ...D, max_position_pct: 2 }, x);
    await cancelStrayBuys(s);
    expect(broker.log).toEqual([]);
    expect(s.actions).toHaveLength(3);
  });
});

describe("trims", () => {
  it("after a cut to 5%, sells the excess and protects the rest", async () => {
    hold("BIG", "2026-12-15", 70);
    await trimOversized(run("2026-12-16"), { ...D, max_position_pct: 5 }, x);
    expect(broker.log).toEqual(["cancel tp-BIG", "cancel sl-BIG", "sell 23 BIG", "protect 47 BIG at 96"]);
  });
  it("sells the whole position when the rest cannot be protected", async () => {
    hold("BIG", "2026-12-15", 70);
    broker.failProtect = true;
    const s = run("2026-12-16");
    await trimOversized(s, { ...D, max_position_pct: 5 }, x);
    expect(broker.positions).toEqual([]);
    expect(s.notes[0]).toMatch(/whole position was sold/);
  });
  it("leaves positions within the limit alone", async () => {
    hold("OK", "2026-12-15", 80);
    await trimOversized(run("2026-12-16"), D, x);
    expect(broker.log).toEqual([]);
  });
});

it("cancels unfilled buys but never the stop-losses", async () => {
  hold("A", "2026-12-16");
  broker.open.push({ id: "buy", symbol: "Z", side: "buy" });
  await cancelStrayBuys(run("2026-12-16"));
  expect(broker.log).toEqual(["cancel buy"]);
});
