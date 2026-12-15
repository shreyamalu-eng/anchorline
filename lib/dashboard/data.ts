import { conditionsSchema, type Conditions, type EventType } from "../conditions";
import { getConfig } from "../config";
import { sql } from "../db";
import { getAccount, getAccountConfig, getCalendar, getDailyBars, getPositions, getSnapshots, type Account, type Position } from "../tools/alpaca";
import { hoursAgo, nyDate } from "../time";
import { tradingDaysHeld } from "../risk/hold";
import { lastDue, nextRun, type JobHealth } from "./schedule";

export const START = 100_000;
export const TARGET_TRADES = 20;

export interface TradeRow {
  id: number; ticker: string; sector: string | null; status: "pending" | "open" | "closed"; qty: number; positionPct: number;
  entryAt: string | null; entryDate: string; entryPrice: number | null; exitAt: string | null; exitPrice: number | null; exitReason: string | null;
  takeProfit: number; stopLoss: number; holdUntil: string; pnl: number | null; returnPct: number | null; excessPct: number | null;
  reason: string; headline: string; source: string; url: string; publishedAt: string; linkVerifiedAt: string | null;
  eventType: EventType; score: number; materiality: number; surprise: number; confidence: number; sourceTrust: number; eventTrust: number;
  version: number; orders: { id: string; role: string; status: string; qty: number; price: number | null; submittedAt: string | null; filledAt: string | null }[];
  detectedAt: string | null; decidedAt: string | null;
}
export interface IdeaRow { id: number; at: string; ticker: string; headline: string; source: string; url: string; score: number; decision: string; why: string }
export interface RuleVersion { version: number; at: string; by: string; summary: string; emailSubject: string | null }
export interface EmailRow { id: number; at: string; incoming: boolean; who: string; subject: string; kind: string; action: string | null; status: string }
export interface RunRow { id: string; at: string; job: string; status: string; seconds: number | null; practice: boolean; manual: boolean; costUsd: number; notes: string[] }
export interface TrustRow { key: string; trust: number; trades: number }
export interface Check { key: string; label: string; detail: string; ok: boolean | null; /** Drawn as a measure against its limit. */ gauge?: { value: number; limit: number; max: number; kind: "max" | "min"; unit: string } }
export interface Point { at: number; pilot: number; spy: number | null }

