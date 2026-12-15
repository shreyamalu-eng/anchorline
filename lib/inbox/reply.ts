import type { Outcome } from "./interpret";

/** A reply is a list of titled blocks, so the plain-text and HTML versions always say the same thing. */
export interface Reply { blocks: { title?: string; lines: string[] }[]; /** One line for the log, the report and the dashboard. */ summary: string }

const FOOTER = "Paper trading only. Not investment advice. This reply was written automatically by the pilot system.";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const linkify = (s: string) => esc(s).replace(/https?:\/\/[^\s<]+[^\s<.,)]/g, (u) => `<a href="${u}" style="color:#0f5a75">${u}</a>`);

export function render(r: Reply): { text: string; html: string } {
  const text = [...r.blocks.flatMap((b) => [...(b.title ? [b.title] : []), ...b.lines.map((l) => (b.title ? `- ${l}` : l)), ""]), "Anchorline pilot system", FOOTER].join("\n");
  const html = `<!doctype html><html lang="en"><body style="margin:0;font-family:Inter,Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.5;color:#1c2733"><div style="max-width:600px;padding:12px">
${r.blocks.map((b) => (b.title ? `<p style="margin:16px 0 4px;font-weight:600">${esc(b.title)}</p>\n<ul style="margin:0;padding-left:20px">${b.lines.map((l) => `<li style="margin:0 0 6px">${linkify(l)}</li>`).join("")}</ul>` : b.lines.map((l) => `<p style="margin:0 0 12px">${linkify(l)}</p>`).join("\n"))).join("\n")}
<p style="margin:20px 0 0">Anchorline pilot system</p><p style="margin:8px 0 0;font-size:12px;color:#566473">${FOOTER}</p></div></body></html>`;
  return { text, html };
}

export interface AuthorisedInput {
  outcome: Outcome;
  changed: boolean;
  version: number;
  time: string;
  refused: string[];
  answers: string[];
  /** A question or message the system cannot deal with by itself. */
  needsPerson: boolean;
  capReduced: boolean;
  holdReduced: boolean;
}

export function replyToKarthik(i: AuthorisedInput): Reply {
  const { outcome: o } = i;
  const opening = i.changed ? `Understood. These rules apply from ${i.time} (rules version ${i.version}).`
    : o.applied.length ? `Those rules are already in force, so nothing changed (rules version ${i.version}).`
    : o.notApplied.length || i.refused.length ? `Thank you for your email. I have not changed any rules (still version ${i.version}).`
    : i.answers.length ? "Here are the latest figures." : "Thank you for your email. Nothing in it needed a change, so the pilot continues as before.";
  const next = [
    ...(i.changed && i.capReduced ? ["Stocks already held above the new limit are cut back during market hours, at the next intraday or pre-close run."] : []),
    ...(i.changed && i.holdReduced ? ["Stocks already held for the new limit or longer are sold at the next pre-close run, or sooner if overdue."] : []),
    ...(i.changed && o.unclear ? ["If I read this too cautiously, reply with the exact figures and I will update it."] : []),
  ];
  return {
    blocks: [
      { lines: [opening] },
      ...(o.applied.length && i.changed ? [{ title: "Changed", lines: o.applied }] : []),
      ...(next.length ? [{ title: "What happens next", lines: next }] : []),
      ...(o.notApplied.length ? [{ title: "Not applied", lines: o.notApplied }] : []),
      ...(i.refused.length ? [{ title: "Not something I can do by email", lines: [...i.refused.map((x) => `"${x}"`),
        "The system only buys on checked news, sells by the agreed limits, and its safety settings cannot be changed by email."] }] : []),
      ...(i.answers.length ? [{ title: "Your questions", lines: i.answers }] : []),
      ...(i.needsPerson ? [{ lines: ["I cannot answer all of this automatically. It is flagged for the person running the pilot."] }] : []),
    ],
    summary: [
      i.changed ? `Rules version ${i.version}: ${o.applied.join(" ")}` : "No rule change.",
      ...(o.notApplied.length ? [`Not applied: ${o.notApplied.join(" ")}`] : []),
      ...(i.refused.length ? [`Declined ${i.refused.length} request${i.refused.length === 1 ? "" : "s"} outside the rules.`] : []),
      ...(i.answers.length ? ["Answered a question."] : []),
    ].join(" "),
  };
}

export const replyToOutsider = (): Reply => ({
  blocks: [{ lines: [
    "Thank you for your email. I have not acted on it.",
    "Changes to the pilot's rules are accepted only from the investment head's authorised address. This message did not come from that address, or its sender could not be confirmed.",
    "The committee's rules still apply: no single stock above the agreed limit, and every trade must be backed by a checked news story.",
    "If you would like a change, please ask the investment head to send it.",
  ] }],
  summary: "Not from the authorised address, so nothing was changed. Sent a polite reply.",
});
