import { expect, it, vi } from "vitest";

const { query, transaction } = vi.hoisted(() => {
  const transaction = vi.fn(async (_queries: unknown) => ["saved"]);
  return { transaction, query: Object.assign(vi.fn(async () => ["row"]), { transaction }) };
});
vi.mock("@neondatabase/serverless", () => ({ neon: () => query }));
vi.mock("../lib/config", () => ({ getConfig: () => ({ DATABASE_URL: "postgres://test" }) }));

// Other tests replace lib/db, so only this one notices if the real one cannot save several changes together.
it("passes both queries and transactions to the real client", async () => {
  const { sql } = await import("../lib/db");
  expect(await sql`select 1`).toEqual(["row"]);
  const q = sql`select 2`;
  expect(await sql.transaction([q])).toEqual(["saved"]);
  expect(transaction).toHaveBeenCalledWith([q]);
});
