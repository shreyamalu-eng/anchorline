import { sql } from "../db";
import { drop, type RunState } from "../jobs/state";
import { hoursAgo, nyDate } from "../time";
import { getActiveAssets, getNews, getSnapshots, type AlpacaNews, type Asset, type Snapshot } from "../tools/alpaca";
import { getFilingHtml, getRecent8Ks, getTickerMap } from "../tools/sec";
import { htmlToText, isNoise, mentionsCompany, sourceFromUrl, TRADEABLE_SOURCES } from "./sources";

export interface NewsItem {
  id: number; ticker: string; source: string; url: string; headline: string; summary: string; excerpt: string; publishedAt: string;
}
export interface Quote {
  price: number; prevClose: number;
  /** Move since the previous close, or null when the stock has not traded today. */
  movePct: number | null;
  /** Today's session so far, or null before the open. */
  today: { open: number; volume: number } | null;
}

const MIN_PRICE = 5;
const MIN_DOLLAR_VOLUME = 20_000_000;
export const EXCERPT_CHARS = 1500;
const MAX_FILINGS = 60;
const EXCHANGES = new Set(["NYSE", "NASDAQ", "ARCA", "AMEX"]);
// Results, deals, disclosures and other events. Others (board changes, bylaws) rarely move a price.
const FILING_ITEMS = new Set(["1.01", "2.01", "2.02", "7.01", "8.01"]);

/**
 * The last completed session's bar. Before the open Alpaca's dailyBar is still yesterday's and prevDailyBar is
 * the day before, so this picks by date rather than by name.
 */
export function quoteFrom(s: Snapshot | undefined, today: string): (Quote & { dollarVolume: number }) | null {
  const prev = [s?.dailyBar, s?.prevDailyBar].find((b) => b && nyDate(b.t) < today);
  if (!s?.latestTrade || !prev) return null;
  const session = s.dailyBar && nyDate(s.dailyBar.t) === today ? s.dailyBar : null;
  const tradedToday = nyDate(s.latestTrade.t) === today;
  return {
    price: s.latestTrade.p, prevClose: prev.c, dollarVolume: prev.c * prev.v, today: session && { open: session.o, volume: session.v },
    movePct: tradedToday ? (s.latestTrade.p / prev.c - 1) * 100 : null,
  };
}

export type Draft = Omit<NewsItem, "id"> & { externalId: string; filingUrl?: string };

export const listedStocks = (assets: readonly Asset[]) =>
  new Map(assets.filter((a) => a.tradable && EXCHANGES.has(a.exchange)).map((a) => [a.symbol, a]));

/** Keeps articles about a listed stock, from a chosen source, that really name the company. */
export function articleDrafts(news: readonly AlpacaNews[], listed: ReadonlyMap<string, Asset>, onDrop: (why: string) => void): Draft[] {
  return news.flatMap((n) => {
    const no = (why: string) => { onDrop(why); return []; };
    const ticker = n.symbols[0];
    const asset = ticker && listed.get(ticker);
    if (!n.url || !asset) return no("not a tradeable US stock");
    const source = sourceFromUrl(n.url);
    if (!TRADEABLE_SOURCES.has(source)) return no("source not on our chosen list");
    if (isNoise(n.headline)) return no("routine notice");
    const text = htmlToText(n.content ?? "");
    if (!mentionsCompany(asset.name ?? "", `${n.headline} ${n.summary ?? ""} ${text}`)) return no("ticker does not match the company named");
    return [{ externalId: String(n.id), ticker, source, url: n.url, headline: n.headline, summary: n.summary ?? "", excerpt: text.slice(0, EXCERPT_CHARS), publishedAt: n.created_at }];
  });
}

/** Why a stock is unsuitable whatever the news, or null. */
export const unsuitable = (price: number, dollarVolume: number) =>
  price < MIN_PRICE ? "price under $5" : dollarVolume < MIN_DOLLAR_VOLUME ? "too thinly traded" : null;

async function save(items: Draft[]): Promise<NewsItem[]> {
  if (items.length === 0) return [];
  const rows = await sql`
    insert into news_items (source, external_id, url, headline, summary, excerpt, symbols, published_at)
    select source, "externalId", url, headline, summary, excerpt, array[ticker], "publishedAt"
    from json_to_recordset(${JSON.stringify(items)}::json)
      as x(source text, "externalId" text, url text, headline text, summary text, excerpt text, ticker text, "publishedAt" timestamptz)
    on conflict (source, external_id) do update set external_id = excluded.external_id
    returning id, source, external_id`;
  const ids = new Map(rows.map((r) => [`${r.source}|${r.external_id}`, Number(r.id)]));
  return items.map(({ externalId, filingUrl: _, ...i }) => ({ ...i, id: ids.get(`${i.source}|${externalId}`)! }));
}

