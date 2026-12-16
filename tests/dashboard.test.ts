import { afterEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../app/api/trigger/[job]/route";
import { DEFAULT_CONDITIONS } from "../lib/conditions";
import { complianceChecks, maskAddress, type RunRow, type TradeRow } from "../lib/dashboard/data";
import { pct, usd } from "../lib/dashboard/format";
import { lastDue, nextRun } from "../lib/dashboard/schedule";
import { bestAndWorst, familyHolding, ownerSummary } from "../lib/dashboard/words";

const WEEK = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"];
const check = (over: Partial<Parameters<typeof complianceChecks>[0]>) => {
  const rows = complianceChecks({ account: { equity: 100_000, cash: 90_000 }, marginOff: true, positions: [{ symbol: "AAA", market_value: 10_000 }],
    trades: [{ ticker: "AAA", status: "open", entryDate: "2026-12-15", linkVerifiedAt: "2026-12-15T16:00:00Z" }], rules: DEFAULT_CONDITIONS, calendar: WEEK, today: "2026-12-17", pilotEnd: "2026-12-18", ...over });
  return Object.fromEntries(rows.map((r) => [r.key, r.ok]));
};

describe("rule checks", () => {
  it("passes at each exact limit", () => expect(check({})).toEqual({ size: true, cash: true, hold: true, links: true, margin: true }));
  it("fails an oversized holding", () => expect(check({ positions: [{ symbol: "AAA", market_value: 10_001 }] }).size).toBe(false));
  it("fails low cash", () => expect(check({ account: { equity: 100_000, cash: 9_999 } }).cash).toBe(false));
  it("fails a fourth day", () => expect(check({ today: "2026-12-18" }).hold).toBe(false));
  it("fails a holding with no record", () => expect(check({ trades: [] }).hold).toBe(false));
  it("counts a weekend as the last trading day", () => expect(check({ today: "2026-12-19", trades: [{ ticker: "AAA", status: "open", entryDate: "2026-12-16", linkVerifiedAt: "x" }] })).toMatchObject({ hold: true, flat: false }));
  it("says unknown, not fine, when the broker is down", () => expect(check({ account: null, positions: null, marginOff: null })).toMatchObject({ size: null, cash: null, hold: null, margin: null }));
});

describe("run health", () => {
  const run = (at: string, over: Partial<RunRow> = {}): RunRow => ({ id: at, at, job: "intraday 1", status: "success", seconds: 90, practice: false, manual: false, costUsd: 0, notes: [], ...over });
  const state = (runs: RunRow[], now: string, live: string | null = "2026-12-15T16:04:00Z") => lastDue(runs, new Date(now), live, WEEK).find((h) => h.job === "intraday 1")!.state;
  it("waits until the pilot is live", () => expect(state([], "2026-12-15T15:00:00Z", null)).toBe("waiting"));
  it("is fine after today's run", () => expect(state([run("2026-12-15T16:05:00Z")], "2026-12-15T20:00:00Z")).toBe("ok"));
  it("is late when the next day's run is missing", () => expect(state([run("2026-12-15T16:05:00Z")], "2026-12-16T17:10:00Z")).toBe("late"));
  it("ignores failed and practice runs", () => expect(state([run("2026-12-15T16:05:00Z", { status: "failed" }), run("2026-12-15T16:06:00Z", { practice: true })], "2026-12-15T20:00:00Z")).toBe("late"));
  it("finds the next run and stops after the pilot", () => {
    expect(nextRun(new Date("2026-12-15T15:00:00Z"), WEEK, "2026-12-18")?.at).toBe("2026-12-15T16:03:00.000Z");
    expect(nextRun(new Date("2026-12-18T22:00:00Z"), [...WEEK, "2026-12-21"], "2026-12-18")).toBeNull();
  });
});

describe("figures and words", () => {
  it("never shows a negative zero", () => { expect(pct(-0.001)).toBe("0.00%"); expect(usd(-1.5)).toBe("−$1.50"); });
  it("hides strangers' addresses", () => expect(maskAddress("someone@example.com")).toBe("s…@example.com"));
  it("values a family by units", () => expect(familyHolding(10, 103_000, 100_000)).toMatchObject({ units: 10_000, nav: 1.03, value: 10_300 }));
  it("families add up to the portfolio", () => expect(Array.from({ length: 14 }, () => familyHolding(100 / 14, 98_765.43, 100_000).value).reduce((a, b) => a + b)).toBeCloseTo(98_765.43, 6));
  it("does not call one trade both best and worst", () => expect(bestAndWorst([{ status: "closed", returnPct: 2 } as TradeRow]).worst).toBeNull());
  it("does not credit trading for a lead made by holding cash", () =>
    expect(ownerSummary({ equity: 100_000, totalReturnPct: 0, spyReturnPct: -1.2, completed: 0, wins: 0, positions: [], trades: [], next: null }, 100_000)).toContain("only from holding cash"));
});

describe("backup trigger", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  const call = (job: string, auth?: string) => POST(new Request("https://x.test", { method: "POST", headers: auth ? { authorization: auth } : {} }), { params: Promise.resolve({ job }) });
  const setUp = () => {
    vi.stubEnv("CRON_SECRET", "test-secret"); vi.stubEnv("GITHUB_TOKEN", "t"); vi.stubEnv("GITHUB_REPO", "a/b");
    const f = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", f);
    return f;
  };
  it("refuses without the secret", async () => { const f = setUp(); expect((await call("intraday")).status).toBe(401); expect((await call("intraday", "Bearer nope")).status).toBe(401); expect(f).not.toHaveBeenCalled(); });
  it("stays shut when no secret is configured", async () => { vi.stubEnv("CRON_SECRET", ""); expect((await call("intraday", "Bearer ")).status).toBe(503); });
  it("refuses unknown jobs", async () => { const f = setUp(); expect((await call("../x", "Bearer test-secret")).status).toBe(404); expect(f).not.toHaveBeenCalled(); });
  it("lets Vercel's timer start the inbox check and nothing else", async () => {
    const f = setUp();
    const get = (job: string, auth?: string) => GET(new Request("https://x.test", { headers: auth ? { authorization: auth } : {} }), { params: Promise.resolve({ job }) });
    expect((await get("premarket", "Bearer test-secret")).status).toBe(405);
    expect((await get("inbox")).status).toBe(401);
    expect(f).not.toHaveBeenCalled();
    expect((await get("inbox", "Bearer test-secret")).status).toBe(202);
  });
  it("starts the job without force", async () => { const f = setUp(); expect((await call("intraday", "Bearer test-secret")).status).toBe(202); expect(JSON.parse(f.mock.calls[0]![1].body as string)).toEqual({ ref: "main", inputs: { job: "intraday" } }); });
});