export interface Pilot {
  loadedAt: string; brokerOk: boolean;
  equity: number; cash: number; positions: Position[]; totalReturnPct: number; dayPnl: number | null; spyReturnPct: number | null;
  completed: number; wins: number; trades: TradeRow[]; ideas: IdeaRow[]; rules: Conditions; version: number; versions: RuleVersion[];
  latestChange: RuleVersion | null; emails: EmailRow[]; runs: RunRow[]; health: JobHealth[]; next: { label: string; at: string } | null;
  sources: TrustRow[]; events: TrustRow[]; trustLog: { at: string; why: string }[];
  costDays: { day: string; usd: number; calls: number; tokens: number }[]; costTotalUsd: number; costTodayUsd: number; usdInr: number;
  killSwitch: boolean; checks: Check[]; points: Point[]; pilotStart: string; pilotEnd: string; tradingDays: string[]; liveSince: string | null;
  families: { id: number; name: string; sharePct: number }[]; illustrative: boolean;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const istDay = (d: string | Date) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** Strangers' addresses are never shown on a public page. */
export const maskAddress = (a: string) => a.replace(/^(.).*(@.*)$/, "$1…$2");

const KIND: Record<string, string> = {
  condition_change: "Rule change", question: "Question", instruction_outside_rules: "Outside the rules", unauthorized: "Not authorised", other: "General",
  daily_report: "Evening report", wrap_up: "Wrap-up report", reply: "Reply", manual_action: "Urgent alert",
};

async function load(): Promise<Pilot> {
  const c = getConfig();
  const [trades, orders, ideas, versions, emails, runs, sources, events, log, cost, settings, snaps, families, live] = await Promise.all([
    sql`select t.*, to_char(t.entry_date, 'YYYY-MM-DD') as entry_day, to_char(t.hold_until, 'YYYY-MM-DD') as hold_day, n.url, n.source, n.headline, n.published_at, n.link_verified_at,
          k.event_type, k.score, k.extraction_json as e, k.score_json as sj
        from trades t join news_items n on n.id = t.news_item_id join candidates k on k.id = t.candidate_id
        where t.status in ('pending','open','closed') order by t.created_at desc limit 200`,
    sql`select o.* from orders o join trades t on t.id = o.trade_id where t.status in ('pending','open','closed') order by o.submitted_at nulls last`,
    sql`select k.id, k.created_at, k.ticker, k.score, k.decision, k.skip_reason, n.headline, n.source, n.url from candidates k join news_items n on n.id = k.news_item_id
        join runs r on r.id = k.run_id where not r.dry_run and k.skip_reason is distinct from 'same story as another report, counted once' order by k.created_at desc, k.score desc limit 250`,
    sql`select v.version, v.effective_at, v.changed_by, v.summary, v.params_json, e.subject from conditions v left join emails e on e.id = v.source_email_id order by v.version desc`,
    sql`select id, created_at, direction, from_addr, to_addr, subject, classification, action_taken, status from emails
        where classification in ('condition_change','question','instruction_outside_rules','unauthorized','other','daily_report','wrap_up','reply','manual_action') order by id desc limit 100`,
    sql`select r.id, r.job, r.slot, r.status, r.dry_run, r.forced, r.started_at, r.finished_at, r.state_json->'notes' as notes, coalesce(sum(l.cost_usd), 0)::float as cost
        from runs r left join llm_calls l on l.run_id = r.id group by r.id order by r.started_at desc limit 80`,
    sql`select source as key, alpha, beta from source_trust where alpha + beta > 4`,
    sql`select event_type as key, alpha, beta from event_type_trust where alpha + beta > 4`,
    sql`select created_at, why from trust_history order by id desc limit 40`,
    sql`select to_char(created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day, sum(cost_usd)::float as usd, count(*)::int as calls, sum(tokens_in + tokens_out)::int as tokens from llm_calls group by 1 order by 1`,
    sql`select key, value from settings where key in ('kill_switch','families_illustrative')`,
    sql`select taken_at, equity::float as equity, cash::float as cash, spy_price::float as spy from portfolio_snapshots where taken_at >= ${`${c.PILOT_START}T00:00:00Z`} order by taken_at`,
    sql`select id, name, share_pct from families order by id`,
    sql`select min(started_at) as at from runs where not dry_run`,
  ]);

  // The broker is the truth for money and holdings. If it is down, show our last records and say so.
  const now = new Date();
  const days = (n: number) => new Date(now.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  const [account, settingsAtBroker, positions, calendar, spyBars, spyNow] = await Promise.all([
    getAccount().catch((): Account | null => null), getAccountConfig().catch(() => null), getPositions().catch((): Position[] | null => null),
    getCalendar(c.PILOT_START, days(14)).then((x) => x.map((d) => d.date)).catch((): string[] => []),
    getDailyBars(["SPY"], new Date(Date.parse(c.PILOT_START) - 7 * 86_400_000).toISOString().slice(0, 10), hoursAgo(0.4)).then((b) => b.SPY ?? []).catch(() => []),
    getSnapshots(["SPY"]).then((s) => s.SPY?.latestTrade?.p ?? null).catch(() => null),
  ]);
  const lastSnap = snaps.at(-1);
  const equity = account?.equity ?? Number(lastSnap?.equity ?? START);
  const cash = account?.cash ?? Number(lastSnap?.cash ?? START);
  const held = positions ?? [];
  const spyBase = spyBars.filter((b) => b.t.slice(0, 10) < c.PILOT_START).at(-1)?.c ?? null;
  const spyPrice = spyNow ?? spyBars.at(-1)?.c ?? null;
  const spyReturn = (p: number | null) => (spyBase && p ? (p / spyBase - 1) * 100 : null);

  const trust = (t: unknown) => { const x = t as { alpha?: number; beta?: number } | undefined; return x?.alpha && x.beta ? x.alpha / (x.alpha + x.beta) : 0.5; };
  const tradeRows: TradeRow[] = trades.map((t) => ({
    id: Number(t.id), ticker: t.ticker, sector: t.sector, status: t.status, qty: Number(t.qty), positionPct: Number(t.position_pct), entryAt: iso(t.entry_at), entryDate: t.entry_day,
    entryPrice: num(t.entry_price), exitAt: iso(t.exit_at), exitPrice: num(t.exit_price), exitReason: t.exit_reason, takeProfit: Number(t.take_profit), stopLoss: Number(t.stop_loss), holdUntil: t.hold_day,
    pnl: num(t.pnl), returnPct: num(t.return_pct), excessPct: num(t.excess_return_pct), reason: t.reason, headline: t.headline, source: t.source, url: t.url,
    publishedAt: iso(t.published_at)!, linkVerifiedAt: iso(t.link_verified_at), eventType: t.event_type, score: Number(t.score), materiality: t.e.materiality, surprise: t.e.surprise, confidence: t.e.confidence,
    sourceTrust: trust(t.sj?.source_trust), eventTrust: trust(t.sj?.event_trust), version: t.conditions_version,
    detectedAt: iso(t.timeline_json?.detected), decidedAt: iso(t.timeline_json?.decided),
    orders: orders.filter((o) => o.trade_id === t.id).map((o) => ({ id: o.alpaca_order_id, role: o.role, status: o.status, qty: Number(o.qty), price: num(o.filled_avg_price), submittedAt: iso(o.submitted_at), filledAt: iso(o.filled_at) })),
  }));
  const closed = tradeRows.filter((t) => t.status === "closed");
  const current = versions[0]!;
  const rules = conditionsSchema.parse(current.params_json);
  const versionRows: RuleVersion[] = versions.map((v) => ({ version: v.version, at: iso(v.effective_at)!, by: v.changed_by === "system" ? "Pilot setup" : "Investment head", summary: v.summary, emailSubject: v.subject }));
  const runRows: RunRow[] = runs.map((r) => ({ id: r.id, at: iso(r.started_at)!, job: r.job === "intraday" ? `intraday ${r.slot}` : r.job, status: r.status, practice: r.dry_run, manual: r.forced,
    seconds: r.finished_at ? Math.round((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000) : null, costUsd: r.cost, notes: (r.notes ?? []) as string[] }));
  const liveSince = iso(live[0]?.at);
  const today = nyDate(now);

  const points: Point[] = [{ at: Date.parse(`${c.PILOT_START}T14:30:00Z`), pilot: 0, spy: 0 }];
  for (const s of snaps) points.push({ at: new Date(s.taken_at).getTime(), pilot: (s.equity / START - 1) * 100, spy: spyReturn(s.spy) });
  if (account) points.push({ at: now.getTime(), pilot: (equity / START - 1) * 100, spy: spyReturn(spyPrice) });

  const tokens = new Map(cost.map((d) => [d.day as string, d]));
  return {
    loadedAt: now.toISOString(), brokerOk: !!account && !!positions, equity, cash, positions: held, totalReturnPct: (equity / START - 1) * 100, dayPnl: account ? equity - account.last_equity : null, spyReturnPct: spyReturn(spyPrice),
    completed: closed.length, wins: closed.filter((t) => (t.pnl ?? 0) > 0).length, trades: tradeRows,
    ideas: ideas.map((k) => ({ id: Number(k.id), at: iso(k.created_at)!, ticker: k.ticker, headline: k.headline, source: k.source, url: k.url, score: Number(k.score), decision: k.decision, why: k.skip_reason ?? "Passed every rule" })),
    rules, version: current.version, versions: versionRows, latestChange: versionRows.find((v) => v.by === "Investment head") ?? null,
    emails: emails.map((e) => {
      const other = e.direction === "in" ? e.from_addr : e.to_addr;
      const head = c.AUTHORIZED_SENDERS.includes(String(other).toLowerCase()) || other === c.REPORT_TO;
      return { id: Number(e.id), at: iso(e.created_at)!, incoming: e.direction === "in", who: head ? "Investment head" : maskAddress(other), subject: e.subject, kind: KIND[e.classification] ?? "General", action: e.action_taken, status: e.status };
    }),
    runs: runRows, health: lastDue(runRows, now, liveSince, calendar), next: nextRun(now, calendar, c.PILOT_END),
    sources: trustRows(sources), events: trustRows(events), trustLog: log.map((l) => ({ at: iso(l.created_at)!, why: l.why })),
    costDays: cost.map((d) => ({ day: d.day, usd: d.usd, calls: d.calls, tokens: d.tokens })), costTotalUsd: cost.reduce((n, d) => n + d.usd, 0), costTodayUsd: tokens.get(istDay(now))?.usd ?? 0, usdInr: c.USD_INR,
    killSwitch: settings.find((s) => s.key === "kill_switch")?.value !== false,
    checks: complianceChecks({ account, marginOff: settingsAtBroker && settingsAtBroker.max_margin_multiplier === "1" && settingsAtBroker.no_shorting, positions, trades: tradeRows, rules, calendar, today, pilotEnd: c.PILOT_END }),
    points: points.sort((a, b) => a.at - b.at), pilotStart: c.PILOT_START, pilotEnd: c.PILOT_END, tradingDays: pilotDays(calendar, c.PILOT_START, c.PILOT_END), liveSince,
    families: families.map((f) => ({ id: f.id, name: f.name, sharePct: Number(f.share_pct) })), illustrative: settings.find((s) => s.key === "families_illustrative")?.value !== false,
  };
}

/** The broker's calendar, or plain weekdays if it could not be read. */
function pilotDays(calendar: readonly string[], start: string, end: string): string[] {
  if (calendar.length) return calendar.filter((d) => d >= start && d <= end);
  const out: string[] = [];
  for (let t = Date.parse(start); t <= Date.parse(end); t += 86_400_000) if (![0, 6].includes(new Date(t).getUTCDay())) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

const trustRows = (rows: Record<string, unknown>[]): TrustRow[] =>
  rows.map((r) => ({ key: String(r.key), trust: Number(r.alpha) / (Number(r.alpha) + Number(r.beta)), trades: Number(r.alpha) + Number(r.beta) - 4 })).sort((a, b) => b.trust - a.trust);

/** Measured from the broker's own figures, not from what we think we did. null means it could not be checked. */
export function complianceChecks(x: {
  account: Pick<Account, "equity" | "cash"> | null; marginOff: boolean | null; positions: Pick<Position, "symbol" | "market_value">[] | null;
  trades: Pick<TradeRow, "ticker" | "status" | "entryDate" | "linkVerifiedAt">[]; rules: Conditions; calendar: readonly string[]; today: string; pilotEnd: string;
}): Check[] {
  const { account, positions, rules } = x;
  const shares = account && positions ? positions.map((p) => ({ symbol: p.symbol, pct: ((p.market_value ?? 0) / account.equity) * 100 })).sort((a, b) => b.pct - a.pct) : null;
  const top = shares?.[0];
  const cashPct = account ? (account.cash / account.equity) * 100 : null;
  // On a weekend or holiday, count to the last trading day.
  const day = x.calendar.filter((d) => d <= x.today).at(-1);
  const held = positions?.map((p) => {
    const t = x.trades.find((k) => k.ticker === p.symbol && k.status === "open");
    return { symbol: p.symbol, days: t && day && x.calendar.includes(t.entryDate) ? tradingDaysHeld(t.entryDate, day, x.calendar) : null };
  });
  const longest = held?.reduce<{ symbol: string; days: number } | null>((a, h) => (h.days !== null && h.days > (a?.days ?? 0) ? { symbol: h.symbol, days: h.days } : a), null);
  const unlinked = x.trades.filter((t) => !t.linkVerifiedAt).length;
  const over = x.today > x.pilotEnd;
  return [
    { key: "size", label: "Largest holding", ok: shares ? (top?.pct ?? 0) <= rules.max_position_pct : null, detail: !shares ? "Broker not reachable" : top ? `${top.symbol}, limit ${rules.max_position_pct}%` : `Nothing held, limit ${rules.max_position_pct}%`,
      gauge: shares ? { value: top?.pct ?? 0, limit: rules.max_position_pct, max: Math.max(rules.max_position_pct * 1.5, (top?.pct ?? 0) * 1.1), kind: "max", unit: "%" } : undefined },
    { key: "cash", label: "Cash kept back", ok: cashPct === null ? null : cashPct >= rules.cash_floor_pct, detail: `At least ${rules.cash_floor_pct}%`,
      gauge: cashPct === null ? undefined : { value: cashPct, limit: rules.cash_floor_pct, max: 100, kind: "min", unit: "%" } },
    { key: "hold", label: "Longest held", ok: held ? (longest?.days ?? 0) <= rules.max_hold_trading_days && held.every((h) => h.days !== null) : null,
      detail: held?.some((h) => h.days === null) ? "A holding has no matching record" : `${longest ? `${longest.symbol}, limit` : "Nothing held, limit"} ${rules.max_hold_trading_days} trading days`,
      gauge: held ? { value: longest?.days ?? 0, limit: rules.max_hold_trading_days, max: rules.max_hold_trading_days + 2, kind: "max", unit: " days" } : undefined },
    { key: "links", label: "News link checked for every trade", ok: unlinked === 0, detail: x.trades.length === 0 ? "No trades yet" : unlinked ? `${unlinked} without a checked link` : `${x.trades.length} of ${x.trades.length} checked` },
    { key: "margin", label: "No borrowed money, no short selling", ok: account && x.marginOff !== null ? x.marginOff && account.cash >= 0 : null, detail: "Switched off at the broker" },
    ...(over ? [{ key: "flat", label: "Everything sold at the end", ok: positions ? positions.length === 0 : null, detail: positions?.length ? `${positions.length} still held` : "Account holds only cash" }] : []),
  ];
}

const TTL = 60_000;
let cached: { at: number; data: Pilot } | undefined;
let loading: Promise<Pilot> | undefined;
/** One load a minute, shared by every page and visitor. If a refresh fails, the last good figures stay up. */
export async function getPilot(): Promise<Pilot> {
  if (cached && Date.now() - cached.at < TTL) return cached.data;
  loading ??= load().then((data) => { cached = { at: Date.now(), data }; return data; }).finally(() => { loading = undefined; });
  try { return await loading; } catch (err) { if (cached) return cached.data; throw err; }
}
