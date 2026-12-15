import { describe, expect, it } from "vitest";
import { intradayConfirmation } from "../lib/jobs/entries";
import { previousRun } from "../lib/jobs/schedule";
import { lessons, type Finished } from "../lib/jobs/wrapup";
import { explainTrust } from "../lib/learning/learn";
import { settle, type OrderRow } from "../lib/pipeline/settle";

const o = (role: OrderRow["role"], filledQty: number, price: number | null, status = "filled", filledAt = "2026-12-15T15:00:00Z"): OrderRow =>
  ({ role, side: role === "entry" ? "buy" : "sell", status, filledQty, price, filledAt });

describe("settling a trade from its orders", () => {
  it("waits for the entry, and drops it if it died unfilled", () => {
    expect(settle([o("entry", 0, null, "accepted")]).status).toBe("pending");
    expect(settle([o("entry", 0, null, "canceled")]).status).toBe("cancelled");
  });
  it("stays open while exits are only waiting or partly filled", () => {
    expect(settle([o("entry", 50, 100), o("take_profit", 0, null, "new"), o("stop_loss", 0, null, "held")])).toMatchObject({ status: "open", entryPrice: 100, qty: 50 });
    expect(settle([o("entry", 50, 100), o("take_profit", 20, 106, "partially_filled")]).status).toBe("open");
  });
  it("closes on a stop-loss with the right loss", () => {
    const r = settle([o("entry", 50, 100), o("stop_loss", 50, 95.5), o("take_profit", 0, null, "canceled")]);
    expect(r).toMatchObject({ status: "closed", exitRole: "stop_loss", pnl: -225 });
    expect(r.status === "closed" && r.returnPct).toBeCloseTo(-4.5);
  });
  it("averages a trim and a later exit, and credits the last sale", () => {
    const r = settle([o("entry", 50, 100), o("trim", 20, 101, "filled", "2026-12-16T15:00:00Z"), o("exit", 30, 103, "filled", "2026-12-17T20:00:00Z")]);
    expect(r).toMatchObject({ status: "closed", exitRole: "exit", exitAt: "2026-12-17T20:00:00Z" });
    expect(r.status === "closed" && r.pnl).toBeCloseTo(110);
  });
});

describe("intraday confirmation", () => {
  const q = (price: number, open: number, volume: number) => ({ price, today: { open, volume } });
  it("needs a price above the open and 1.5x volume", () => {
    expect(intradayConfirmation(q(101, 100, 600_000), 1_000_000, 105)).toBeNull(); // 23% of the day, 60% of the volume
    expect(intradayConfirmation(q(99, 100, 600_000), 1_000_000, 105)).toMatch(/below today's open/);
    expect(intradayConfirmation(q(101, 100, 200_000), 1_000_000, 105)).toMatch(/volume only/);
    expect(intradayConfirmation({ price: 101, today: null }, 1_000_000, 105)).toMatch(/no volume/);
  });
});

it("knows which run came before, across a weekend", () => {
  const cal = ["2026-12-18", "2026-12-21"];
  expect(previousRun("preclose", 1, "2026-12-21", cal)).toMatchObject({ job: "intraday", slot: 2, date: "2026-12-21" });
  expect(previousRun("premarket", 1, "2026-12-21", cal)).toMatchObject({ job: "postclose", date: "2026-12-18" });
  expect(previousRun("premarket", 1, "2026-12-18", cal)).toBeNull();
});

it("explains a trust change in plain words", () =>
  expect(explainTrust("prnewswire.com", 0.5, 0.4, "NVDA", -2.1)).toBe("prnewswire.com trust 0.50 → 0.40 after the NVDA trade lagged SPY by 2.1%."));

describe("wrap-up lessons", () => {
  const t = (excessPct: number | null, exitReason: string, eventType = "major_contract"): Finished =>
    ({ ticker: "A", returnPct: 1, excessPct, pnl: 1, exitReason, eventType, positionPct: 7, hasLink: true });
  it("admits when nothing was completed", () => expect(lessons([])[0]).toMatch(/cannot say/));
  it("reports losses as plainly as wins", () => {
    const l = lessons([t(2, "take_profit"), t(-3, "stop_loss", "buyback"), t(-1, "time", "buyback")]);
    expect(l[0]).toMatch(/1 of 3 trades beat/);
    expect(l[1]).toMatch(/worst was "buyback" \(-2.00%/);
    expect(l).toHaveLength(3);
  });
});
