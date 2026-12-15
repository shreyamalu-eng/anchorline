import { z } from "zod";
import { getConfig } from "../config";
import { request, requestJson } from "./http";
import { withRetry } from "./retry";

const headers = () => ({ "User-Agent": getConfig().SEC_USER_AGENT });

// SEC allows 10 requests a second and blocks clients that exceed it; stay well under.
let nextSlot = 0;
async function throttle() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + 150;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

export interface Filing {
  accession: string;
  cik: number;
  company: string;
  url: string;
  items: { code: string; title: string }[];
  acceptedAt: string;
}

const decode = (s: string) => s
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");

/** Parses EDGAR's Atom feed. Exported for tests. Entries without a CIK or link are dropped. */
export function parseFilings(xml: string): Filing[] {
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].flatMap(([, entry = ""]) => {
    const title = decode(entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "");
    const who = title.match(/^8-K(?:\/A)? - (.+) \((\d{10})\)/);
    const url = entry.match(/<link[^>]*href="([^"]+)"/)?.[1];
    const accession = entry.match(/accession-number=([\d-]+)/)?.[1];
    const updated = entry.match(/<updated>([^<]+)<\/updated>/)?.[1];
    if (!who?.[1] || !who[2] || !url || !accession || !updated) return [];
    const items = [...decode(entry).matchAll(/Item (\d+\.\d+): ([^\n<]+)/g)].map((m) => ({ code: m[1]!, title: m[2]!.trim() }));
    return [{ accession, cik: Number(who[2]), company: who[1], url: decode(url), items, acceptedAt: new Date(updated).toISOString() }];
  });
}

/**
 * 8-K filings accepted since an ISO timestamp, newest first. Use for live runs only: this feed holds recent
 * filings, so replay cannot use it. Stops at maxPages x 100. Returns filings with item codes and a link.
 */
export async function getRecent8Ks(since: string, maxPages = 5): Promise<Filing[]> {
  const found = new Map<string, Filing>();
  for (let page = 0; page < maxPages; page++) {
    await throttle();
    const url = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&owner=include&start=${page * 100}&count=100&output=atom`;
    const batch = parseFilings(await withRetry(async () => (await request("sec.filings", url, { headers: headers() })).text(), { retries: 3 }));
    for (const f of batch) if (f.acceptedAt >= since) found.set(f.accession, f);
    if (batch.length === 0 || batch.some((f) => f.acceptedAt < since)) break;
  }
  return [...found.values()];
}

const tickersSchema = z.record(z.string(), z.object({ cik_str: z.number(), ticker: z.string(), title: z.string() }));
/** CIK -> tickers for every listed company. One large file: fetch once per run. The first ticker is the primary one. */
export async function getTickerMap(): Promise<Map<number, string[]>> {
  await throttle();
  const data = await withRetry(() => requestJson("sec.tickers", "https://www.sec.gov/files/company_tickers.json", tickersSchema, { headers: headers() }), { retries: 3 });
  const map = new Map<number, string[]>();
  for (const { cik_str, ticker } of Object.values(data)) map.set(cik_str, [...(map.get(cik_str) ?? []), ticker]);
  return map;
}

const submissionsSchema = z.object({ sic: z.string().nullish(), sicDescription: z.string().nullish() });
/** Industry code for one company. Cache the result in ticker_sectors: it almost never changes. */
export async function getSic(cik: number) {
  await throttle();
  const url = `https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`;
  return withRetry(() => requestJson("sec.submissions", url, submissionsSchema, { headers: headers() }), { retries: 3 });
}

/** Picks the press release (EX-99.x) if attached, else the 8-K itself. Exported for tests. */
export function pickDocument(indexHtml: string): string | null {
  const rows = [...indexHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].flatMap(([, row = ""]) => {
    const href = row.match(/href="(?:\/ix\?doc=)?(\/Archives\/[^"]+\.html?)"/i)?.[1];
    const type = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)][3]?.[1]?.trim() ?? "";
    return href ? [{ href, type }] : [];
  });
  return (rows.find((r) => /^EX-99/i.test(r.type)) ?? rows.find((r) => r.type.startsWith("8-K")))?.href ?? null;
}

/** The filing's main text as HTML, or null if it has none. Costs two requests, so filter filings first. */
export async function getFilingHtml(filingUrl: string): Promise<string | null> {
  const get = async (url: string) => {
    await throttle();
    return withRetry(async () => (await request("sec.document", url, { headers: headers(), timeoutMs: 20_000 })).text(), { retries: 3 });
  };
  const doc = pickDocument(await get(filingUrl));
  return doc && get(`https://www.sec.gov${doc}`);
}
