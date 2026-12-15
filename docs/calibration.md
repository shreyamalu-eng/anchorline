# How the minimum score was chosen

**Decision: minimum score 0.10, never below 0.08, and two AI readings must agree.** Set on 15 December 2026, before any order was placed.

- The first guess, 0.45, would have placed **no trades at all** in five days.
- At 0.10 about 4 trades a day pass on news articles alone. Live runs also read 8-K filings, which adds some.
- The AI reader changed its mind on roughly 3 in 10 stories that either reading called good news, so one reading is not enough to buy on.

**What this does not show: an edge.** About 4 in 10 of the replayed trades beat SPY, and the average result after the target and stop was a small loss in a falling week. Higher scores did not do better. With about 20 trades this proves nothing either way, so the score was set from trade count, not from returns: picking the best-looking row would only fit noise.

Limits of the replay: no 8-K filings, no link check, no sector or cash limits, prices from 15-minute bars, and no bid-ask spread.

---

## Replay Score calibration: 2026-12-08 to 2026-12-14

Generated 2026-12-15T14:31Z by `pnpm replay`. AI cost $1.55 for 2 readings.

### Trades that would have been placed, by minimum score

Both readings must pass, lower score counts (the live rule)

| Min score | 12-08 | 12-09 | 12-10 | 12-11 | 12-14 | Per day | Beat SPY | Avg vs SPY | Avg with target and stop |
|---|---|---|---|---|---|---|---|---|---|
| 0.05 | 4 | 4 | 6 | 4 | 4 | 4.4 | 8/22 | -0.71% | -1.19% |
| 0.08 | 4 | 4 | 4 | 4 | 3 | 3.8 | 8/19 | -0.05% | -0.86% |
| 0.10 | 4 | 4 | 4 | 4 | 3 | 3.8 | 8/19 | -0.05% | -0.86% |
| 0.12 | 4 | 4 | 3 | 4 | 3 | 3.6 | 7/18 | -0.42% | -1.24% |
| 0.15 | 4 | 4 | 1 | 2 | 3 | 2.8 | 5/14 | -0.73% | -1.16% |
| 0.20 | 3 | 2 | 1 | 1 | 1 | 1.6 | 1/8 | -2.81% | -3.38% |
| 0.25 | 0 | 0 | 1 | 1 | 0 | 0.4 | 0/2 | -1.95% | -2.92% |
| 0.30 | 0 | 0 | 1 | 0 | 0 | 0.2 | 0/1 | -2.82% | -4.00% |
| 0.45 | 0 | 0 | 0 | 0 | 0 | 0.0 | 0/0 | -% | -% |

Reading 1 alone

| Min score | 12-08 | 12-09 | 12-10 | 12-11 | 12-14 | Per day | Beat SPY | Avg vs SPY | Avg with target and stop |
|---|---|---|---|---|---|---|---|---|---|
| 0.05 | 4 | 4 | 6 | 4 | 5 | 4.6 | 10/23 | -0.48% | -1.20% |
| 0.08 | 4 | 4 | 5 | 4 | 5 | 4.4 | 10/22 | 0.09% | -1.07% |
| 0.10 | 4 | 4 | 5 | 4 | 5 | 4.4 | 10/22 | 0.09% | -1.07% |
| 0.12 | 4 | 4 | 4 | 4 | 5 | 4.2 | 9/21 | -0.22% | -1.40% |
| 0.15 | 4 | 4 | 3 | 4 | 5 | 4.0 | 9/20 | -0.15% | -1.27% |
| 0.20 | 4 | 2 | 2 | 2 | 1 | 2.2 | 4/11 | -1.19% | -2.42% |
| 0.25 | 0 | 0 | 1 | 1 | 1 | 0.6 | 1/3 | -1.21% | -2.34% |
| 0.30 | 0 | 0 | 1 | 1 | 1 | 0.6 | 1/3 | -1.21% | -2.34% |
| 0.45 | 0 | 0 | 0 | 0 | 0 | 0.0 | 0/0 | -% | -% |

Reading 2 alone

