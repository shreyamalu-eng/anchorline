import type { z } from "zod";
import { ApiError } from "./retry";

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
}

/** One HTTP attempt. Every failure becomes an ApiError so withRetry can tell transient from permanent. */
export async function request(tool: string, url: string | URL, o: RequestOptions = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: o.method ?? "GET",
      headers: { ...o.headers, ...(o.body === undefined ? {} : { "content-type": "application/json" }) },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
      signal: AbortSignal.timeout(o.timeoutMs ?? 15_000),
    });
  } catch (err) {
    throw new ApiError(tool, null, (err as Error).name === "TimeoutError" ? "timed out" : "network failure");
  }
  if (!res.ok) throw new ApiError(tool, res.status, `HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`);
  return res;
}

/** A response of the wrong shape is a permanent failure: retrying would return the same shape. */
export async function requestJson<S extends z.ZodType>(tool: string, url: string | URL, schema: S, o?: RequestOptions): Promise<z.infer<S>> {
  const res = await request(tool, url, o);
  const parsed = schema.safeParse(await res.json().catch(() => undefined));
  if (parsed.success) return parsed.data;
  const where = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  throw new ApiError(tool, 422, `unexpected response shape (${where})`);
}
