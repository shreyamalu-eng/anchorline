import { simpleParser } from "mailparser";
import { conditionsSchema } from "../conditions";
import { getConfig } from "../config";
import { sql } from "../db";
import { withInbox } from "../email/mailbox";
import { isPilotMail, ownWords, senderVerified, type IncomingMail } from "../inbox/filter";
import { applyReading, readEmail, refusedRequests, type Reading } from "../inbox/interpret";
import { render, replyToKarthik, replyToOutsider, type Reply } from "../inbox/reply";
import { trustValue } from "../learning/trust";
import { listedStocks } from "../pipeline/collect";
import { getAccount, getActiveAssets, getPositions } from "../tools/alpaca";
import { ist, longDate } from "../time";
import { spyReturnPct, START_EQUITY } from "./entries";
import { flushReplies } from "./notify";
import type { RunState } from "./state";

const MAX_AUTO_REPLIES_PER_SENDER = 3; // a day, so two automatic systems can never argue forever

/** Turns a raw message into the few fields we use. Exported for tests. */
export async function parseMail(raw: Buffer | string, uid = 0): Promise<IncomingMail> {
  const p = await simpleParser(raw, { skipImageLinks: true, skipHtmlToText: false });
  const line = (key: string) => p.headerLines.filter((h) => h.key === key).map((h) => h.line.slice(h.line.indexOf(":") + 1).trim());
  const sender = p.from?.value[0];
  const from = (sender?.address ?? "").toLowerCase();
  const refs = [p.inReplyTo, ...(Array.isArray(p.references) ? p.references : [p.references])].filter((x): x is string => !!x);
  return {
    messageId: p.messageId ?? `<no-id-${uid}@inbox>`, from, fromName: sender?.name ?? "", subject: (p.subject ?? "(no subject)").slice(0, 300), text: ownWords(p.text ?? ""),
    references: [...new Set(refs)], authResults: line("authentication-results"),
    automatic: line("list-unsubscribe").length > 0 || line("list-id").length > 0 || /bulk|list|junk/i.test(line("precedence")[0] ?? "")
      || !/^(no)?$/i.test(line("auto-submitted")[0] ?? "") || /^(no-?reply|mailer-daemon|postmaster|notifications?)@/i.test(from),
  };
}

/** Pilot mail since the pilot began that we have not handled. Everything else is dropped here, in memory. */
async function newMail(): Promise<{ uid: number; mail: IncomingMail }[]> {
  const c = getConfig();
  const known = await sql`select message_id, direction, status from emails where message_id is not null`;
  const done = new Set(known.filter((r) => r.direction === "in" && r.status === "processed").map((r) => r.message_id as string));
  const ours = new Set(known.filter((r) => r.direction === "out").map((r) => r.message_id as string));
  return withInbox(async (client) => {
    const uids = (await client.search({ since: new Date(`${c.PILOT_START}T00:00:00Z`) }, { uid: true })) || [];
    const out: { uid: number; mail: IncomingMail }[] = [];
    if (!uids.length) return out;
    // Not filtered by "unread": the owner may have opened Karthik's email first.
    for await (const m of client.fetch(uids, { source: { maxLength: 300_000 }, envelope: true }, { uid: true })) {
      if (!m.source || (m.envelope?.messageId && done.has(m.envelope.messageId))) continue;
      const mail = await parseMail(m.source, m.uid);
      if (done.has(mail.messageId) || (mail.from === c.GMAIL_ADDRESS.toLowerCase() && !c.AUTHORIZED_SENDERS.includes(mail.from))) continue;
      if (isPilotMail(mail, c.AUTHORIZED_SENDERS, ours)) out.push({ uid: m.uid, mail });
    }
    return out.sort((a, b) => a.uid - b.uid); // oldest first, so a later instruction wins
  });
}

