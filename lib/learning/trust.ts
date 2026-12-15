/** Beta(alpha, beta) belief that a source or event type leads to trades that beat SPY. */
export interface Trust { alpha: number; beta: number }

export const PRIOR: Trust = { alpha: 2, beta: 2 };

export const trustValue = (t: Trust) => t.alpha / (t.alpha + t.beta);
/** Scoring multiplier, between 0.5 and 1.5; exactly 1 at the prior. */
export const trustWeight = (t: Trust) => 0.5 + trustValue(t);

/** A win is beating SPY over the same holding period, not merely making money in a rising market. */
export function updateTrust(t: Trust, excessReturnPct: number): Trust {
  if (!Number.isFinite(excessReturnPct)) throw new Error("excess return is required to update trust");
  return excessReturnPct > 0 ? { ...t, alpha: t.alpha + 1 } : { ...t, beta: t.beta + 1 };
}
