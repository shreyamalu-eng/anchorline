import { config } from "dotenv";
import { sql } from "../lib/db";

/** Usage: pnpm tsx scripts/kill-switch.ts on|off. "on" stops every new trade from the next run; exits still happen. */
config({ path: ".env.local", quiet: true });
const want = process.argv[2];
if (want !== "on" && want !== "off") throw new Error("say on or off");
await sql`insert into settings (key, value) values ('kill_switch', ${JSON.stringify(want === "on")}::jsonb)
  on conflict (key) do update set value = excluded.value, updated_at = now()`;
console.log(`kill switch is ${want}`);