| Min score | 12-08 | 12-09 | 12-10 | 12-11 | 12-14 | Per day | Beat SPY | Avg vs SPY | Avg with target and stop |
|---|---|---|---|---|---|---|---|---|---|
| 0.05 | 4 | 4 | 6 | 4 | 4 | 4.4 | 10/22 | 0.20% | -1.04% |
| 0.08 | 4 | 4 | 6 | 4 | 4 | 4.4 | 10/22 | 0.20% | -1.04% |
| 0.10 | 4 | 4 | 6 | 4 | 4 | 4.4 | 10/22 | 0.20% | -1.04% |
| 0.12 | 4 | 4 | 4 | 4 | 4 | 4.0 | 8/20 | -0.63% | -1.74% |
| 0.15 | 4 | 4 | 3 | 4 | 4 | 3.8 | 7/19 | -0.77% | -1.63% |
| 0.20 | 4 | 2 | 2 | 2 | 1 | 2.2 | 3/11 | -1.52% | -2.42% |
| 0.25 | 2 | 0 | 1 | 2 | 0 | 1.0 | 1/5 | -0.97% | -1.57% |
| 0.30 | 2 | 0 | 1 | 1 | 0 | 0.8 | 1/4 | -0.95% | -1.50% |
| 0.45 | 0 | 0 | 0 | 0 | 0 | 0.0 | 0/0 | -% | -% |

### Top 10 per day (reading 1)

**2026-12-08**: 1714 articles, 442 suitable, 25 passed every rule except the score

| Score | Ticker | Run | Event | Headline | 3-day return | vs SPY |
|---|---|---|---|---|---|---|
| 0.23 | AZO | premarket | earnings_beat_raise | AutoZone, Inc. Reports Fiscal 2027 First Quarter Financial Results | -5.32% | -2.64% |
| 0.23 | KFY | premarket | earnings_beat_raise | Korn Ferry Reports Fiscal Second Quarter 2027 Results and Provides Third Quarter | -5.25% | -2.57% |
| 0.23 | ARQT | premarket | product_launch | Arcutis Announces Positive Phase 2 Results for ZORYVE Foam in Vitiligo | -1.60% | 1.08% |
| 0.23 | SUNB | premarket | guidance_raise | Sunbelt Rentals Holdings, Inc. Reports Fiscal Q2 2027 Results and Raises Revenue | -7.42% | -4.74% |
| 0.23 | BRC | premarket | earnings_beat_raise | Brady Corporation Reports Fiscal 2027 First-Quarter Financial Results | -4.01% | -1.33% |
| 0.22 | ESLT | premarket | major_contract | Elbit Systems Awarded $150 Million Tactical Communications Contracts | 3.69% | 6.37% |
| 0.15 | SAIL | premarket | guidance_raise | SailPoint Issues Fiscal 2027 Financial Guidance and Reports Fiscal Q3 Results | -7.75% | -5.07% |
| 0.15 | GLXY | premarket | buyback | Galaxy Digital Insider Michael Novogratz Purchases $2 Million in Shares | -3.66% | -0.98% |
| 0.15 | PL | premarket | major_contract | Carbon Mapper Awarded Colorado Contract Utilizing Planet Labs Satellite Data | 13.44% | 16.12% |
| 0.15 | MTZ | premarket | analyst_upgrade | Oppenheimer Initiates Coverage of MasTec with Outperform Rating | -3.09% | -0.41% |

**2026-12-09**: 1835 articles, 381 suitable, 14 passed every rule except the score

