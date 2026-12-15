import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { config } from "dotenv";
import { DEFAULT_CONDITIONS as RULES } from "../lib/conditions";
import { intradayConfirmation } from "../lib/jobs/entries";
import { PRIOR } from "../lib/learning/trust";
import { articleDrafts, listedStocks, unsuitable, type NewsItem, type Quote } from "../lib/pipeline/collect";
import { groupStories, hasConflict, type Scored } from "../lib/pipeline/decide";
import { BATCH, readBatch, type Extracted } from "../lib/pipeline/extract";
import { score, skipReason } from "../lib/pipeline/score";
import { getActiveAssets, getBars, getCalendar, getDailyBars, getNews, type Bar } from "../lib/tools/alpaca";
import { hoursAgo, nyDate } from "../lib/time";

/**
 * Replays the last 5 finished trading days through the live filters, AI reader and scoring. Never trades.
 * Usage: pnpm replay [--fresh]. Downloads and labels are kept in .replay/, so re-scoring costs nothing.
 *
 * Known differences from a live run: 8-K filings are absent (EDGAR's feed holds recent ones only), links are
 * not checked, and sector and cash limits are not applied. Prices come from 15-minute bars.
 */
config({ path: ".env.local", quiet: true });
const DAYS = 5;
const READS = 2; // independent readings of every story, to measure how far the AI reader agrees with itself
const SLOTS = [
  { name: "premarket", time: "13:33", windowHours: 18, minMovePct: 0.5 },
  { name: "intraday1", time: "16:03", windowHours: 3, minMovePct: 0 },
  { name: "intraday2", time: "18:03", windowHours: 3, minMovePct: 0 },
] as const;
const OPEN = "14:30"; // UTC, New York winter time
const DIR = ".replay";
if (process.argv.includes("--fresh") || !existsSync(DIR)) mkdirSync(DIR, { recursive: true });

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const at = (day: string, time: string) => `${day}T${time}:00Z`;
const today = nyDate(new Date());
const calendar = (await getCalendar(addDays(today, -20), addDays(today, 7))).map((d) => d.date);
const days = calendar.filter((d) => d < today).slice(-DAYS);

interface Saved { items: NewsItem[]; reads: [number, Extracted][][]; costUsd: number; fetched: number }

async function pool<T, R>(xs: readonly T[], size: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (next < xs.length) { const i = next++; out[i] = await f(xs[i]!); } }));
  return out;
}

async function download(): Promise<Saved[]> {
  const file = `${DIR}/${days[0]}_${days.at(-1)}.json`;
  if (existsSync(file) && !process.argv.includes("--fresh")) return JSON.parse(readFileSync(file, "utf8")) as Saved[];
  const listed = listedStocks(await getActiveAssets());
  const raw = await Promise.all(days.map(async (d) => {
    const start = new Date(Date.parse(at(d, SLOTS[0].time)) - SLOTS[0].windowHours * 3_600_000).toISOString();
    const news = await getNews(start, at(d, SLOTS.at(-1)!.time));
    return { d, fetched: news.length, drafts: articleDrafts(news, listed, () => {}) };
  }));
  const daily = await getDailyBars([...new Set(raw.flatMap((r) => r.drafts.map((x) => x.ticker)))], addDays(days[0]!, -10), hoursAgo(0.4));
  const out: Saved[] = [];
  for (const r of raw) {
    const items = r.drafts.flatMap((x, i) => {
      const prev = daily[x.ticker]?.filter((b) => b.t.slice(0, 10) < r.d).at(-1);
      const { externalId: _, filingUrl: __, ...item } = x;
      return prev && !unsuitable(prev.c, prev.c * prev.v) ? [{ ...item, id: i + 1 }] : [];
    });
    out.push({ items, reads: [], costUsd: 0, fetched: r.fetched });
  }
  const jobs = out.flatMap((o, di) => Array.from({ length: READS }, (_, read) => {
    // The second reading goes in reverse, so a story meets different neighbours. Live batches vary the same way.
    const order = read ? o.items.toReversed() : o.items;
    o.reads[read] = [];
    return Array.from({ length: Math.ceil(order.length / BATCH) }, (_, b) => ({ o, di, read, batch: order.slice(b * BATCH, (b + 1) * BATCH) }));
  }).flat());
  console.log(`reading ${out.reduce((n, o) => n + o.items.length, 0)} stories ${READS} times: ${jobs.length} model calls`);
  await pool(jobs, 6, async (j) => {
    const labels = await readBatch(days[j.di]!, j.batch, (u) => { j.o.costUsd += u.costUsd; });
    j.o.reads[j.read]!.push(...labels);
  });
  writeFileSync(file, JSON.stringify(out));
  return out;
}

const saved = await download();
const tickers = [...new Set(saved.flatMap((s) => s.items.map((i) => i.ticker))), "SPY"];
const until = hoursAgo(0.4);
const [daily, minute] = await Promise.all([
  getDailyBars(tickers, addDays(days[0]!, -40), until),
  getBars(tickers, "15Min", at(days[0]!, "09:00"), until)]);

