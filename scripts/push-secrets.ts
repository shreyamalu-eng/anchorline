import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parse } from "dotenv";
import { parseConfig } from "../lib/config";

/**
 * Copies the settings the scheduled jobs need from .env.local to this repository's encrypted Actions secrets.
 * Values go through stdin, so they never appear on screen or in the process list. DRY_RUN is left out on
 * purpose: going live is a separate, visible step.
 */
const NAMES = ["ALPACA_KEY_ID", "ALPACA_SECRET_KEY", "GEMINI_API_KEY", "GEMINI_MODEL", "GEMINI_PRICE_IN_PER_M", "GEMINI_PRICE_OUT_PER_M", "USD_INR",
  "DATABASE_URL", "GMAIL_ADDRESS", "GMAIL_APP_PASSWORD", "REPORT_TO", "AUTHORIZED_SENDERS", "SEC_USER_AGENT", "PILOT_START", "PILOT_END", "DASHBOARD_URL"];

const env = parse(readFileSync(".env.local"));
const { GITHUB_REPO } = parseConfig(env);
if (!GITHUB_REPO) throw new Error("GITHUB_REPO is missing from .env.local");
for (const name of NAMES) {
  if (!env[name]) { console.log(`skipped ${name} (empty)`); continue; }
  const r = spawnSync("gh", ["secret", "set", name, "--repo", GITHUB_REPO], { input: env[name], stdio: ["pipe", "ignore", "inherit"] });
  if (r.status !== 0) throw new Error(`could not set ${name}`);
  console.log(`set ${name}`);
}
