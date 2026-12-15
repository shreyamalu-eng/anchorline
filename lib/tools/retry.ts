export class ApiError extends Error {
  constructor(readonly tool: string, readonly status: number | null, message: string) {
    super(`${tool}: ${message}`);
    this.name = "ApiError";
  }
  /** Timeouts and network failures (null), 429 and 5xx are worth retrying; other 4xx are not. */
  get transient() {
    return this.status === null || this.status === 429 || this.status >= 500;
  }
}

export interface RetryOptions {
  retries: number;
  /** Runs before each retry. Return a value to stop: e.g. the order turned out to exist already. */
  beforeRetry?: () => Promise<{ value: unknown } | null>;
  sleep?: (ms: number) => Promise<void>;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Backoff 1s/2s/4s... plus jitter. Permanent failures are rethrown at once. */
export async function withRetry<T>(fn: () => Promise<T>, { retries, beforeRetry, sleep = wait }: RetryOptions): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof ApiError) || !err.transient || attempt >= retries) throw err;
      await sleep(1000 * 2 ** attempt + Math.random() * 250);
      const settled = await beforeRetry?.();
      if (settled) return settled.value as T;
    }
  }
}