| Score | Ticker | Run | Event | Headline | 3-day return | vs SPY |
|---|---|---|---|---|---|---|
| 0.23 | AR | premarket | analyst_upgrade | JPMorgan Upgrades Antero Resources to Overweight From Neutral, Price Target is $ | -8.15% | -5.81% |
| 0.23 | CPB | premarket | earnings_beat_raise | The Campbell's Company Reports Q1 Fiscal 2027 Financial Results | -5.40% | -3.07% |
| 0.16 | NVDA | premarket | product_launch | NVIDIA and Nokia Advance Distributed Intelligence Networks | -1.96% | 0.37% |
| 0.15 | CNR | premarket | analyst_upgrade | UBS Upgrades Core Natural Resources to Buy | 2.84% | 5.17% |
| 0.15 | COO | premarket | analyst_upgrade | Citigroup Upgrades The Cooper Companies to Buy | -0.39% | 1.94% |
| 0.15 | ABG | premarket | analyst_upgrade | JPMorgan Upgrades Asbury Automotive to Neutral From Underweight | 6.08% | 8.41% |
| 0.15 | CLX | premarket | analyst_upgrade | Barclays Upgrades Clorox to Equalweight From Underweight | -1.34% | 0.99% |
| 0.10 | SNPS | premarket | earnings_beat_raise | Synopsys Reports Q4 2026 Financial Results and Provides Fiscal 2027 Outlook | -3.22% | -0.89% |
| 0.09 | HOOD | premarket | product_launch | Robinhood Launches 'Private Client' Service for High-Net-Worth Investors | -5.32% | -2.99% |
| 0.08 | SYK | premarket | analyst_upgrade | Canaccord Genuity Adjusts Price Target on Stryker to $310 From $300 | -2.74% | -0.40% |

**2026-12-10**: 1495 articles, 332 suitable, 14 passed every rule except the score

| Score | Ticker | Run | Event | Headline | 3-day return | vs SPY |
|---|---|---|---|---|---|---|
| 0.36 | HUM | intraday1 | guidance_raise | Humana Forecasts 2027 Adjusted EPS of at Least $20 | -4.99% | -2.82% |
| 0.22 | KRMN | intraday1 | major_contract | Karman Space & Defense Enters $300 Million Solid Rocket Motor Nozzle Supply Deal | -0.17% | 2.01% |
| 0.20 | AVGO | premarket | earnings_beat_raise | Broadcom Reports Fiscal Q4 2026 Financial Results and Increases Dividend | 7.47% | 10.33% |
| 0.14 | AA | premarket | analyst_upgrade | Morgan Stanley Upgrades Alcoa to Overweight | -4.48% | -1.62% |
| 0.12 | TSLA | premarket | fda_approval | German Transport Minister Signals Potential EU Approval for Tesla's Full Self-Dr | 3.74% | 6.60% |
| 0.08 | CRGY | premarket | analyst_upgrade | TD Cowen Initiates Coverage on Crescent Energy With Buy Rating | -15.83% | -12.97% |
| 0.08 | FBIN | premarket | analyst_upgrade | Barclays Upgrades Fortune Brands Innovations to Overweight | -3.24% | -0.38% |
| 0.08 | NEO | premarket | analyst_upgrade | JPMorgan Initiates NeoGenomics at Overweight With $25 Price Target | -6.66% | -3.80% |
| 0.08 | BIIB | premarket | analyst_upgrade | HSBC Upgrades Biogen to Hold From Reduce | -1.61% | 1.25% |
| 0.08 | CLX | premarket | analyst_upgrade | Goldman Sachs Upgrades Clorox to Neutral From Sell | -3.34% | -0.48% |

**2026-12-11**: 1574 articles, 310 suitable, 20 passed every rule except the score

