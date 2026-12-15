/**
 * Decides, in code, whose mail we may act on and which mail is ours to touch at all. The inbox is a personal
 * one, so anything not clearly about the pilot is never saved, answered, marked read or sent to the AI reader.
 */

export interface IncomingMail {
  messageId: string;
  from: string;
  fromName: string;
  subject: string;
  /** The sender's own words: quoted history removed. */
  text: string;
  references: string[];
  /** Raw Authentication-Results values, topmost first. */
  authResults: string[];
  /** Newsletter, auto-reply or bounce. */
  automatic: boolean;
}

const domainOf = (address: string) => address.slice(address.lastIndexOf("@") + 1).toLowerCase();

/**
 * True when Gmail itself confirmed the message came from the From domain. Only the topmost header counts:
 * Gmail adds its own above whatever the sender wrote, so a forged one further down is ignored.
 */
export function senderVerified(m: Pick<IncomingMail, "from" | "authResults">): boolean {
  // Quoted strings and comments can hold text the sender chose, so they are removed before reading the verdicts.
  const [issuer, ...verdicts] = (m.authResults[0] ?? "").replace(/\s+/g, " ").replace(/"[^"]*"/g, "").replace(/\([^()]*\)/g, "").split(";").map((x) => x.trim());
  if (issuer !== "mx.google.com" || verdicts.some((v) => /^dmarc=fail\b/i.test(v))) return false;
  const domain = domainOf(m.from);
  return verdicts.some((v) => {
    const signedBy = /^dkim=pass\b.*\bheader\.[id]=(\S+)/i.exec(v)?.[1] ?? /^spf=pass\b.*\bsmtp\.mailfrom=(\S+)/i.exec(v)?.[1];
    return !!signedBy && domainOf(signedBy) === domain;
  });
}

const NAMES_US = /anchorline/i;
const NAMES_PEOPLE = /\b(karthik|anand)\b/i;
const ABOUT_TRADING = /\b(portfolio|trad(e|es|ing)|invest\w*|stocks?|shares?|pilot|buy|sell)\b/i;

/** Authorised sender, a reply to one of our emails, or text that names the firm or its people and trading. */
export function isPilotMail(m: IncomingMail, authorised: readonly string[], ourMessageIds: ReadonlySet<string>): boolean {
  if (m.automatic) return false;
  if (authorised.includes(m.from.toLowerCase()) || m.references.some((r) => ourMessageIds.has(r))) return true;
  const all = `${m.fromName}\n${m.subject}\n${m.text}`;
  return NAMES_US.test(all) || (NAMES_PEOPLE.test(all) && ABOUT_TRADING.test(all));
}

/** Drops the quoted history below a reply, so our own report's numbers are never read as new instructions. */
export function ownWords(text: string): string {
  const cut = text.replace(/\r\n/g, "\n").search(/^(On\b[^\n]*(\n[^\n]*)?\bwrote:\s*$|-{2,} ?(Original|Forwarded) message ?-{2,}|From: .*\n(Sent|Date|To): )/im);
  const own = cut >= 0 ? text.replace(/\r\n/g, "\n").slice(0, cut) : text;
  return own.split("\n").filter((l) => !l.startsWith(">")).join("\n").trim().slice(0, 4000);
}