/** Fetches, filters and stores news. A source that fails is skipped and reported; it never stops the run. */
export async function collect(s: RunState, windowHours: number, maxItems: number) {
  const since = hoursAgo(windowHours);
  const [news, filings, assets, cikMap] = await Promise.all([
    getNews(since, new Date().toISOString()).catch((e: Error) => { s.errors.push(e.message); s.notes.push("Alpaca News was unavailable, so this run used SEC filings only."); return []; }),
    getRecent8Ks(since).catch((e: Error) => { s.errors.push(e.message); s.notes.push("SEC EDGAR was unavailable, so this run used news articles only."); return []; }),
    getActiveAssets(),
    getTickerMap().catch((e: Error) => { s.errors.push(e.message); return new Map<number, string[]>(); }),
  ]);
  s.counts.fetched = news.length;
  s.counts.filings = filings.length;

  const listed = listedStocks(assets);
  const cikByTicker = new Map<string, number>();
  for (const [cik, tickers] of cikMap) for (const t of tickers) cikByTicker.set(t.replace("-", "."), cik);

  const drafts = articleDrafts(news, listed, (why) => drop(s, why));
  for (const f of filings) {
    const ticker = cikMap.get(f.cik)?.[0]?.replace("-", ".");
    if (!ticker || !listed.has(ticker)) { drop(s, "not a tradeable US stock"); continue; }
    const items = f.items.filter((i) => FILING_ITEMS.has(i.code));
    if (items.length === 0) { drop(s, "routine filing"); continue; }
    drafts.push({ externalId: f.accession, ticker, source: "sec:8-K", url: f.url, filingUrl: f.url, headline: `${f.company} 8-K: ${items.map((i) => i.title).join("; ")}`, summary: "", excerpt: "", publishedAt: f.acceptedAt });
  }

  const snapshots = await getSnapshots([...new Set(drafts.map((d) => d.ticker))]);
  const quotes = new Map<string, Quote>();
  let eligible = drafts.filter((d) => {
    const q = quoteFrom(snapshots[d.ticker], s.today);
    if (!q) { drop(s, "no price data"); return false; }
    const bad = unsuitable(q.price, q.dollarVolume);
    if (bad) { drop(s, bad); return false; }
    if (s.conditions.excluded_tickers.includes(d.ticker)) { drop(s, "excluded by the conditions"); return false; }
    quotes.set(d.ticker, q);
    return true;
  });

  // Live runs read each story once. Practice runs may re-read, and never use up a story for a live run.
  if (!s.dryRun) {
    const seen = new Set((await sql`
      select n.external_id from news_items n join candidates c on c.news_item_id = n.id join runs r on r.id = c.run_id
      where not r.dry_run and n.published_at > ${since}`).map((r) => r.external_id as string));
    eligible = eligible.filter((d) => !seen.has(d.externalId) || (drop(s, "already considered earlier"), false));
  }
  // Filings first (primary source), then stocks that are moving, since those are the ones that can pass.
  const rank = (d: Draft) => (d.filingUrl ? 1000 : 0) + Math.min(quotes.get(d.ticker)?.movePct ?? -1, 50);
  eligible.sort((a, b) => rank(b) - rank(a));
  const filingsKept = eligible.filter((d) => d.filingUrl).slice(0, MAX_FILINGS);
  const kept = [...filingsKept, ...eligible.filter((d) => !d.filingUrl)].slice(0, maxItems);
  if (kept.length < eligible.length) drop(s, "over the per-run reading limit", eligible.length - kept.length);

  for (const d of kept) {
    if (!d.filingUrl) continue;
    try {
      const html = await getFilingHtml(d.filingUrl);
      d.excerpt = html ? htmlToText(html).slice(0, EXCERPT_CHARS) : "";
    } catch (err) {
      s.errors.push((err as Error).message);
    }
  }
  const readable = kept.filter((d) => d.excerpt || d.summary);
  if (readable.length < kept.length) drop(s, "filing text could not be read", kept.length - readable.length);
  s.counts.eligible = readable.length;
  return { items: await save(readable), quotes, cikByTicker };
}