/** What a live run would have seen: prices 15 minutes old, so only bars finished by then. */
function quoteAt(ticker: string, day: string, time: string): Quote | null {
  const prev = daily[ticker]?.filter((b) => b.t.slice(0, 10) < day).at(-1);
  const cut = Date.parse(at(day, time)) - 15 * 60_000;
  const bars = (minute[ticker] ?? []).filter((b) => b.t.slice(0, 10) === day && Date.parse(b.t) + 15 * 60_000 <= cut);
  if (!prev) return null;
  const session = bars.filter((b) => b.t >= at(day, OPEN));
  const price = bars.at(-1)?.c ?? prev.c;
  return { price, prevClose: prev.c, movePct: bars.length ? (price / prev.c - 1) * 100 : null,
    today: session[0] ? { open: session[0].o, volume: session.reduce((n, b) => n + b.v, 0) } : null };
}

interface Outcome { ret: number; excess: number; bracket: number; complete: boolean }
/** Bought at the next price after the decision, held to the close of the third trading day. */
function outcome(ticker: string, day: string, slot: (typeof SLOTS)[number]): Outcome | null {
  const last = calendar[calendar.indexOf(day) + RULES.max_hold_trading_days - 1]!;
  const entryTime = slot.name === "premarket" ? at(day, OPEN) : at(day, slot.time);
  const inSession = (b: Bar) => { const t = b.t.slice(11, 16); return t >= OPEN && t < "21:00"; };
  const path = (t: string) => (minute[t] ?? []).filter((b) => b.t >= entryTime && b.t.slice(0, 10) <= last && inSession(b));
  const own = path(ticker);
  const spy = path("SPY");
  if (!own[0] || !spy[0]) return null;
  const entry = own[0].o;
  const ret = (own.at(-1)!.c / entry - 1) * 100;
  // If one bar touches both exits, assume the stop came first: the cautious reading.
  let bracket = ret;
  for (const b of own) {
    if (b.l <= entry * (1 - RULES.sl_pct / 100)) { bracket = -RULES.sl_pct; break; }
    if (b.h >= entry * (1 + RULES.tp_pct / 100)) { bracket = RULES.tp_pct; break; }
  }
  return { ret, excess: ret - (spy.at(-1)!.c / spy[0].o - 1) * 100, bracket, complete: last < today };
}

interface Candidate { day: string; slot: string; ticker: string; event: string; value: number; headline: string; o: Outcome | null }
/** Every story that clears all rules except the minimum score, for one reading of the news. */
function candidates(read: number) {
  const found: Candidate[] = [];
  const blocked: Record<string, number> = {};
  days.forEach((day, di) => {
    const labels = new Map(saved[di]!.reads[read]!);
    const seen = new Set<number>();
    const taken = new Set<string>();
    for (const slot of SLOTS) {
      const now = Date.parse(at(day, slot.time));
      const scored: Scored[] = saved[di]!.items.flatMap((item) => {
        const age = (now - Date.parse(item.publishedAt)) / 3_600_000;
        const e = labels.get(item.id);
        if (!e || seen.has(item.id) || age < 0 || age > slot.windowHours) return [];
        seen.add(item.id);
        return [{ item, e, source: PRIOR, event: PRIOR, value: score(e, PRIOR, PRIOR, age) }];
      });
      for (const s of groupStories(scored)) {
        const q = quoteAt(s.ticker, day, slot.time);
        const past = (daily[s.ticker] ?? []).filter((b) => b.t.slice(0, 10) < day).slice(-20);
        const why = !s.best.e.about_this_company ? "not about this company"
          : skipReason(s.best.e, s.value, q?.movePct ?? null, RULES, { minScore: 0, minMovePct: slot.minMovePct })
          ?? (hasConflict(s.ticker, scored) ? "conflicting bad news" : null)
          ?? (slot.name === "premarket" || !q ? null : intradayConfirmation(q, past.reduce((n, b) => n + b.v, 0) / past.length, (now - Date.parse(at(day, OPEN))) / 60_000))
          ?? (taken.has(s.ticker) ? "already chosen today" : null);
        if (why) { const k = why.replace(/[-\d.]+%?x?/g, "#"); blocked[k] = (blocked[k] ?? 0) + 1; continue; }
        taken.add(s.ticker);
        found.push({ day, slot: slot.name, ticker: s.ticker, event: s.eventType, value: s.value, headline: s.best.item.headline, o: outcome(s.ticker, day, slot) });
      }
    }
  });
  return { found, blocked };
}

