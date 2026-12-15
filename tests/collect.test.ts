import { describe, expect, it } from "vitest";
import { quoteFrom } from "../lib/pipeline/collect";
import { groupStories, hasConflict, requireSecondReading, type Scored } from "../lib/pipeline/decide";
import { headlineMatch, htmlToText, isNoise, mentionsCompany, sourceFromUrl } from "../lib/pipeline/sources";
import { sectorFromSic } from "../lib/pipeline/sectors";
import { PRIOR } from "../lib/learning/trust";
import { pickDocument } from "../lib/tools/sec";

const bar = (date: string, c: number) => ({ t: `${date}T05:00:00Z`, o: c, h: c, l: c, c, v: 1_000_000 });

describe("previous close", () => {
  const [fri, mon, tue] = [bar("2026-12-11", 100), bar("2026-12-14", 110), bar("2026-12-15", 121)];
  it("before the open uses yesterday, not the day before", () => {
    const q = quoteFrom({ latestTrade: { p: 112.2, t: "2026-12-15T12:00:00Z" }, dailyBar: mon, prevDailyBar: fri }, "2026-12-15");
    expect(q?.prevClose).toBe(110);
    expect(q?.movePct).toBeCloseTo(2);
  });
  it("during the session skips today's unfinished bar", () =>
    expect(quoteFrom({ latestTrade: { p: 121, t: "2026-12-15T16:00:00Z" }, dailyBar: tue, prevDailyBar: mon }, "2026-12-15")?.prevClose).toBe(110));
  it("reports no move when the last trade is from an earlier day", () =>
    expect(quoteFrom({ latestTrade: { p: 110, t: "2026-12-14T20:59:00Z" }, dailyBar: mon, prevDailyBar: fri }, "2026-12-15")?.movePct).toBeNull());
});

describe("source checks", () => {
  it("names the source after the site", () => expect(sourceFromUrl("https://www.prnewswire.com/x")).toBe("prnewswire.com"));
  it("drops routine notices", () => {
    expect(isNoise("INVESTOR ALERT: Law Offices of X Remind Holders")).toBe(true);
    expect(isNoise("Acme Wins $1.2 Billion Pentagon Contract")).toBe(false);
  });
  it("catches a foreign company sharing a US ticker", () => {
    expect(mentionsCompany("Equinix, Inc. Common Stock REIT", "Barclays upgrades Equinix")).toBe(true);
    expect(mentionsCompany("Upland Minerals Corp", "UPM-Kymmene sells forest land")).toBe(false);
  });
  it("tells an article from a block page", () => {
    const headline = "Acme Wins Pentagon Contract Worth Billions";
    expect(headlineMatch(headline, "<h1>Acme wins Pentagon contract worth billions</h1>")).toBe(1);
    expect(headlineMatch(headline, "Just a moment... verify you are human")).toBe(0);
  });
  it("reads text out of a filing", () => expect(htmlToText("<head><title>x</title></head><p>Net&nbsp;sales <b>rose</b> &amp; grew</p>")).toBe("Net sales rose & grew"));
});

describe("8-K document choice", () => {
  const row = (href: string, type: string) => `<tr><td>1</td><td>d</td><td><a href="${href}">f</a></td><td scope="row">${type}</td><td>9</td></tr>`;
  const main = row("/ix?doc=/Archives/edgar/data/1/2/main.htm", "8-K");
  it("prefers the press release", () => expect(pickDocument(main + row("/Archives/edgar/data/1/2/ex99.htm", "EX-99.1"))).toBe("/Archives/edgar/data/1/2/ex99.htm"));
  it("falls back to the filing", () => expect(pickDocument(main)).toBe("/Archives/edgar/data/1/2/main.htm"));
});

it("maps defence separately and leaves unknown codes null", () => {
  expect(sectorFromSic("3760")).toBe("aerospace and defence");
  expect(sectorFromSic("3571")).toBe("technology");
  expect(sectorFromSic("2834")).toBe("healthcare");
  expect(sectorFromSic(null)).toBeNull();
});

