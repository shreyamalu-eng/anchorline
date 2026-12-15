import { describe, expect, it } from "vitest";
import { DEFAULT_CONDITIONS as D, type Conditions } from "../lib/conditions";
import { riskCheck, sizePct, trimQty, type Candidate, type RiskState } from "../lib/risk/engine";

const state = (o: Partial<RiskState> = {}): RiskState => ({
  killSwitch: false, equity: 100_000, lastEquity: 100_000, startEquity: 100_000, cash: 100_000, pendingBuyNotional: 0,
  held: [], newThisRun: 0, newToday: 0, slot: "premarket", minutesToClose: 420,
  today: "2026-12-15", pilotStart: "2026-12-14", pilotEnd: "2026-12-18", ...o,
});
const cand = (o: Partial<Candidate> = {}): Candidate => ({ ticker: "ACME", sector: "technology", price: 50, score: 0.6, ...o });
const cond = (o: Partial<Conditions> = {}): Conditions => ({ ...D, ...o });
const pos = (ticker: string, sector: string | null = null) => ({ ticker, sector });

const reason = (c: Candidate, s: RiskState, k = D) => {
  const r = riskCheck(c, s, k);
  return r.ok ? "OK" : r.reason;
};

describe("position cap", () => {
  it("never exceeds the cap, even after adverse slippage, across prices and scores", () => {
    for (const price of [5, 49.99, 333.33, 1234.5, 4999])
      for (const score of [0.45, 0.7, 2.25])
        for (const max_position_pct of [2, 5, 10]) {
          const r = riskCheck(cand({ price, score }), state(), cond({ max_position_pct }));
          if (r.ok) expect((r.qty * price * 1.02) / 1000).toBeLessThanOrEqual(max_position_pct * 0.95 + 1e-9);
        }
  });
  it("shrinks trades when Karthik sets a 5% maximum", () => {
    const r = riskCheck(cand(), state(), cond({ max_position_pct: 5 }));
    expect(r.ok && r.positionPct).toBeLessThanOrEqual(4.75);
  });
  it("buys whole shares only and refuses when one share is too big", () => {
    const r = riskCheck(cand({ price: 333.33 }), state(), D);
    expect(r.ok && Number.isInteger(r.qty)).toBe(true);
    expect(reason(cand({ price: 9_600 }), state())).toMatch(/one share/);
  });
  it("scales size from 5% to 8% with the score", () => {
    expect(sizePct(D.min_score, D)).toBeCloseTo(5);
    expect(sizePct(0.9, D)).toBeCloseTo(8);
    expect(sizePct(2.25, D)).toBeCloseTo(8);
  });
  it("trims back to 9.5% and leaves compliant positions alone", () => {
    expect(trimQty(90, 100, 100_000, D)).toBe(0);
    expect(trimQty(100, 100, 100_000, D)).toBe(5);
  });
});

describe("cash", () => {
  it("keeps the cash floor", () => {
    expect(reason(cand(), state({ cash: 14_000 }))).toMatch(/below the floor/);
    expect(reason(cand(), state({ cash: 19_000 }))).toBe("OK");
  });
  it("counts queued buys that Alpaca's cash does not show yet", () => {
    expect(reason(cand(), state({ cash: 30_000, pendingBuyNotional: 20_000 }))).toMatch(/below the floor/);
  });
  it("never lets cash go negative even with a zero floor", () => {
    expect(reason(cand(), state({ cash: 3_000 }), cond({ cash_floor_pct: 0 }))).toMatch(/cash after trade/);
  });
  it("stays above the floor when a full run of trades is queued", () => {
    let cash = 100_000;
    const held: { ticker: string; sector: string }[] = [];
    for (let i = 0; i < 30; i++) {
      const r = riskCheck(cand({ ticker: `T${i}`, sector: `s${i}`, score: 2 }), state({ cash, held }), cond({ max_open_positions: 50 }));
      if (!r.ok) break;
      cash -= r.notional * 1.02;
      held.push({ ticker: `T${i}`, sector: `s${i}` });
    }
    expect(held.length).toBeGreaterThan(8);
    expect(cash).toBeGreaterThanOrEqual(10_000);
  });
});

describe("brakes", () => {
  it.each([
    ["kill switch", { killSwitch: true }, /kill switch/],
    ["daily loss at exactly 3%", { equity: 97_000 }, /daily loss/],
    ["drawdown at exactly 6%", { equity: 94_000, lastEquity: 94_500 }, /drawdown/],
    ["missing equity", { equity: NaN }, /unavailable/],
    ["final hour", { minutesToClose: 60 }, /final trading hour/],
    ["before the window", { today: "2026-12-11" }, /outside the pilot/],
    ["after the window", { today: "2026-12-21" }, /outside the pilot/],
    ["late on the last day", { today: "2026-12-18", slot: "intraday2" as const }, /final pilot day/],
    ["run cap", { newThisRun: 4 }, /this run/],
    ["day cap", { newToday: 6 }, /today/],
  ])("%s", (_name, s, expected) => expect(reason(cand(), state(s))).toMatch(expected));
  it("stops when paused by email", () => expect(reason(cand(), state(), cond({ trading_paused: true }))).toMatch(/paused/));
  it("still trades just inside the loss limits", () => expect(reason(cand(), state({ equity: 97_100 }))).toBe("OK"));
});

describe("portfolio rules", () => {
  it("rejects duplicate tickers", () => expect(reason(cand(), state({ held: [pos("ACME")] }))).toMatch(/already holding/));
  it("caps open positions", () =>
    expect(reason(cand(), state({ held: Array.from({ length: 10 }, (_, i) => pos(`T${i}`, `s${i}`)) }))).toMatch(/max open/));
  it("caps a sector at two", () =>
    expect(reason(cand(), state({ held: [pos("A", "technology"), pos("B", "technology")] }))).toMatch(/sector/));
  it("honours ticker, sector and universe limits", () => {
    expect(reason(cand(), state(), cond({ excluded_tickers: ["ACME"] }))).toMatch(/excluded/);
    expect(reason(cand({ sector: "Defence" }), state(), cond({ excluded_sectors: ["defence"] }))).toMatch(/excluded/);
    expect(reason(cand(), state(), cond({ allowed_universe: ["NVDA"] }))).toMatch(/universe/);
  });
  it("blocks an unknown sector while a sector ban is active", () =>
    expect(reason(cand({ sector: null }), state(), cond({ excluded_sectors: ["defence"] }))).toMatch(/unknown/));
  it("sets exits at +6% and -4%", () =>
    expect(riskCheck(cand(), state(), D)).toMatchObject({ ok: true, takeProfit: 53, stopLoss: 48 }));
});
