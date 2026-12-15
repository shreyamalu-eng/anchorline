import { describe, expect, it } from "vitest";
import { holdUntil, mustExitToday, tradingDaysHeld } from "../lib/risk/hold";

// Real NYSE sessions: weekends and Christmas Day are missing.
const CAL = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28", "2026-12-29"];
const FAR = "2026-12-29";

describe("hold limit", () => {
  it("counts the entry day as day 1", () => expect(tradingDaysHeld("2026-12-14", "2026-12-14", CAL)).toBe(1));
  it("skips the weekend", () => {
    expect(tradingDaysHeld("2026-12-17", "2026-12-21", CAL)).toBe(3);
    expect(holdUntil("2026-12-17", 3, CAL, FAR)).toBe("2026-12-21");
  });
  it("skips a holiday", () => expect(holdUntil("2026-12-24", 2, CAL, FAR)).toBe("2026-12-28"));
  it("exits on day 3, not before", () => {
    expect(mustExitToday("2026-12-14", "2026-12-15", 3, CAL, FAR)).toBe(false);
    expect(mustExitToday("2026-12-14", "2026-12-16", 3, CAL, FAR)).toBe(true);
  });
  it("still exits if day 3 was missed", () => expect(mustExitToday("2026-12-14", "2026-12-17", 3, CAL, FAR)).toBe(true));
  it("applies a shortened limit to positions already open", () =>
    expect(mustExitToday("2026-12-15", "2026-12-16", 2, CAL, FAR)).toBe(true));
  it("goes flat on the last pilot day whatever the age", () => {
    expect(mustExitToday("2026-12-18", "2026-12-18", 3, CAL, "2026-12-18")).toBe(true);
    expect(holdUntil("2026-12-17", 3, CAL, "2026-12-18")).toBe("2026-12-18");
  });
  it("fails loudly on a date outside the calendar", () => expect(() => tradingDaysHeld("2026-12-19", "2026-12-21", CAL)).toThrow());
});
