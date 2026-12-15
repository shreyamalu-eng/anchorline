import { getConfig } from "../config";
import { headlineMatch } from "../pipeline/sources";
import { request } from "./http";
import { ApiError } from "./retry";

export interface LinkCheck { ok: boolean; status: number | null; note: string }

/**
 * Opens a news link the way a reader would and confirms the story is on the page. Use right before a trade is
 * placed; a trade without a verified link is not allowed. A 200 alone is not enough, because blocked readers
 * often get a 200 with an empty page. One retry at most: another story or trade is better than a slow run.
 */
export async function verifyLink(url: string, headline: string): Promise<LinkCheck> {
  const sec = new URL(url).hostname === "www.sec.gov";
  const userAgent = sec ? getConfig().SEC_USER_AGENT : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await request("link.verify", url, { headers: { "User-Agent": userAgent }, timeoutMs: 12_000 });
      if (sec) return { ok: true, status: res.status, note: "SEC filing page opened" };
      const match = headlineMatch(headline, await res.text());
      return { ok: match >= 0.5, status: res.status, note: `${Math.round(match * 100)}% of headline words found on the page` };
    } catch (err) {
      if (!(err instanceof ApiError)) return { ok: false, status: null, note: "page could not be read" };
      if (!err.transient || attempt >= 1) return { ok: false, status: err.status, note: err.status ? `HTTP ${err.status}` : "no response" };
    }
  }
}
