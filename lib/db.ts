import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { getConfig } from "./config";

type Sql = NeonQueryFunction<false, false>;
let client: Sql | undefined;
const connect = () => (client ??= neon(getConfig().DATABASE_URL));

/**
 * Connects on first use, so importing this file never needs the settings. Anything used besides plain queries must
 * be passed on here: the type has no cast, so a missing one would not compile.
 */
export const sql: Pick<Sql, "transaction"> & ((...args: Parameters<Sql>) => ReturnType<Sql>) = Object.assign(
  (...args: Parameters<Sql>) => connect()(...args),
  { transaction: ((...args: Parameters<Sql["transaction"]>) => connect().transaction(...args)) as Sql["transaction"] },
);