| Score | Ticker | Run | Event | Headline | 3-day return | vs SPY |
|---|---|---|---|---|---|---|
| 0.34 | MO | premarket | merger_acquirer | Altria and Japan Tobacco Reportedly Planning Joint Takeover Bid for Imperial Bra | -1.85% * | -1.08% |
| 0.23 | AVGO | premarket | earnings_beat_raise | Broadcom Reports October-Quarter Financial Results and Raises AI Revenue Guidanc | 5.56% * | 6.34% |
| 0.15 | MITK | premarket | earnings_beat_raise | Mitek Systems Reports Q4 Financial Results and Issues Fiscal 2027 Guidance | -4.33% * | -3.55% |
| 0.15 | AFRM | premarket | analyst_upgrade | RBC Upgrades Affirm Holdings to Outperform and Raises Price Target | 1.38% * | 2.16% |
| 0.15 | DUOL | premarket | analyst_upgrade | JPMorgan Upgrades Duolingo to Overweight | -3.63% * | -2.85% |
| 0.15 | NET | premarket | analyst_upgrade | Jefferies Upgrades Cloudflare to Buy | -8.74% * | -7.97% |
| 0.14 | HWM | premarket | analyst_upgrade | Wells Fargo Upgrades Howmet Aerospace to Overweight | 5.00% * | 5.78% |
| 0.13 | APP | premarket | analyst_upgrade | JPMorgan Upgrades AppLovin to Overweight From Neutral | -5.15% * | -4.37% |
| 0.13 | ABNB | premarket | analyst_upgrade | JPMorgan and Piper Sandler Upgrade Airbnb to Overweight | -1.76% * | -0.99% |
| 0.13 | MU | premarket | product_launch | Micron Technology to Dispatch Qualified Samples of LPDDR6 Memory | 1.61% * | 2.39% |

**2026-12-14**: 989 articles, 297 suitable, 16 passed every rule except the score

| Score | Ticker | Run | Event | Headline | 3-day return | vs SPY |
|---|---|---|---|---|---|---|
| 0.33 | ESLT | premarket | major_contract | Elbit Systems Awarded Approximately $500 Million Contract by the Israel Ministry | -1.17% * | 0.26% |
| 0.16 | COHR | intraday1 | analyst_upgrade | BofA Securities Upgrades Coherent to Buy | -5.46% * | -3.89% |
| 0.15 | HXL | premarket | analyst_upgrade | BMO Capital Upgrades Hexcel to Outperform | 0.74% * | 2.17% |
| 0.15 | CE | premarket | analyst_upgrade | BMO Capital Upgrades Celanese to Outperform | -2.72% * | -1.29% |
| 0.15 | MRVL | premarket | analyst_upgrade | BofA Securities Upgrades Marvell Technology to Buy From Hold | -2.90% * | -1.47% |
| 0.15 | GEV | premarket | analyst_upgrade | Citigroup Upgrades GE Vernova to Buy From Neutral | 0.41% * | 1.84% |
| 0.15 | PS | premarket | index_inclusion | Pershing Square Inc. Added to Russell Index Benchmarks | -6.07% * | -4.65% |
| 0.08 | IMVT | premarket | analyst_upgrade | BofA Adjusts Price Target on Immunovant to $48 From $46, Keeps Buy Rating | 2.42% * | 3.85% |
| 0.08 | ORA | premarket | analyst_upgrade | JPMorgan Upgrades Ormat Technologies to Overweight From Neutral | 2.59% * | 4.02% |
| 0.08 | LSCC | premarket | analyst_upgrade | BofA Securities Upgrades Lattice Semiconductor to Neutral | 2.32% * | 3.75% |

\* the three days are not over yet; measured to the latest price.

### Does the AI reader agree with itself?

- Same direction: 1449/1762 (82%); where either reading said bullish: 507/718 (71%)
- Same event type: 1351/1762 (77%)
- Same priced-in answer: 1743/1762 (99%)
- Trades chosen at 0.10: 22 and 22, of which 13 in both readings
- Trades chosen at 0.12: 21 and 20, of which 12 in both readings
- Trades chosen at 0.15: 20 and 19, of which 10 in both readings
- Trades chosen at 0.20: 11 and 11, of which 8 in both readings

### Why stories were skipped before the score (reading 1)

- 691 × neutral news (long#only)
- 274 × bearish news (long#only)
- 122 × not about this company
- 121 × moved #, so the market has not confirmed the news (needs +#)
- 113 × moved #, so the market has not confirmed the news (needs a rise)
- 97 × has not traded today, so the market has not confirmed the news
- 75 × event type other is not allowed
- 63 × volume only # normal (needs #)
- 21 × trading below today's open, so buyers have not confirmed the news
- 8 × already up # (limit #)
- 3 × already priced in
- 2 × cash#deal target: upside is capped
- 1 × conflicting bad news
- 1 × already chosen today
