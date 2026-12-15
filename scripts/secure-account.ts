import { config } from "dotenv";
import { enforceCashOnlyAccount, getAccount } from "../lib/tools/alpaca";

/** Turns off margin and shorting on the paper account, then proves it by reading the account back. */
config({ path: ".env.local", quiet: true });
const settings = await enforceCashOnlyAccount();
const a = await getAccount();
console.log(JSON.stringify({ settings, multiplier: a.multiplier, shorting_enabled: a.shorting_enabled }));
