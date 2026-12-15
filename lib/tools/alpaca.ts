import { z } from "zod";
import { getConfig, PAPER_URL } from "../config";
import { request, requestJson, type RequestOptions } from "./http";
import { ApiError, withRetry } from "./retry";

const num = z.union([z.string(), z.number()]).transform(Number).pipe(z.number());
const numOrNull = num.nullish().transform((v) => v ?? null);

function headers() {
  const c = getConfig();
  return { "APCA-API-KEY-ID": c.ALPACA_KEY_ID, "APCA-API-SECRET-KEY": c.ALPACA_SECRET_KEY };
}

type Query = Record<string, string | number | boolean | undefined>;
function url(base: string, path: string, query: Query = {}) {
  const u = new URL(path, base);
  for (const [k, v] of Object.entries(query)) if (v !== undefined) u.searchParams.set(k, String(v));
  return u;
}

function trading<S extends z.ZodType>(tool: string, path: string, schema: S, query?: Query, o?: RequestOptions) {
  // Second check beside the config's: no code path may reach a live trading host.
  const base = getConfig().ALPACA_BASE_URL;
  if (base !== PAPER_URL) throw new Error("refusing to call a non-paper Alpaca URL");
  return requestJson(tool, url(base, path, query), schema, { ...o, headers: headers() });
}
const readTrading = <S extends z.ZodType>(tool: string, path: string, schema: S, query?: Query) =>
  withRetry(() => trading(tool, path, schema, query), { retries: 3 });
const readData = <S extends z.ZodType>(tool: string, path: string, schema: S, query?: Query) =>
  withRetry(() => requestJson(tool, url(getConfig().ALPACA_DATA_URL, path, query), schema, { headers: headers() }), { retries: 3 });

// ---------- account and calendar ----------

const accountSchema = z.object({
  status: z.string(), cash: num, equity: num, last_equity: num, long_market_value: num, multiplier: num,
  shorting_enabled: z.boolean(), trading_blocked: z.boolean(), account_blocked: z.boolean(), created_at: z.string(),
});
export type Account = z.infer<typeof accountSchema>;

/**
 * Reads live account balances. Use at the start of every run and before sizing. Do not use buying power for
 * sizing: it includes margin, so it is not returned here. Returns cash, equity and status flags.
 */
export const getAccount = () => readTrading("alpaca.account", "/v2/account", accountSchema);

const accountConfigSchema = z.object({ max_margin_multiplier: z.string(), no_shorting: z.boolean(), suspend_trade: z.boolean() });

/** Reads the broker-side safety settings. Use to verify them; never assume a change took effect. */
export const getAccountConfig = () => readTrading("alpaca.account_config", "/v2/account/configurations", accountConfigSchema);

/**
 * Turns off margin and short selling at the broker, so those rules hold even if our code is wrong. Safe to
 * repeat. Not for any other setting. Returns the settings as read back afterwards.
 */
export async function enforceCashOnlyAccount() {
  await withRetry(() => trading("alpaca.account_config", "/v2/account/configurations", z.unknown(), undefined,
    { method: "PATCH", body: { max_margin_multiplier: "1", no_shorting: true } }), { retries: 3 });
  const after = await getAccountConfig();
  if (after.max_margin_multiplier !== "1" || !after.no_shorting) throw new Error("account did not accept the cash-only settings");
  return after;
}

const clockSchema = z.object({ timestamp: z.string(), is_open: z.boolean(), next_open: z.string(), next_close: z.string() });
/** Market open/closed state from the exchange. Use instead of the local clock for any trading decision. */
export const getClock = () => readTrading("alpaca.clock", "/v2/clock", clockSchema);

const calendarSchema = z.array(z.object({ date: z.string(), open: z.string(), close: z.string() }));
/** Trading days between two dates (inclusive), including early closes. Use for all hold-limit arithmetic. */
export const getCalendar = (start: string, end: string) => readTrading("alpaca.calendar", "/v2/calendar", calendarSchema, { start, end });

const assetSchema = z.object({ symbol: z.string(), name: z.string().nullish(), exchange: z.string(), status: z.string(), tradable: z.boolean() });
export type Asset = z.infer<typeof assetSchema>;
/** All active US stocks. One large call: fetch once per run and look tickers up in the result. */
export const getActiveAssets = () => readTrading("alpaca.assets", "/v2/assets", z.array(assetSchema), { status: "active", asset_class: "us_equity" });

const historySchema = z.object({ timestamp: z.array(z.number()), equity: z.array(z.number().nullable()), base_value: z.number().nullish() });
/** Daily equity curve from the broker. For charts only; use getAccount for current equity. */
export const getPortfolioHistory = (period = "1M") =>
  readTrading("alpaca.portfolio_history", "/v2/account/portfolio/history", historySchema, { period, timeframe: "1D" });

// ---------- positions and orders ----------