/** Answers built only from the broker and our records. The AI picks the topics; it writes none of this. */
async function answers(r: Reading): Promise<string[]> {
  const c = getConfig();
  const topics = new Set(r.questions);
  const out: string[] = [];
  const pct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
  if (topics.has("performance") || topics.has("positions")) {
    const [a, positions, spy] = await Promise.all([getAccount(), getPositions(), spyReturnPct(c.PILOT_START).catch(() => null)]);
    if (topics.has("performance")) {
      out.push(`The portfolio is worth $${a.equity.toLocaleString("en-US", { maximumFractionDigits: 2 })}, a return of ${pct((a.equity / START_EQUITY - 1) * 100)} since the start. ${spy === null ? "The S&P 500 figure is not available right now." : `The S&P 500 (SPY) returned ${pct(spy)} over the same period.`}`);
    }
    if (topics.has("positions")) {
      out.push(positions.length ? `Stocks held (${positions.length}): ${positions.map((p) => `${p.symbol} ${(((p.market_value ?? 0) / a.equity) * 100).toFixed(1)}%`).join(", ")}. Cash is ${((a.cash / a.equity) * 100).toFixed(1)}%.` : "No stocks are held at the moment; the portfolio is all cash.");
    }
  }
  if (topics.has("completed_trades")) {
    const [n] = await sql`select count(*) filter (where status = 'closed')::int as closed, count(*) filter (where status = 'closed' and pnl > 0)::int as won from trades`;
    out.push(`${n!.closed} of 20 trades are completed${n!.closed ? `; ${n!.won} made money` : ""}.`);
  }
  if (topics.has("reason_for_trade")) {
    const wanted = r.question_tickers.map((t) => t.toUpperCase());
    const rows = await sql`select ticker, reason from trades where status in ('open','closed','pending') and (${wanted.length === 0} or ticker = any(${wanted})) order by id desc limit 3`;
    for (const t of rows) out.push(String(t.reason).split("\n\n").slice(0, 2).join(" ").replace(/\n/g, " "));
    for (const t of wanted.filter((w) => !rows.some((x) => x.ticker === w))) out.push(`The pilot has not traded ${t.replace(/[^A-Z0-9.]/g, "").slice(0, 10)}.`);
  }
  if (topics.has("rules")) {
    const [k] = await sql`select version, params_json from conditions order by version desc limit 1`;
    const p = conditionsSchema.parse(k!.params_json);
    out.push(`Rules version ${k!.version}: at most ${p.max_position_pct}% in one stock, at least ${p.cash_floor_pct}% cash, sold within ${p.max_hold_trading_days} trading days, target +${p.tp_pct}%, stop-loss -${p.sl_pct}%${p.trading_paused ? ", new purchases paused" : ""}.`);
  }
  if (topics.has("cost")) {
    const [k] = await sql`select coalesce(sum(cost_usd), 0)::float as total, coalesce(sum(cost_usd) filter (where created_at > now() - interval '24 hours'), 0)::float as day from llm_calls`;
    out.push(`AI cost: $${k!.day.toFixed(2)} in the last 24 hours and $${k!.total.toFixed(2)} (₹${(k!.total * c.USD_INR).toFixed(0)}) in total. Hosting is free.`);
  }
  if (topics.has("learning")) {
    const rows = await sql`select source, alpha, beta from source_trust where alpha + beta > 4 order by alpha / (alpha + beta) desc limit 6`;
    out.push(rows.length ? `Trust in each source (0.50 is neutral): ${rows.map((t) => `${t.source} ${trustValue({ alpha: Number(t.alpha), beta: Number(t.beta) }).toFixed(2)}`).join(", ")}.` : "No trade has closed yet, so every news source still has neutral trust (0.50).");
  }
  if (topics.has("schedule")) out.push(`Each trading day: report and first trades at about 19:00 IST, checks at about 21:30 and 23:30, sales at about 01:45. The pilot ends with everything sold by the close on ${longDate(c.PILOT_END)}.`);
  if (out.length && c.DASHBOARD_URL) out.push(`Full details: ${c.DASHBOARD_URL}/karthik`);
  return out;
}

export interface Handled { classification: string; reply: Reply; next: RunState["conditions"] | null }

/** Works out what one email changes and what we say back. Reads only; saving is the caller's job. */
export async function handle(s: RunState, mail: IncomingMail, isListed: (t: string) => boolean): Promise<Handled> {
  const c = getConfig();
  if (!c.AUTHORIZED_SENDERS.includes(mail.from) || !senderVerified(mail)) return { classification: "unauthorized", reply: replyToOutsider(), next: null };
  const r = await readEmail(mail, (u, ok) => {
    s.llmCalls++;
    s.costUsd += u.costUsd;
    void sql`insert into llm_calls (run_id, purpose, model, tokens_in, tokens_out, cost_usd, latency_ms, ok)
      values (${s.runId}, 'email', ${u.model}, ${u.tokensIn}, ${u.tokensOut}, ${u.costUsd}, ${u.latencyMs}, ${ok})`.catch(() => undefined);
  });
  const whole = `${mail.subject}\n${mail.text}`;
  const outcome = applyReading(s.conditions, r, whole, isListed);
  const changed = JSON.stringify(outcome.next) !== JSON.stringify(s.conditions);
  const refused = refusedRequests(r, whole);
  const answered = r.questions.length ? await answers(r) : [];
  const before = s.conditions;
  const reply = replyToKarthik({
    outcome, changed, version: s.conditionsVersion + (changed ? 1 : 0), time: ist(new Date()), refused, answers: answered,
    needsPerson: r.questions.includes("other") || (r.intent === "question" && answered.length === 0),
    capReduced: outcome.next.max_position_pct < before.max_position_pct, holdReduced: outcome.next.max_hold_trading_days < before.max_hold_trading_days,
  });
  // Code, not the model, names the outcome.
  const classification = changed || outcome.applied.length || outcome.notApplied.length ? "condition_change" : refused.length ? "instruction_outside_rules" : r.questions.length ? "question" : "other";
  return { classification, reply, next: changed ? outcome.next : null };
}

