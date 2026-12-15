import { describe, expect, it } from "vitest";
import type { TradeRow } from "../lib/dashboard/data";
import { pilotWeek, placeOnWeek } from "../lib/dashboard/week";

const DAYS = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"];
const trade = (over: Partial<TradeRow>) => ({ id: 1, status: "open", entryAt: "2026-12-15T14:30:00Z", entryDate: "2026-12-15", exitAt: null, holdUntil: "2026-12-17", ...over }) as TradeRow;
const line = (over: Partial<TradeRow>, now = "2026-12-16T17:45:00Z") => pilotWeek([trade(over)], DAYS, new Date(now), "2026-12-15T16:03:00Z").lines[0]!;

describe("pilot week", () => {
  it("places the open, the middle and the close of a session", () => {
    expect(placeOnWeek("2026-12-15T14:30:00Z", DAYS)).toBe(1);
    expect(placeOnWeek("2026-12-15T17:45:00Z", DAYS)).toBe(1.5);
    expect(placeOnWeek("2026-12-15T21:00:00Z", DAYS)).toBe(2);
  });
  it("keeps evenings at the close, and times outside the week at its edges", () => {
    expect(placeOnWeek("2026-12-16T02:00:00Z", DAYS)).toBe(2);
    expect(placeOnWeek("2026-12-12T12:00:00Z", DAYS)).toBe(0);
    expect(placeOnWeek("2026-12-20T12:00:00Z", DAYS)).toBe(5);
  });
  it("runs an open trade to now and ties it to the end of its last day", () => expect(line({})).toMatchObject({ from: 1, to: 2.5, sellBy: 4 }));
  it("stops a closed trade at its sale", () => expect(line({ status: "closed", exitAt: "2026-12-16T14:30:00Z" })).toMatchObject({ to: 2, sellBy: 4 }));
  it("shows an unfilled order as a point, not as something held", () => expect(line({ status: "pending", entryAt: null })).toMatchObject({ from: 1, to: 1 }));
  it("marks the day before the pilot went live as not running", () =>
    expect(pilotWeek([], DAYS, new Date("2026-12-16T17:45:00Z"), "2026-12-15T16:03:00Z").days.map((d) => d.state)).toEqual(["missed", "past", "today", "ahead", "ahead"]));
});