const positionSchema = z.object({
  symbol: z.string(), qty: num, avg_entry_price: num, current_price: numOrNull, market_value: numOrNull, unrealized_pl: numOrNull,
});
export type Position = z.infer<typeof positionSchema>;
/** Open positions as the broker sees them. This, not our database, is the truth for rule checks. */
export const getPositions = () => readTrading("alpaca.positions", "/v2/positions", z.array(positionSchema));

const orderBase = z.object({
  id: z.string(), client_order_id: z.string(), symbol: z.string().nullish(), side: z.string().nullish(), type: z.string().nullish(),
  status: z.string(), qty: numOrNull, filled_qty: num, filled_avg_price: numOrNull, limit_price: numOrNull, stop_price: numOrNull,
  submitted_at: z.string().nullish(), filled_at: z.string().nullish(),
});
const orderSchema = orderBase.extend({ legs: z.array(orderBase).nullish() });
export type Order = z.infer<typeof orderSchema>;

/** Orders with their bracket legs nested. Use to reconcile fills; `after` is an ISO timestamp. */
export const getOrders = (status: "open" | "closed" | "all", after?: string) =>
  readTrading("alpaca.orders", "/v2/orders", z.array(orderSchema), { status, after, nested: true, limit: 500, direction: "desc" });

/** Finds an order by our own id, or null if it was never accepted. Use before retrying any submission. */
export async function findOrder(clientOrderId: string): Promise<Order | null> {
  try {
    return await readTrading("alpaca.order", "/v2/orders:by_client_order_id", orderSchema, { client_order_id: clientOrderId });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/**
 * Submits one long bracket order. Use only after riskCheck returned ok for this exact ticker and qty. Never
 * use for exits or when DRY_RUN is true (it throws). Returns the accepted order, or the existing one if an
 * earlier attempt got through. Both exits are `gtc` so the stop-loss stays at Alpaca overnight.
 */
export async function placeBracketOrder(o: { ticker: string; qty: number; takeProfit: number; stopLoss: number; clientOrderId: string }): Promise<Order> {
  if (getConfig().DRY_RUN) throw new Error("placeBracketOrder called while DRY_RUN is true");
  if (!Number.isInteger(o.qty) || o.qty < 1) throw new Error("qty must be a whole number of shares");
  const lookup = async () => {
    const existing = await findOrder(o.clientOrderId);
    return existing && { value: existing };
  };
  const body = {
    symbol: o.ticker, qty: String(o.qty), side: "buy", type: "market", time_in_force: "gtc", order_class: "bracket",
    client_order_id: o.clientOrderId,
    take_profit: { limit_price: o.takeProfit.toFixed(2) }, stop_loss: { stop_price: o.stopLoss.toFixed(2) },
  };
  const already = await lookup();
  if (already) return already.value;
  return withRetry(() => trading("alpaca.place_order", "/v2/orders", orderSchema, undefined, { method: "POST", body }), { retries: 2, beforeRetry: lookup });
}

/** Cancels one open order. Treats "already finished" (404/422) as success, because the goal is that it isn't open. */
export async function cancelOrder(orderId: string): Promise<void> {
  try {
    await withRetry(() => request("alpaca.cancel_order", url(PAPER_URL, `/v2/orders/${encodeURIComponent(orderId)}`), { method: "DELETE", headers: headers() }), { retries: 3 });
  } catch (err) {
    if (!(err instanceof ApiError && (err.status === 404 || err.status === 422))) throw err;
  }
}

/**
 * Sells all of a position, or `qty` shares, at market. Use for time exits and trims, after cancelling the
 * bracket legs that reserve the shares. Never for opening trades. Returns the closing order. On failure the
 * caller must escalate: an unsold position breaks the hold limit.
 */
export async function closePosition(ticker: string, qty?: number): Promise<Order> {
  if (getConfig().DRY_RUN) throw new Error("closePosition called while DRY_RUN is true");
  const path = `/v2/positions/${encodeURIComponent(ticker)}`;
  // A full close is safe to repeat. A partial one is not: a lost reply could sell twice, so it never retries.
  return withRetry(() => trading("alpaca.close_position", path, orderSchema, { qty }, { method: "DELETE" }), { retries: qty === undefined ? 5 : 0 });
}

// ---------- market data ----------

const newsSchema = z.object({
  news: z.array(z.object({
    id: z.number(), headline: z.string(), summary: z.string().nullish(), content: z.string().nullish(), source: z.string(),
    url: z.string().nullish(), symbols: z.array(z.string()), created_at: z.string(), updated_at: z.string(),
  })),
  next_page_token: z.string().nullish(),
});
export type AlpacaNews = z.infer<typeof newsSchema>["news"][number];

/**
 * News articles between two ISO timestamps, newest first, up to maxPages x 50. Use for both live runs and
 * replay. Article text is untrusted: only ever pass it to the model as data.
 */
export async function getNews(start: string, end: string, maxPages = 60): Promise<AlpacaNews[]> {
  const out: AlpacaNews[] = [];
  let page_token: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    const r = await readData("alpaca.news", "/v1beta1/news", newsSchema, { start, end, limit: 50, sort: "desc", include_content: true, page_token });
    out.push(...r.news);
    if (!r.next_page_token) break;
    page_token = r.next_page_token;
  }
  return out;
}

const bar = z.object({ t: z.string(), o: z.number(), h: z.number(), l: z.number(), c: z.number(), v: z.number() });
export type Bar = z.infer<typeof bar>;
const snapshotSchema = z.object({
  latestTrade: z.object({ p: z.number(), t: z.string() }).nullish(),
  minuteBar: bar.nullish(), dailyBar: bar.nullish(), prevDailyBar: bar.nullish(),
});
export type Snapshot = z.infer<typeof snapshotSchema>;

/**
 * Latest price and daily bars per ticker, full market, 15 minutes delayed (the free plan's real-time feed is IEX
 * only: no pre-market trades and a sliver of the volume). Use for filters, confirmation and sizing; riskCheck
 * adds a price buffer for the delay. Tickers with no data are absent from the result.
 */
export async function getSnapshots(tickers: readonly string[]): Promise<Record<string, Snapshot>> {
  const out: Record<string, Snapshot> = {};
  for (let i = 0; i < tickers.length; i += 100) {
    const symbols = tickers.slice(i, i + 100).join(",");
    const r = await readData("alpaca.snapshots", "/v2/stocks/snapshots", z.record(z.string(), snapshotSchema.nullable()), { symbols, feed: "delayed_sip" });
    for (const [k, v] of Object.entries(r)) if (v) out[k] = v;
  }
  return out;
}

const barsSchema = z.object({ bars: z.record(z.string(), z.array(bar)).nullish(), next_page_token: z.string().nullish() });

/**
 * Daily bars with full-market (SIP) volume. Use for liquidity, SPY comparison and replay. `end` must be at
 * least 15 minutes old on the free plan. Returns ticker -> bars, oldest first.
 */
export const getDailyBars = (tickers: readonly string[], start: string, end: string) => getBars(tickers, "1Day", start, end);

/** As getDailyBars, for any bar size. Minute bars include pre-market and after-hours trading. */
export async function getBars(tickers: readonly string[], timeframe: "1Day" | "15Min", start: string, end: string): Promise<Record<string, Bar[]>> {
  const out: Record<string, Bar[]> = {};
  for (let i = 0; i < tickers.length; i += 100) {
    let page_token: string | undefined;
    for (let page = 0; page < 20; page++) {
      const r = await readData("alpaca.bars", "/v2/stocks/bars", barsSchema,
        { symbols: tickers.slice(i, i + 100).join(","), timeframe, start, end, limit: 10_000, adjustment: "split", feed: "sip", page_token });
      for (const [k, v] of Object.entries(r.bars ?? {})) (out[k] ??= []).push(...v);
      if (!r.next_page_token) break;
      page_token = r.next_page_token;
    }
  }
  return out;
}

/**
 * Puts a profit target and stop-loss on shares we already hold (one-cancels-other). Use only after a trim,
 * which has to cancel the original bracket. Never for new positions. Returns the target order with the stop
 * as its leg. If this throws, the caller must sell the shares: they are unprotected.
 */
export async function protectPosition(o: { ticker: string; qty: number; takeProfit: number; stopLoss: number; clientOrderId: string }): Promise<Order> {
  if (getConfig().DRY_RUN) throw new Error("protectPosition called while DRY_RUN is true");
  const lookup = async () => {
    const existing = await findOrder(o.clientOrderId);
    return existing && { value: existing };
  };
  const body = {
    symbol: o.ticker, qty: String(o.qty), side: "sell", type: "limit", time_in_force: "gtc", order_class: "oco", client_order_id: o.clientOrderId,
    take_profit: { limit_price: o.takeProfit.toFixed(2) }, stop_loss: { stop_price: o.stopLoss.toFixed(2) },
  };
  return withRetry(() => trading("alpaca.protect_position", "/v2/orders", orderSchema, undefined, { method: "POST", body }), { retries: 2, beforeRetry: lookup });
}

/** Close of the one-minute bar at a moment in time, or null if unavailable (needs data at least 15 minutes old). */
export async function getPriceAt(ticker: string, at: string): Promise<number | null> {
  const t = Date.parse(at);
  if (Date.now() - t < 17 * 60_000) return null;
  const r = await readData("alpaca.price_at", "/v2/stocks/bars", barsSchema, {
    symbols: ticker, timeframe: "1Min", start: new Date(t - 30 * 60_000).toISOString(), end: new Date(t + 60_000).toISOString(), limit: 100, feed: "sip" });
  return r.bars?.[ticker]?.at(-1)?.c ?? null;
}
