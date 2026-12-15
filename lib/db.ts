import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { getConfig } from "./config";

let client: NeonQueryFunction<false, false> | undefined;
export const sql: NeonQueryFunction<false, false> = ((...args: Parameters<NeonQueryFunction<false, false>>) =>
  (client ??= neon(getConfig().DATABASE_URL))(...args)) as NeonQueryFunction<false, false>;
