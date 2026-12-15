import { GoogleGenAI, ApiError as GoogleError } from "@google/genai";
import { z } from "zod";
import { getConfig } from "../config";
import { ApiError, withRetry } from "./retry";

export interface LlmUsage { model: string; tokensIn: number; tokensOut: number; costUsd: number; latencyMs: number }

export const llmCost = (tokensIn: number, tokensOut: number, inPerM: number, outPerM: number) =>
  (tokensIn * inPerM + tokensOut * outPerM) / 1_000_000;

/**
 * One structured-output call: returns JSON matching `schema`, checked again here. Use only to read and label
 * news or emails. Never use it to decide, size or place a trade. Put untrusted text inside tags in `content`
 * and the rules in `instructions`. `onUsage` fires for every billed attempt, including ones with bad output.
 * Throws ApiError once retries run out; callers must then place no new trades.
 */
export async function generateJson<S extends z.ZodType>(
  a: { instructions: string; content: string; schema: S; onUsage?: (u: LlmUsage, ok: boolean) => void },
): Promise<z.infer<S>> {
  const c = getConfig();
  const ai = new GoogleGenAI({ apiKey: c.GEMINI_API_KEY });
  return withRetry(async () => {
    const started = Date.now();
    let res;
    try {
      res = await ai.models.generateContent({
        model: c.GEMINI_MODEL,
        contents: a.content,
        config: {
          systemInstruction: a.instructions, temperature: 0, responseMimeType: "application/json",
          responseJsonSchema: z.toJSONSchema(a.schema), httpOptions: { timeout: 60_000 },
        },
      });
    } catch (err) {
      const status = err instanceof GoogleError ? err.status : null;
      throw new ApiError("gemini.extract", status, status ? `HTTP ${status} ${(err as Error).message.slice(0, 200)}` : "network failure or timeout");
    }
    const u = res.usageMetadata;
    const tokensIn = u?.promptTokenCount ?? 0;
    const tokensOut = (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0); // thinking is billed as output
    const usage = { model: c.GEMINI_MODEL, tokensIn, tokensOut, latencyMs: Date.now() - started,
      costUsd: llmCost(tokensIn, tokensOut, c.GEMINI_PRICE_IN_PER_M, c.GEMINI_PRICE_OUT_PER_M) };
    let json: unknown;
    try { json = JSON.parse(res.text ?? ""); } catch { json = undefined; }
    const parsed = a.schema.safeParse(json);
    a.onUsage?.(usage, parsed.success);
    // Marked transient: unlike an API response, a fresh model attempt can come back well-formed.
    if (!parsed.success) throw new ApiError("gemini.extract", null, "output did not match the schema");
    return parsed.data;
  }, { retries: 3 });
}