/** Applies the minimum score and the 4-per-run, 6-per-day limits, best first, as the live run would. */
function chosen(all: readonly Candidate[], min: number) {
  return days.flatMap((day) => {
    let left = RULES.max_new_per_day;
    return SLOTS.flatMap((slot) => {
      const pick = all.filter((c) => c.day === day && c.slot === slot.name && c.value >= min).slice(0, Math.min(left, RULES.max_new_per_run));
      left -= pick.length;
      return pick;
    });
  });
}
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const f = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : "-");

const out: string[] = [];
const say = (s = "") => { out.push(s); console.log(s); };
say(`# Score calibration: ${days[0]} to ${days.at(-1)}`);
say();
say(`Generated ${new Date().toISOString().slice(0, 16)}Z by \`pnpm replay\`. AI cost $${f(saved.reduce((n, s) => n + s.costUsd, 0))} for ${READS} readings.`);
const reads = Array.from({ length: READS }, (_, r) => candidates(r));
say();
say("## Trades that would have been placed, by minimum score");
const id = (c: Candidate) => `${c.day}|${c.slot}|${c.ticker}|${c.event}`;
const second = new Map(reads[1]!.found.map((c) => [id(c), c.value]));
const agreed = reads[0]!.found.flatMap((c) => (second.has(id(c)) ? [{ ...c, value: Math.min(c.value, second.get(id(c))!) }] : [])).toSorted((a, b) => b.value - a.value);
for (const [title, found] of [["Both readings must pass, lower score counts (the live rule)", agreed], ["Reading 1 alone", reads[0]!.found], ["Reading 2 alone", reads[1]!.found]] as const) {
  say();
  say(title);
  say();
  say(`| Min score | ${days.map((d) => d.slice(5)).join(" | ")} | Per day | Beat SPY | Avg vs SPY | Avg with target and stop |`);
  say(`|---|${days.map(() => "---").join("|")}|---|---|---|---|`);
  for (const min of [0.05, 0.08, 0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.45]) {
    const t = chosen(found, min);
    const o = t.flatMap((c) => (c.o ? [c.o] : []));
    say(`| ${f(min)} | ${days.map((d) => t.filter((c) => c.day === d).length).join(" | ")} | ${f(t.length / DAYS, 1)} | ${o.filter((x) => x.excess > 0).length}/${o.length} | ${f(mean(o.map((x) => x.excess)))}% | ${f(mean(o.map((x) => x.bracket)))}% |`);
  }
}
say();
say("## Top 10 per day (reading 1)");
days.forEach((day, di) => {
  const c = reads[0]!.found.filter((x) => x.day === day).toSorted((a, b) => b.value - a.value);
  say();
  say(`**${day}**: ${saved[di]!.fetched} articles, ${saved[di]!.items.length} suitable, ${c.length} passed every rule except the score`);
  say();
  say("| Score | Ticker | Run | Event | Headline | 3-day return | vs SPY |");
  say("|---|---|---|---|---|---|---|");
  for (const x of c.slice(0, 10)) say(`| ${f(x.value)} | ${x.ticker} | ${x.slot} | ${x.event} | ${x.headline.replaceAll("|", "/").slice(0, 80)} | ${x.o ? `${f(x.o.ret)}%${x.o.complete ? "" : " *"}` : "-"} | ${x.o ? `${f(x.o.excess)}%` : "-"} |`);
});
say();
say("\\* the three days are not over yet; measured to the latest price.");
say();
say("## Does the AI reader agree with itself?");
say();
const pairs = saved.flatMap((s) => { const b = new Map(s.reads[1]); return s.reads[0]!.flatMap(([id, x]) => (b.has(id) ? [[x, b.get(id)!] as const] : [])); });
const bullish = pairs.filter(([a, b]) => a.direction === "bullish" || b.direction === "bullish");
const share = (n: number, d: number) => `${n}/${d} (${f((n / d) * 100, 0)}%)`;
say(`- Same direction: ${share(pairs.filter(([a, b]) => a.direction === b.direction).length, pairs.length)}; where either reading said bullish: ${share(bullish.filter(([a, b]) => a.direction === b.direction).length, bullish.length)}`);
say(`- Same event type: ${share(pairs.filter(([a, b]) => a.event_type === b.event_type).length, pairs.length)}`);
say(`- Same priced-in answer: ${share(pairs.filter(([a, b]) => a.already_priced_in === b.already_priced_in).length, pairs.length)}`);
for (const min of [0.1, 0.12, 0.15, 0.2]) {
  const [a, b] = reads.map((r) => new Set(chosen(r.found, min).map(id)));
  say(`- Trades chosen at ${f(min)}: ${a!.size} and ${b!.size}, of which ${[...a!].filter((k) => b!.has(k)).length} in both readings`);
}
say();
say("## Why stories were skipped before the score (reading 1)");
say();
for (const [k, n] of Object.entries(reads[0]!.blocked).sort((a, b) => b[1] - a[1]).slice(0, 14)) say(`- ${n} × ${k}`);
writeFileSync(`${DIR}/calibration.md`, `${out.join("\n")}\n`);
