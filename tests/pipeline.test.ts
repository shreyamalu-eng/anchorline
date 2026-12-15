import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CONDITIONS as D, conditionsSchema } from "../lib/conditions";
import { PRIOR, trustValue, trustWeight, updateTrust } from "../lib/learning/trust";
import { clientOrderId } from "../lib/pipeline/ids";
import { pacedMinScore, score, skipReason, type Extraction } from "../lib/pipeline/score";
import { ApiError, withRetry } from "../lib/tools/retry";

const ext = (o: Partial<Extraction> = {}): Extraction => ({
  event_type: "major_contract", direction: "bullish", materiality: 5, surprise: 5, already_priced_in: false, confidence: 1, ...o,
});

describe("scoring", () => {
  it("gives a perfect fresh story 1.0 at neutral trust", () => expect(score(ext(), PRIOR, PRIOR, 0)).toBeCloseTo(1));
  it("halves every 12 hours", () => expect(score(ext(), PRIOR, PRIOR, 12)).toBeCloseTo(0.5));
  it("counts a distrusted source for less", () =>
    expect(score(ext(), updateTrust(PRIOR, -2.1), PRIOR, 0)).toBeLessThan(score(ext(), PRIOR, PRIOR, 0)));
  it.each([
    [ext({ direction: "bearish" }), 1, 2, /long-only/],
    [ext({ event_type: "merger_target_cash_deal" }), 1, 2, /capped/],
    [ext({ event_type: "other" }), 1, 2, /not allowed/],
    [ext({ already_priced_in: true }), 1, 2, /priced in/],
    [ext(), 1, 8.1, /already up/],
    [ext(), 1, null, /has not traded/],
    [ext(), D.min_score - 0.01, 2, /below the minimum/],
  ])("skips with a reason (%#)", (e, value, move, expected) => expect(skipReason(e, value, move, D)).toMatch(expected));
  it("wants a pre-market move as confirmation", () =>
    expect(skipReason(ext(), 1, 0.2, D, { minMovePct: 0.5 })).toMatch(/not confirmed/));
  it("passes a good story", () => expect(skipReason(ext(), D.min_score, 8, D)).toBeNull());
});

describe("pacing", () => {
  it("relaxes one notch only when behind from day 3, never below the floor", () => {
    const c = { ...D, min_score: 0.45, min_score_floor: 0.4 };
    expect(pacedMinScore(c, 0, 2)).toBe(0.45);
    expect(pacedMinScore(c, 7, 3)).toBeCloseTo(0.4);
    expect(pacedMinScore(c, 8, 3)).toBe(0.45);
    expect(pacedMinScore({ ...c, min_score_floor: 0.43 }, 0, 5)).toBe(0.43);
  });
  it("never raises the bar when the floor sits above it", () =>
    expect(pacedMinScore({ ...D, min_score: 0.3, min_score_floor: 0.4 }, 0, 4)).toBe(0.3));
});

describe("trust", () => {
  it("starts neutral and moves to 0.4 after a loss", () => {
    expect(trustWeight(PRIOR)).toBe(1);
    expect(trustValue(updateTrust(PRIOR, -2.1))).toBeCloseTo(0.4);
  });
  it("refuses to learn from a missing result", () => expect(() => updateTrust(PRIOR, NaN)).toThrow());
});

describe("conditions", () => {
  it("accepts the defaults", () => expect(conditionsSchema.parse(D)).toEqual(D));
  it("rejects out-of-bounds and unknown settings", () => {
    expect(conditionsSchema.safeParse({ ...D, max_position_pct: 100 }).success).toBe(false);
    expect(conditionsSchema.safeParse({ ...D, max_hold_trading_days: 6 }).success).toBe(false);
    expect(conditionsSchema.safeParse({ ...D, dry_run: false }).success).toBe(false);
  });
});

describe("retries and idempotency", () => {
  const sleep = () => Promise.resolve();
  const fail = (status: number | null) => new ApiError("test", status, "boom");
  it("retries a 429 then succeeds", async () => {
    const fn = vi.fn().mockRejectedValueOnce(fail(429)).mockResolvedValue("ok");
    await expect(withRetry(fn, { retries: 3, sleep })).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it("does not retry a validation error", async () => {
    const fn = vi.fn().mockRejectedValue(fail(422));
    await expect(withRetry(fn, { retries: 3, sleep })).rejects.toThrow("boom");
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it("gives up after the cap", async () => {
    const fn = vi.fn().mockRejectedValue(fail(null));
    await expect(withRetry(fn, { retries: 3, sleep })).rejects.toThrow();
    expect(fn).toHaveBeenCalledTimes(4);
  });
  it("does not resubmit an order that already exists", async () => {
    const fn = vi.fn().mockRejectedValue(fail(504));
    const beforeRetry = async () => ({ value: "existing" });
    await expect(withRetry(fn, { retries: 2, sleep, beforeRetry })).resolves.toBe("existing");
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it("gives one id per ticker, story and day", () => {
    expect(clientOrderId("A", "c", "d")).toBe(clientOrderId("A", "c", "d"));
    expect(clientOrderId("A", "c", "d")).not.toBe(clientOrderId("A", "c", "e"));
    expect(clientOrderId("A", "c", "d").length).toBeLessThanOrEqual(128);
  });
});
