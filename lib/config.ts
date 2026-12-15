import { z } from "zod";

export const PAPER_URL = "https://paper-api.alpaca.markets";

const required = z
  .string({ error: "missing" })
  .trim()
  .min(1, "missing")
  .refine((v) => !/[<>]|your-pilot-address|^owner\/repo$/.test(v), "still contains a placeholder");
const isoDate = required.regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD");
const positive = required.transform(Number).pipe(z.number({ error: "must be a number" }).positive());
const optional = z.string().trim().optional().transform((v) => v || undefined);

const schema = z
  .object({
    ALPACA_KEY_ID: required,
    ALPACA_SECRET_KEY: required,
    // Exact match, not a prefix: anything else could be the live-money API.
    ALPACA_BASE_URL: z.literal(PAPER_URL, { error: `must be exactly ${PAPER_URL} (paper only)` }),
    ALPACA_DATA_URL: required.pipe(z.url()),
    GEMINI_API_KEY: required,
    GEMINI_MODEL: required,
    GEMINI_PRICE_IN_PER_M: positive,
    GEMINI_PRICE_OUT_PER_M: positive,
    USD_INR: positive,
    DATABASE_URL: required.refine((v) => /^postgres(ql)?:\/\//.test(v), "must be a postgres:// URL")
      .refine((v) => v.includes("-pooler."), "must be the POOLED Neon connection string"),
    GMAIL_ADDRESS: required.pipe(z.email("must be an email address")),
    // Google displays app passwords in groups of four; accept them pasted either way.
    GMAIL_APP_PASSWORD: required.transform((v) => v.replace(/\s/g, ""))
      .pipe(z.string().length(16, "must be a 16-character app password")),
    REPORT_TO: required.pipe(z.email("must be an email address")),
    AUTHORIZED_SENDERS: required
      .transform((v) => v.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))
      .pipe(z.array(z.email("must be email addresses")).min(1)),
    SEC_USER_AGENT: required,
    PILOT_START: isoDate,
    PILOT_END: isoDate,
    // No default: going live must be a deliberate, spelled-out choice.
    DRY_RUN: z.enum(["true", "false"], { error: 'must be "true" or "false"' }).transform((v) => v === "true"),
    CRON_SECRET: optional,
    GITHUB_TOKEN: optional,
    GITHUB_REPO: optional.refine((v) => v !== "owner/repo", "still contains a placeholder"),
    DASHBOARD_URL: optional,
  })
  .refine((c) => c.PILOT_START <= c.PILOT_END, { path: ["PILOT_END"], error: "is before PILOT_START" });

export type Config = z.infer<typeof schema>;

/** Validates the environment and reports every problem at once. Never includes values in the error. */
export function parseConfig(env: Record<string, string | undefined>): Config {
  const result = schema.safeParse(env);
  if (result.success) return result.data;
  // One line per setting: a missing value would otherwise also fail every format check.
  const first = result.error.issues.filter((i, n, all) => all.findIndex((j) => j.path[0] === i.path[0]) === n);
  const lines = first.map((i) => `  - ${i.path.join(".")}: ${i.message}`);
  throw new Error(`Invalid configuration:\n${lines.join("\n")}`);
}

/**
 * The public dashboard only reads, so its server is never given the mail or AI keys. These stand in for them, and
 * DRY_RUN is forced on, which makes every buy and sell function refuse to run there.
 */
const DASHBOARD_STAND_INS = {
  GEMINI_API_KEY: "not-on-dashboard", GEMINI_MODEL: "not-on-dashboard", GEMINI_PRICE_IN_PER_M: "1", GEMINI_PRICE_OUT_PER_M: "1",
  GMAIL_ADDRESS: "not-on-dashboard@example.com", GMAIL_APP_PASSWORD: "x".repeat(16), SEC_USER_AGENT: "not-on-dashboard", DRY_RUN: "true",
};

let cached: Config | undefined;
export const getConfig = (): Config =>
  (cached ??= parseConfig(process.env.DASHBOARD_ONLY === "true" ? { ...process.env, ...DASHBOARD_STAND_INS } : process.env));
