import { describe, expect, it } from "vitest";
import { parseConfig } from "../lib/config";

const env = {
  ALPACA_KEY_ID: "k", ALPACA_SECRET_KEY: "s3cret-value", ALPACA_BASE_URL: "https://paper-api.alpaca.markets",
  ALPACA_DATA_URL: "https://data.alpaca.markets", GEMINI_API_KEY: "g", GEMINI_MODEL: "m", GEMINI_PRICE_IN_PER_M: "0.75",
  GEMINI_PRICE_OUT_PER_M: "3.75", USD_INR: "85", DATABASE_URL: "postgresql://u:p@ep-x-pooler.example.test/db",
  GMAIL_ADDRESS: "pilot@example.test", GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop", REPORT_TO: "k@example.test",
  AUTHORIZED_SENDERS: "K@example.test", SEC_USER_AGENT: "Pilot pilot@example.test", PILOT_START: "2026-12-14",
  PILOT_END: "2026-12-18", DRY_RUN: "true",
};

describe("config", () => {
  it("parses and normalises", () =>
    expect(parseConfig(env)).toMatchObject({ DRY_RUN: true, GMAIL_APP_PASSWORD: "abcdefghijklmnop", AUTHORIZED_SENDERS: ["k@example.test"] }));
  it.each(["https://api.alpaca.markets", "https://paper-api.alpaca.markets.evil.test", "http://paper-api.alpaca.markets"])(
    "refuses non-paper URL %s", (url) => expect(() => parseConfig({ ...env, ALPACA_BASE_URL: url })).toThrow(/paper only/));
  it("requires DRY_RUN to be spelled out", () => {
    expect(() => parseConfig({ ...env, DRY_RUN: undefined })).toThrow(/DRY_RUN/);
    expect(() => parseConfig({ ...env, DRY_RUN: "FALSE" })).toThrow(/DRY_RUN/);
  });
  it("lists every problem and never prints values", () => {
    try {
      parseConfig({ ...env, GEMINI_API_KEY: "", PILOT_END: "soon", SEC_USER_AGENT: "Pilot your-pilot-address@gmail.com" });
      expect.unreachable();
    } catch (e) {
      const m = (e as Error).message;
      expect(m).toMatch(/GEMINI_API_KEY[\s\S]*SEC_USER_AGENT[\s\S]*PILOT_END/);
      expect(m).not.toContain("s3cret-value");
    }
  });
});