/**
 * Reads new pilot mail, applies Karthik's valid rule changes at once, and replies in the same thread. A failure
 * leaves the email for the next run and never stops this one. In practice mode nothing is saved or sent.
 */
export async function handleInbox(s: RunState): Promise<void> {
  let mails: Awaited<ReturnType<typeof newMail>>;
  try {
    if (!s.dryRun) await flushReplies(s);
    mails = await newMail();
  } catch (err) {
    s.errors.push(`inbox: ${(err as Error).message}`);
    s.notes.push("The mailbox could not be read this run, so any new emails will be handled next time.");
    return;
  }
  if (!mails.length) return;
  const listed = listedStocks(await getActiveAssets());

  for (const { uid, mail } of mails) {
    try {
      const h = await handle(s, mail, (t) => listed.has(t));
      if (s.dryRun) { s.actions.push(`Would handle an email as "${h.classification}": ${h.reply.summary}`); continue; }
      await save(s, mail, h);
      await withInbox((client) => client.messageFlagsAdd([uid], ["\\Seen"], { uid: true }), { readOnly: false }).catch(() => undefined);
    } catch (err) {
      s.errors.push(`inbox: ${(err as Error).message}`);
      s.notes.push("One email could not be handled and will be tried again next run.");
      if (mail.from && getConfig().AUTHORIZED_SENDERS.includes(mail.from)) break; // keep Karthik's emails in order
    }
  }
  if (!s.dryRun) await flushReplies(s);
}

/** Rule change, log entry and queued reply are saved together, so a crash can never leave one without the others. */
export async function save(s: RunState, mail: IncomingMail, h: Handled): Promise<void> {
  const version = s.conditionsVersion + 1;
  const [recent] = await sql`select count(*)::int as n from emails where direction = 'out' and classification = 'reply' and to_addr = ${mail.from} and created_at > now() - interval '24 hours'`;
  const mayReply = h.classification !== "unauthorized" || recent!.n < MAX_AUTO_REPLIES_PER_SENDER;
  const { text, html } = render(h.reply);
  const subject = /^re:/i.test(mail.subject) ? mail.subject : `Re: ${mail.subject}`;
  await sql.transaction([
    sql`insert into emails (direction, message_id, in_reply_to, from_addr, to_addr, subject, body, authenticated, classification, action_taken, status, run_id)
      values ('in', ${mail.messageId}, ${mail.references[0] ?? null}, ${mail.from}, ${getConfig().GMAIL_ADDRESS}, ${mail.subject}, ${mail.text}, ${h.classification !== "unauthorized"},
        ${h.classification}, ${h.reply.summary}, 'processed', ${s.runId})`,
    ...(h.next ? [
      sql`insert into conditions (version, params_json, source_email_id, changed_by, summary)
        values (${version}, ${JSON.stringify(h.next)}, (select id from emails where message_id = ${mail.messageId}), ${mail.from}, ${h.reply.summary})`,
      sql`update runs set conditions_version = ${version} where id = ${s.runId}`] : []),
    ...(mayReply ? [sql`insert into emails (direction, in_reply_to, from_addr, to_addr, subject, body, html, classification, status, run_id)
      values ('out', ${mail.messageId}, ${getConfig().GMAIL_ADDRESS}, ${mail.from}, ${subject}, ${text}, ${html}, 'reply', 'queued', ${s.runId})`] : []),
  ]);
  if (h.next) { s.conditions = h.next; s.conditionsVersion = version; }
  s.actions.push(`Email from ${h.classification === "unauthorized" ? "an address that is not authorised" : "the investment head"}: ${h.reply.summary}`);
}
