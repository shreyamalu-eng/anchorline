/**
 * Where a trade's cited story may come from. Alpaca's feed links to about 100 sites; many hide the article
 * from outside readers or cannot be verified. These are official filings, press-release wires that carry
 * companies' own announcements, and established market news sites. Each earns or loses trust separately.
 */
export const TRADEABLE_SOURCES = new Set([
  "sec:8-K",
  "prnewswire.com", "globenewswire.com", "businesswire.com", "newswire.ca", "accessnewswire.com", "newsfilecorp.com",
  "marketscreener.com", "morningstar.com", "finviz.com", "nasdaq.com", "biospace.com", "pymnts.com",
]);

/** The site that published the story, e.g. "prnewswire.com". Country editions stay separate sources. */
export const sourceFromUrl = (url: string) => new URL(url).hostname.replace(/^www\./, "");

const NOISE = /class action|shareholder (alert|rights)|investor (alert|deadline|reminder)|law (firm|offices?)|securities (fraud|litigation)|webcast|to (present|participate) at|fireside chat|conference call/i;
/** Headlines that are never a tradeable event. Dropped before the model to save calls. */
export const isNoise = (headline: string) => NOISE.test(headline);

const plain = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
const GENERIC = new Set(["the", "inc", "corp", "corporation", "company", "group", "holdings", "holding", "limited", "ltd", "plc", "common", "stock",
  "class", "american", "global", "international", "first", "new", "united", "national", "general"]);

/** Guards against the feed tagging a foreign company with an unrelated US ticker: its name must be in the text. */
export function mentionsCompany(assetName: string, text: string): boolean {
  const words = plain(assetName).split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  const key = words.find((w) => !GENERIC.has(w)) ?? words[0];
  // Whole words only: "PetroTal" is not TAL, and "GoldMining" is not GOLD.
  return !!key && plain(text).split(/[^a-z0-9]+/).includes(key);
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head|ix:header)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&(nbsp|#160|#xa0);/gi, " ").replace(/&amp;/gi, "&").replace(/&(rsquo|lsquo|#8217|#8216|#39|apos);/gi, "'")
    .replace(/&(quot|ldquo|rdquo|#8220|#8221);/gi, '"').replace(/&#?\w+;/g, " ").replace(/\s+/g, " ").trim();
}

/** Share of the headline's significant words found on the page. Separates the real article from a block page. */
export function headlineMatch(headline: string, page: string): number {
  const tokens = (s: string) => plain(s).split(/[^a-z0-9]+/).filter((w) => w.length > 3);
  const want = [...new Set(tokens(headline))];
  const have = new Set(tokens(page));
  return want.length ? want.filter((w) => have.has(w)).length / want.length : 0;
}
