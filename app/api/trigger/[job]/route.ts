import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Backup starter for when GitHub's own timer is late. It only asks GitHub to start a job; it cannot trade. The job's
 * own lock makes a second start harmless, and the caller cannot pass `force`.
 */
const JOBS = ["premarket", "intraday", "preclose", "postclose", "inbox"];
const digest = (s: string) => createHash("sha256").update(s).digest();

export async function POST(req: Request, { params }: { params: Promise<{ job: string }> }) {
  const { CRON_SECRET, GITHUB_TOKEN, GITHUB_REPO } = process.env;
  if (!CRON_SECRET || !GITHUB_TOKEN || !GITHUB_REPO) return Response.json({ error: "backup trigger is not set up" }, { status: 503 });
  if (!timingSafeEqual(digest(req.headers.get("authorization") ?? ""), digest(`Bearer ${CRON_SECRET}`))) return Response.json({ error: "not authorised" }, { status: 401 });
  const { job } = await params;
  if (!JOBS.includes(job)) return Response.json({ error: "unknown job" }, { status: 404 });
  const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/pilot.yml/dispatches`, {
    method: "POST", signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "anchorline-pilot" },
    body: JSON.stringify({ ref: "main", inputs: { job } }),
  }).catch(() => null);
  if (!res?.ok) {
    console.error(`backup trigger for ${job}: GitHub answered ${res?.status ?? "nothing"}`);
    return Response.json({ error: "GitHub did not accept the request" }, { status: 502 });
  }
  return Response.json({ started: job }, { status: 202 });
}

/**
 * Vercel's own timers (vercel.json) call with GET and send the same secret. They may start any time within the hour,
 * which is fine for reading mail but not for trading, so this door opens for the inbox only.
 */
export async function GET(req: Request, ctx: { params: Promise<{ job: string }> }) {
  if ((await ctx.params).job !== "inbox") return Response.json({ error: "use POST" }, { status: 405 });
  return POST(req, ctx);
}