describe("stories", () => {
  const mk = (o: { ticker?: string; source?: string; at?: string; value?: number; direction?: "bullish" | "bearish"; materiality?: number }): Scored => ({
    item: { id: 1, ticker: o.ticker ?? "ACME", source: o.source ?? "a.com", url: "https://a.com", headline: "h", summary: "", excerpt: "", publishedAt: o.at ?? "2026-12-15T10:00:00Z" },
    e: { id: 1, about_this_company: true, event_type: "major_contract", direction: o.direction ?? "bullish", materiality: o.materiality ?? 4, surprise: 3, already_priced_in: false, confidence: 0.9, one_sentence_thesis: "", key_fact: "" },
    value: o.value ?? 0.5, source: PRIOR, event: PRIOR,
  });
  it("merges one event from several sources, earliest first, with a capped boost", () => {
    const s = groupStories([mk({ at: "2026-12-15T11:00:00Z" }), mk({ source: "b.com", at: "2026-12-15T09:00:00Z", value: 0.4 }), mk({ source: "c.com" }), mk({ source: "d.com" })]);
    expect(s).toHaveLength(1);
    expect(s[0]!.members[0]!.item.source).toBe("b.com");
    expect(s[0]!.value).toBeCloseTo(0.55);
  });
  it("gives no boost for the same source repeating itself", () => expect(groupStories([mk({}), mk({})])[0]!.value).toBe(0.5));
  it("lets serious bad news veto a trade, but not minor or unrelated news", () => {
    expect(hasConflict("ACME", [mk({ direction: "bearish" })])).toBe(true);
    expect(hasConflict("ACME", [mk({ direction: "bearish", materiality: 2 }), mk({ ticker: "OTHER", direction: "bearish" })])).toBe(false);
  });
});

describe("second reading", () => {
  const story = (id: number, value = 0.5) => groupStories([{
    item: { id, ticker: `T${id}`, source: "a.com", url: "https://a.com", headline: "h", summary: "", excerpt: "", publishedAt: new Date().toISOString() },
    e: { id, about_this_company: true, event_type: "major_contract", direction: "bullish", materiality: 4, surprise: 3, already_priced_in: false, confidence: 1, one_sentence_thesis: "", key_fact: "" },
    value, source: PRIOR, event: PRIOR }])[0]!;
  const again = (x: ReturnType<typeof story>, o: object = {}) => [x.best.item.id, { ...x.best.e, ...o }] as const;

  it("refuses a story the second reading calls neutral or a different event", async () => {
    const xs = [story(1), story(2), story(3)];
    const r = await requireSecondReading([...xs], () => true, async () => new Map([again(xs[0]!, { direction: "neutral" }), again(xs[1]!, { event_type: "buyback" }), again(xs[2]!)]));
    expect([...r.keys()].map((s) => s.ticker)).toEqual(["T1", "T2"]);
  });
  it("keeps the lower score and re-sorts", async () => {
    const [a, b] = [story(1, 0.48), story(2, 0.4)];
    const xs = [a, b];
    await requireSecondReading(xs, () => true, async () => new Map([again(a, { materiality: 2 }), again(b)]));
    expect(xs.map((s) => s.ticker)).toEqual(["T2", "T1"]);
    expect(a.value).toBeCloseTo(0.24, 2);
    expect(b.value).toBeCloseTo(0.4);
  });
  it("buys nothing when the second reading fails", async () => {
    const xs = [story(1)];
    expect((await requireSecondReading(xs, () => true, async () => null)).get(xs[0]!)).toMatch(/not available/);
  });
});

it("matches company names as whole words", () => {
  expect(mentionsCompany("TAL Education Group", "PetroTal announces its 2027 budget")).toBe(false);
  expect(mentionsCompany("AstraZeneca PLC", "AstraZeneca's deal for Rhythm")).toBe(true);
});
