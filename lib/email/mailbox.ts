import { ImapFlow } from "imapflow";
import { createTransport } from "nodemailer";
import { getConfig } from "../config";
import { ApiError, withRetry } from "../tools/retry";

export interface OutgoingEmail { to: string; subject: string; html: string; text: string; inReplyTo?: string; references?: string[]; headers?: Record<string, string> }

/**
 * Sends one email from the pilot address. Use for reports, replies and alerts. Not for anything a third party
 * asked us to forward. Returns the Message-ID for threading. Throws ApiError after three retries.
 */
export async function sendEmail(m: OutgoingEmail): Promise<string> {
  const c = getConfig();
  const transport = createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: c.GMAIL_ADDRESS, pass: c.GMAIL_APP_PASSWORD } });
  try {
    return await withRetry(async () => {
      try {
        const info = await transport.sendMail({ from: { name: "Anchorline Pilot", address: c.GMAIL_ADDRESS }, ...m });
        return info.messageId;
      } catch (err) {
        // SMTP 5xx means rejected for good; anything else may pass on a second try.
        const code = (err as { responseCode?: number }).responseCode;
        throw new ApiError("smtp.send", code && code >= 500 ? 400 : null, `send failed${code ? ` (SMTP ${code})` : ""}`);
      }
    }, { retries: 3 });
  } finally {
    transport.close();
  }
}

/** Opens the inbox, runs `fn`, always logs out. Read-only unless asked, so nothing is marked read by accident. */
export async function withInbox<T>(fn: (client: ImapFlow) => Promise<T>, { readOnly = true } = {}): Promise<T> {
  const c = getConfig();
  const client = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user: c.GMAIL_ADDRESS, pass: c.GMAIL_APP_PASSWORD }, logger: false });
  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX", { readOnly });
    try { return await fn(client); } finally { lock.release(); }
  } finally {
    await client.logout().catch(() => undefined);
  }
}
