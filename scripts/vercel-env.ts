/**
 * Writes .env.vercel.local: only the settings the public dashboard needs, ready for Vercel's "Import .env" button.
 * The mail password and AI key are left out on purpose. The file is git-ignored; delete it after importing.
 */
import { config } from "dotenv";
import { writeFileSync } from "node:fs";

config({ path: ".env.local", quiet: true });
const NEEDED = ["DATABASE_URL", "ALPACA_KEY_ID", "ALPACA_SECRET_KEY", "ALPACA_BASE_URL", "ALPACA_DATA_URL", "USD_INR", "REPORT_TO", "AUTHORIZED_SENDERS", "PILOT_START", "PILOT_END"];
const BACKUP_TRIGGER = ["CRON_SECRET", "GITHUB_TOKEN", "GITHUB_REPO"];

const missing = NEEDED.filter((k) => !process.env[k]?.trim());
if (missing.length) {
  console.error(`Missing from .env.local: ${missing.join(", ")}`);
  process.exit(1);
}
const names = [...NEEDED, ...BACKUP_TRIGGER.filter((k) => process.env[k]?.trim())];
writeFileSync(".env.vercel.local", ["DASHBOARD_ONLY=true", ...names.map((k) => `${k}=${JSON.stringify(process.env[k]!.trim())}`)].join("\n") + "\n");
console.log(`Wrote .env.vercel.local with: DASHBOARD_ONLY, ${names.join(", ")}`);
