import type { EventType } from "../conditions";
import { sql } from "../db";
import type { RunState } from "../jobs/state";
import { PRIOR, type Trust } from "../learning/trust";
import { riskCheck, type EntrySlot, type RiskState } from "../risk/engine";
import { holdUntil } from "../risk/hold";
import { placeBracketOrder } from "../tools/alpaca";
import { verifyLink, type LinkCheck } from "../tools/links";
import type { NewsItem, Quote } from "./collect";
import { BATCH, type Extracted } from "./extract";
import { clientOrderId } from "./ids";
import { writeReason } from "./reason";
import { freshnessDecay, score, skipReason } from "./score";
import { getSectors } from "./sectors";

export interface Scored { item: NewsItem; e: Extracted; value: number; source: Trust; event: Trust }
export interface Story { ticker: string; eventType: EventType; members: Scored[]; best: Scored; value: number }

/**
 * Groups reports of the same event: same ticker and event type. Members are oldest first, because the
 * earliest report is the one we cite. Each extra independent source adds 5% to the score, at most 10%.
 */
export function groupStories(scored: readonly Scored[]): Story[] {
  const groups = new Map<string, Scored[]>();
  for (const s of scored) {
    const key = `${s.item.ticker}:${s.e.event_type}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.values()].map((g) => {
    const members = g.toSorted((a, b) => a.item.publishedAt.localeCompare(b.item.publishedAt));
    const best = members.reduce((a, b) => (b.value > a.value ? b : a));
    const extra = new Set(members.filter((m) => m.e.direction === best.e.direction).map((m) => m.item.source)).size - 1;
    return { ticker: best.item.ticker, eventType: best.e.event_type, members, best, value: best.value * (1 + Math.min(extra * 0.05, 0.1)) };
  }).sort((a, b) => b.value - a.value);
}

/** Serious bad news about the same stock in the same window cancels the good news. */
export const hasConflict = (ticker: string, scored: readonly Scored[]) =>
  scored.some((s) => s.item.ticker === ticker && s.e.about_this_company && s.e.direction === "bearish" && s.e.materiality >= 3 && s.e.confidence >= 0.5);

const ageHours = (n: NewsItem) => (Date.now() - Date.parse(n.publishedAt)) / 3_600_000;

/**
 * The AI reader contradicts itself on about 3 in 10 good-news stories, so nothing is bought on one reading.
 * Keeps the lower-scoring reading of each story and re-sorts. Returns the stories that must be skipped, with why.
 */
export async function requireSecondReading(stories: Story[], passes: (s: Story) => boolean, reread: DecideInput["reread"]): Promise<Map<Story, string>> {
  const refused = new Map<Story, string>();
  const passing = stories.filter(passes);
  const chosen = passing.slice(0, BATCH);
  for (const s of passing.slice(BATCH)) refused.set(s, `not among the ${BATCH} strongest stories checked twice`);
  // Weakest first: a different order from the first reading, so the answers are not simply repeated.
  const again = chosen.length ? await reread(chosen.map((s) => s.best.item).reverse()) : null;
  for (const s of chosen) {
    const e = again?.get(s.best.item.id);
    if (!e) { refused.set(s, "the second AI reading was not available"); continue; }
    if (!e.about_this_company || e.direction !== "bullish" || e.event_type !== s.eventType) { refused.set(s, "a second AI reading did not agree with the first"); continue; }
    const value = score(e, s.best.source, s.best.event, ageHours(s.best.item));
    if (value >= s.best.value) continue;
    s.value *= value / s.best.value;
    Object.assign(s.best, { e, value });
  }
  stories.sort((a, b) => b.value - a.value);
  return refused;
}

export interface DecideInput {
  items: readonly NewsItem[]; labels: ReadonlyMap<number, Extracted>; quotes: ReadonlyMap<string, Quote>; cikByTicker: ReadonlyMap<string, number>;
  risk: Omit<RiskState, "held" | "newThisRun">; heldTickers: readonly string[];
  calendar: readonly string[]; slot: EntrySlot; minScore: number; minMovePct: number;
  /** Labels the chosen stories a second time, in different company. Null means the reader failed. */
  reread: (items: readonly NewsItem[]) => Promise<ReadonlyMap<number, Extracted> | null>;
  /** Extra market check for intraday entries. Returns a reason to skip, or null. */
  confirm?: (ticker: string, q: Quote) => Promise<string | null>;
}

/** Scores, filters, risk-checks and places (or simulates) trades. Every story gets a recorded outcome. */
export async function decide(s: RunState, d: DecideInput): Promise<void> {
  const trust = async (rows: Promise<Record<string, unknown>[]>) =>
    new Map((await rows).map((r) => [String(r.key), { alpha: Number(r.alpha), beta: Number(r.beta) } as Trust]));
  const [bySource, byEvent] = await Promise.all([
    trust(sql`select source as key, alpha, beta from source_trust`), trust(sql`select event_type as key, alpha, beta from event_type_trust`)]);

  const scored: Scored[] = d.items.flatMap((item) => {
    const e = d.labels.get(item.id);
    if (!e) return [];
    const source = bySource.get(item.source) ?? PRIOR;
    const event = byEvent.get(e.event_type) ?? PRIOR;
    return [{ item, e, source, event, value: score(e, source, event, ageHours(item)) }];
  });

  const record = async (m: Scored, decision: "traded" | "simulated" | "skipped" | "failed", reason: string | null, value = m.value) => {
    const [row] = await sql`insert into candidates (run_id, news_item_id, ticker, event_type, direction, extraction_json, score_json, score, decision, skip_reason)
      values (${s.runId}, ${m.item.id}, ${m.item.ticker}, ${m.e.event_type}, ${m.e.direction}, ${JSON.stringify(m.e)},
        ${JSON.stringify({ source_trust: m.source, event_trust: m.event, base: m.value })}, ${value}, ${decision}, ${reason}) returning id`;
    return Number(row!.id);
  };
  const note = (m: Scored, value: number, decision: "traded" | "simulated" | "skipped" | "failed", reason: string) =>
    s.decisions.push({ ticker: m.item.ticker, score: value, decision, reason, headline: m.item.headline, url: m.item.url });

  const stories = groupStories(scored);
  const sectors = await getSectors([...new Set([...stories.filter((x) => x.value >= d.minScore).map((x) => x.ticker), ...d.heldTickers])], d.cikByTicker);
  const held = d.heldTickers.map((ticker) => ({ ticker, sector: sectors.get(ticker) ?? null }));
  const whyNot = ({ best, value, ticker }: Story) => !best.e.about_this_company ? "not mainly about this company"
    : skipReason(best.e, value, d.quotes.get(ticker)?.movePct ?? null, s.conditions, { minScore: d.minScore, minMovePct: d.minMovePct })
    ?? (hasConflict(ticker, scored) ? "serious negative news about the same company" : null);
  const refused = await requireSecondReading(stories, (x) => !whyNot(x), d.reread);
  let pendingBuyNotional = d.risk.pendingBuyNotional;
  let newThisRun = 0;

  for (const story of stories) {
    const { best, value, ticker } = story;
    const quote = d.quotes.get(ticker);
    const skip = async (reason: string, cited = best) => {
      await record(cited, "skipped", reason, value);
      note(cited, value, "skipped", reason);
      for (const m of story.members) if (m !== cited) await record(m, "skipped", "same story as another report, counted once");
    };

    const why = refused.get(story) ?? whyNot(story);
    if (why || !quote) { await skip(why ?? "no price data"); continue; }

    const unconfirmed = await d.confirm?.(ticker, quote);
    if (unconfirmed) { await skip(unconfirmed); continue; }

    const sector = sectors.get(ticker) ?? null;
    const risk = riskCheck({ ticker, sector, price: quote.price, score: value },
      { ...d.risk, held, pendingBuyNotional, newThisRun, newToday: d.risk.newToday + newThisRun }, s.conditions);
    if (!risk.ok) { await skip(risk.reason); continue; }

    // Cite the earliest report whose link really opens.
    let cited: Scored | undefined;
    let link: LinkCheck | undefined;
    for (const m of story.members.filter((x) => x.e.direction === "bullish")) {
      link = await verifyLink(m.item.url, m.item.headline);
      await sql`update news_items set link_status = ${link.status}, link_verified_at = ${link.ok ? new Date().toISOString() : null} where id = ${m.item.id}`;
      if (link.ok) { cited = m; break; }
    }
    if (!cited || !link) { await skip(`news link could not be verified (${link?.note ?? "no link"})`); continue; }

    const checkedAt = new Date().toISOString();
    const exitBy = holdUntil(s.today, s.conditions.max_hold_trading_days, d.calendar, d.risk.pilotEnd);
    const reason = writeReason({
      ticker, qty: risk.qty, positionPct: risk.positionPct, price: quote.price, movePct: quote.movePct,
      headline: cited.item.headline, source: cited.item.source, url: cited.item.url, publishedAt: cited.item.publishedAt,
      linkNote: link.note, linkCheckedAt: checkedAt, eventType: story.eventType, keyFact: cited.e.key_fact, thesis: cited.e.one_sentence_thesis,
      materiality: best.e.materiality, surprise: best.e.surprise, confidence: best.e.confidence,
      freshness: freshnessDecay((Date.now() - Date.parse(best.item.publishedAt)) / 3_600_000), score: value, minScore: d.minScore,
      sourceTrust: best.source, eventTrust: best.event,
      corroboration: story.members.filter((m) => m !== cited && m.item.source !== cited.item.source).map((m) => ({ source: m.item.source, url: m.item.url })),
      conditionsVersion: s.conditionsVersion, conditions: s.conditions, takeProfit: risk.takeProfit, stopLoss: risk.stopLoss, holdUntil: exitBy,
    });

    const candidateId = await record(cited, s.dryRun ? "simulated" : "traded", null, value);
    for (const m of story.members) if (m !== cited) await record(m, "skipped", "same story as another report, counted once");
    const liveId = clientOrderId(ticker, story.eventType, s.today);
    const orderId = s.dryRun ? `sim-${s.runId}-${ticker}` : liveId;
    const timeline = { published: cited.item.publishedAt, detected: s.startedAt, decided: checkedAt };
    // Saved before the order is sent: if we crash in between, the trade is on record and can be reconciled.
    const [trade] = await sql`insert into trades (ticker, sector, status, candidate_id, news_item_id, conditions_version, client_order_id, qty,
        position_pct, reason, timeline_json, entry_date, hold_until, take_profit, stop_loss)
      values (${ticker}, ${sector}, ${s.dryRun ? "simulated" : "pending"}, ${candidateId}, ${cited.item.id}, ${s.conditionsVersion}, ${orderId}, ${risk.qty},
        ${risk.positionPct}, ${reason}, ${JSON.stringify(timeline)}, ${s.today}, ${exitBy}, ${risk.takeProfit}, ${risk.stopLoss})
      on conflict do nothing returning id`;
    if (!trade) {
      await sql`update candidates set decision = 'skipped', skip_reason = 'this story was already traded today' where id = ${candidateId}`;
      note(cited, value, "skipped", "this story was already traded today");
      continue;
    }

    if (!s.dryRun) {
      try {
        const o = await placeBracketOrder({ ticker, qty: risk.qty, takeProfit: risk.takeProfit, stopLoss: risk.stopLoss, clientOrderId: liveId });
        await sql`insert into orders (alpaca_order_id, client_order_id, trade_id, ticker, side, role, qty, filled_qty, filled_avg_price, status, submitted_at)
          values (${o.id}, ${o.client_order_id}, ${trade.id}, ${ticker}, 'buy', 'entry', ${risk.qty}, ${o.filled_qty}, ${o.filled_avg_price}, ${o.status}, ${o.submitted_at ?? null})
          on conflict (alpaca_order_id) do nothing`;
      } catch (err) {
        const message = (err as Error).message;
        s.errors.push(message);
        await sql`update trades set status = 'cancelled' where id = ${trade.id}`;
        await sql`update candidates set decision = 'failed', skip_reason = ${`order not accepted: ${message}`} where id = ${candidateId}`;
        note(cited, value, "failed", "the broker did not accept the order");
        // It may still have reached the broker, so keep the ticker and cash reserved for this run.
        held.push({ ticker, sector });
        pendingBuyNotional += risk.notional;
        continue;
      }
    }
    s.tradeIds.push(Number(trade.id));
    note(cited, value, s.dryRun ? "simulated" : "traded", reason.split("\n")[0]!);
    held.push({ ticker, sector });
    pendingBuyNotional += risk.notional;
    newThisRun++;
  }
}
