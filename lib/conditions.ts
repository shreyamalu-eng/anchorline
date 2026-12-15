import { z } from "zod";

export const EVENT_TYPES = [
  "earnings_beat_raise", "guidance_raise", "fda_approval", "major_contract", "index_inclusion", "buyback",
  "merger_acquirer", "merger_target_cash_deal", "analyst_upgrade", "product_launch", "guidance_cut",
  "offering_dilution", "legal_regulatory_negative", "other",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

const ticker = z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9.]{0,9}$/);

/**
 * Karthik's adjustable rules. Bounds here are the hard outer limits: an emailed change outside them is
 * never stored. Invariants (paper only, long only, no margin, flat at pilot end, news-backed) are
 * deliberately absent, so no email can express a change to them.
 */
export const conditionsSchema = z.strictObject({
  /** The rule itself. Entries are sized to ENTRY_BUFFER of it so ordinary price moves don't breach it. */
  max_position_pct: z.number().min(0.5).max(25),
  target_pct: z.number().min(0.5).max(25),
  cash_floor_pct: z.number().min(0).max(100),
  max_hold_trading_days: z.number().int().min(1).max(5),
  tp_pct: z.number().min(0.5).max(50),
  sl_pct: z.number().min(0.5).max(20),
  min_score: z.number().min(0).max(2.25),
  min_score_floor: z.number().min(0).max(2.25),
  max_gap_pct: z.number().min(0.5).max(50),
  max_open_positions: z.number().int().min(0).max(50),
  max_new_per_run: z.number().int().min(0).max(20),
  max_new_per_day: z.number().int().min(0).max(30),
  max_per_sector: z.number().int().min(1).max(50),
  allowed_event_types: z.array(z.enum(EVENT_TYPES)),
  excluded_tickers: z.array(ticker),
  excluded_sectors: z.array(z.string().trim().toLowerCase().min(1)),
  allowed_universe: z.union([z.literal("all"), z.literal("sp500"), z.array(ticker)]),
  trading_paused: z.boolean(),
  daily_loss_stop_pct: z.number().min(0.1).max(20),
  drawdown_stop_pct: z.number().min(0.1).max(50),
  report_extra_notes: z.string().max(2000),
});
export type Conditions = z.infer<typeof conditionsSchema>;

export const DEFAULT_CONDITIONS: Conditions = {
  max_position_pct: 10,
  target_pct: 7,
  cash_floor_pct: 10,
  max_hold_trading_days: 3,
  tp_pct: 6,
  sl_pct: 4,
  min_score: 0.1, // from docs/calibration.md: about 4 trades a day before 8-K filings
  min_score_floor: 0.08,
  max_gap_pct: 8,
  max_open_positions: 10,
  max_new_per_run: 4,
  max_new_per_day: 6,
  max_per_sector: 2,
  allowed_event_types: ["earnings_beat_raise", "guidance_raise", "fda_approval", "major_contract", "index_inclusion",
    "buyback", "merger_acquirer", "analyst_upgrade", "product_launch"],
  excluded_tickers: [],
  excluded_sectors: [],
  allowed_universe: "all",
  trading_paused: false,
  daily_loss_stop_pct: 3,
  drawdown_stop_pct: 6,
  report_extra_notes: "",
};

/** 10% rule -> 9.5% working cap. Scales with the rule, so "max 5%" becomes 4.75%. */
export const ENTRY_BUFFER = 0.95;
export const workingCapPct = (c: Pick<Conditions, "max_position_pct">) => c.max_position_pct * ENTRY_BUFFER;
