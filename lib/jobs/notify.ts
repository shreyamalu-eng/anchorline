import { getConfig } from "../config";
import { sql } from "../db";
import { sendEmail, type OutgoingEmail } from "../email/mailbox";
import type { RunState } from "./state";

/** Sends and records one email. A failure is recorded too, so the next run can resend it. */
export async function sendAndLog(runId: string | null, kind: string, m: OutgoingEmail): Promise<void> {
  const log = (status: "sent" | "failed", id: string | null) => sql`
    insert into emails (direction, message_id, in_reply_to, from_addr, to_addr, subject, body, html, classification, status, run_id)
    values ('out', ${id}, ${m.inReplyTo ?? null}, ${getConfig().GMAIL_ADDRESS}, ${m.to}, ${m.subject}, ${m.text}, ${m.html}, ${kind}, ${status}, ${runId})`;
  let id: string;
  try {
    id = await sendEmail(m);
  } catch (err) {
    await log("failed", null);
    throw err;
  }
  await log("sent", id);
}

/** Retries reports that could not be sent in the last day. */
export async function resendFailed(s: RunState): Promise<void> {
  const rows = await sql`select id, to_addr, subject, body, html from emails where direction = 'out' and status = 'failed' and html is not null
    and classification in ('daily_report','wrap_up') and created_at > now() - interval '24 hours'`;
  for (const r of rows) {
    try {
      const id = await sendEmail({ to: r.to_addr, subject: r.subject, text: r.body, html: r.html });
      await sql`update emails set status = 'sent', message_id = ${id} where id = ${r.id}`;
    } catch (err) {
      s.errors.push((err as Error).message);
    }
  }
}

/** Sends replies that are waiting, in the sender's thread. Run before and after handling mail, so a crash only delays one. */
export async function flushReplies(s: RunState): Promise<void> {
  const rows = await sql`select id, to_addr, subject, body, html, in_reply_to from emails
    where direction = 'out' and classification = 'reply' and status in ('queued','failed') and created_at > now() - interval '24 hours' order by id`;
  for (const r of rows) {
    try {
      const id = await sendEmail({ to: r.to_addr, subject: r.subject, text: r.body, html: r.html, inReplyTo: r.in_reply_to, references: [r.in_reply_to], headers: { "Auto-Submitted": "auto-replied" } });
      await sql`update emails set status = 'sent', message_id = ${id} where id = ${r.id}`;
    } catch (err) {
      await sql`update emails set status = 'failed' where id = ${r.id}`;
      s.errors.push((err as Error).message);
    }
  }
}

const paragraph = (lines: string[]) => lines.map((l) => `<p>${l.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`).join("");

/** Karthik is told at once only when a person must act. Technical failures go to the operator. */
export async function sendAlerts(s: RunState, error: string | null): Promise<void> {
  const c = getConfig();
  if (s.urgent.length > 0) {
    const lines = ["The pilot could not complete a sale by itself.", ...s.urgent, "Everything else continues as normal."];
    await sendAndLog(s.runId, "manual_action", { to: c.REPORT_TO, subject: "Anchorline pilot — manual action needed", text: lines.join("\n\n"), html: paragraph(lines) });
  }
  // An email nobody answered is invisible otherwise: the run itself still counts as a success.
  if (error || s.urgent.length > 0 || s.errors.some((e) => e.startsWith("inbox:"))) {
    const lines = [`Job: ${s.job} (${s.today})`, `Run: ${s.runId}`, `Error: ${error ?? s.errors.join("; ")}`];
    await sendAndLog(s.runId, "operator_alert", { to: c.GMAIL_ADDRESS, subject: `Anchorline pilot — ${s.job} run failed`, text: lines.join("\n"), html: paragraph(lines) });
  }
}
