import { config } from "dotenv";
import { parseConfig } from "../lib/config";

config({ path: ".env.local", quiet: true });
try {
  const c = parseConfig(process.env);
  console.log(`Config OK. Pilot ${c.PILOT_START} to ${c.PILOT_END}, DRY_RUN=${c.DRY_RUN}, model ${c.GEMINI_MODEL}.`);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
