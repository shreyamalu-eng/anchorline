import { readdir, readFile } from "node:fs/promises";
import { Pool } from "@neondatabase/serverless";
import { config } from "dotenv";
import { conditionsSchema, DEFAULT_CONDITIONS } from "../lib/conditions";

config({ path: ".env.local", quiet: true });
// Reads only DATABASE_URL so the schema can be created before every other key exists.
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is missing from .env.local");

const pool = new Pool({ connectionString: url });
const db = await pool.connect();
try {
  await db.query("create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await db.query("select name from _migrations")).rows.map((r) => r.name as string));
  for (const name of (await readdir("db/migrations")).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(name)) continue;
    await db.query("begin");
    try {
      await db.query(await readFile(`db/migrations/${name}`, "utf8"));
      await db.query("insert into _migrations (name) values ($1)", [name]);
      await db.query("commit");
    } catch (err) {
      await db.query("rollback");
      throw err;
    }
    console.log(`applied ${name}`);
  }
  // Version 1 comes from code so the database and the risk engine cannot disagree about the defaults.
  await db.query(
    "insert into conditions (version, params_json, changed_by, summary) values (1, $1, $2, $3) on conflict (version) do nothing",
    [JSON.stringify(conditionsSchema.parse(DEFAULT_CONDITIONS)), "system", "Starting rules agreed by the committee"],
  );
  console.log("migrations up to date");
} finally {
  db.release();
  await pool.end();
}
