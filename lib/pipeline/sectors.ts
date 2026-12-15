import { sql } from "../db";
import { getSic } from "../tools/sec";

/** Every sector name used anywhere, so an emailed exclusion can be checked against it. */
export const SECTORS: readonly string[] = ["aerospace and defence", "healthcare", "technology", "energy", "utilities", "real estate", "financials",
  "communications and media", "consumer staples", "materials", "consumer discretionary", "industrials and other"];

/** SIC code to a plain sector name. Defence is split out because it is a likely exclusion request. */
export function sectorFromSic(sic: string | null | undefined): string | null {
  const n = Number(sic);
  if (!sic || !Number.isInteger(n)) return null;
  const within = (...ranges: [number, number][]) => ranges.some(([a, b]) => n >= a && n <= b);
  if (within([3480, 3489], [3721, 3721], [3724, 3724], [3728, 3731], [3760, 3769], [3795, 3795], [3812, 3812])) return "aerospace and defence";
  if (within([2833, 2836], [3840, 3851], [5047, 5047], [5122, 5122], [6324, 6324], [8000, 8099], [8731, 8731])) return "healthcare";
  if (within([3570, 3579], [3660, 3679], [3820, 3829], [7370, 7379])) return "technology";
  if (within([1300, 1399], [2900, 2999], [1200, 1299], [5171, 5172])) return "energy";
  if (within([4900, 4999])) return "utilities";
  if (within([6500, 6599], [6798, 6798])) return "real estate";
  if (within([6000, 6499], [6700, 6799])) return "financials";
  if (within([4800, 4899], [2710, 2741], [7810, 7849])) return "communications and media";
  if (within([2000, 2199], [5400, 5499], [5140, 5159], [2840, 2844])) return "consumer staples";
  if (within([1000, 1199], [1400, 1499], [2600, 2699], [2800, 2899], [3200, 3399])) return "materials";
  if (within([2200, 2399], [3630, 3659], [3711, 3716], [3940, 3949], [5200, 5999], [7000, 7099], [7900, 7999])) return "consumer discretionary";
  return "industrials and other";
}

/** Sector per ticker from the cache, filling gaps from SEC. A ticker we cannot place is null, not a guess. */
export async function getSectors(tickers: readonly string[], cikByTicker: ReadonlyMap<string, number>): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  for (const r of await sql`select ticker, sector from ticker_sectors where ticker = any(${[...tickers]})`) out.set(r.ticker, r.sector);
  for (const ticker of tickers) {
    const cik = cikByTicker.get(ticker);
    if (out.has(ticker)) continue;
    out.set(ticker, null);
    if (!cik) continue;
    try {
      const { sic } = await getSic(cik);
      const sector = sectorFromSic(sic);
      out.set(ticker, sector);
      await sql`insert into ticker_sectors (ticker, cik, sic, sector) values (${ticker}, ${cik}, ${sic ?? null}, ${sector}) on conflict (ticker) do nothing`;
    } catch {
      // Left as null: riskCheck treats an unknown sector conservatively.
    }
  }
  return out;
}
