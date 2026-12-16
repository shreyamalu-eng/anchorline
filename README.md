# Anchorline pilot

A paper-trading system that runs on its own for one week (14 to 18 December 2026) for Anchorline Capital, a family office.

1. Every US trading day it reads the day's company news and SEC 8-K filings.
2. An AI model (Gemini) labels each story. Ordinary code scores it, checks it against the rules and decides.
3. It places paper orders on Alpaca, each with a target, a stop-loss, a written reason and a checked news link.
4. It emails a report before the US market opens, answers emails about the pilot, and lets the investment head change the rules by email.
5. It adjusts how much it trusts each news source, using the results of its own closed trades.

**Live dashboard: https://anchorline-pilot-shreya-malu-4818.vercel.app** (no sign-in needed)

| View | For | Question it answers |
|---|---|---|
| [/karthik](https://anchorline-pilot-shreya-malu-4818.vercel.app/karthik) | Investment head | Is it working, and is it inside the rules? |
| [/family](https://anchorline-pilot-shreya-malu-4818.vercel.app/family) | The 14 families | What is my family's money doing? |
| [/owner](https://anchorline-pilot-shreya-malu-4818.vercel.app/owner) | Mr Anand | Are we up, and is it safe? |

Prices are real. The money is not. Family shares are illustrative, because no allocation data was supplied.

**What this pilot does not show: a trading edge.** See [Calibration](#calibration) and [Known limitations](#known-limitations).

## How it works

```mermaid
flowchart LR
  subgraph Start
    GH[GitHub Actions timers]
    CJ[cron-job.org backup]
    TR["/api/trigger on Vercel"]
    VC[Vercel timer, inbox only] --> TR
    CJ --> TR --> GH
  end
  GH --> LOCK{Already run today?}
  LOCK -- yes --> STOP[Stop]
  LOCK -- no --> COL

  subgraph Decide
    COL[Collect and filter news] --> AI[Gemini labels each story]
    AI --> SC[Score in code] --> AI2[Second Gemini reading must agree]
    AI2 --> RISK[Risk engine] --> LINK[Open and check the news link]
  end
  NEWS[Alpaca News] --> COL
  SEC[SEC EDGAR 8-K] --> COL
  LINK --> ORD[Alpaca paper bracket order]
  ORD --> EXIT[Target, stop-loss or time limit]
  EXIT --> LEARN[Trust in each source updated]
  LEARN --> SC

  MAIL[Gmail inbox] --> AUTH[Check the sender] --> READ[Gemini reads the request] --> COND[Code checks it and saves new rules]
  COND --> RISK
  ORD --> REP[Evening report]

  DB[(Neon Postgres)]
  ORD --> DB
  COND --> DB
  LEARN --> DB
  DB --> DASH[Dashboard on Vercel]
```

The division of work is the main design choice. **Gemini only reads and labels text. Code makes every order decision.** The model never sees the account, never picks a size and cannot call a tool.

| Part | Choice |
|---|---|
| Jobs | TypeScript on Node 22, run by GitHub Actions |
| Dashboard | Next.js on Vercel, read-only |
| Database | Neon Postgres |
| Broker and prices | Alpaca, paper account only |
| AI | Gemini Flash-Lite, replies held to a fixed JSON format |
| Email | Gmail over IMAP and SMTP |

## Schedule

Monday to Friday, in India time. Jobs that fall after midnight belong to the US trading day before. The US market is open from 20:00 to 02:30 IST in December.

| Job | GitHub timer | Backup | What it does |
|---|---|---|---|
| `premarket` | 19:03 | 19:13 | Reads mail, reads news, queues orders for the open, sends the report |
| `intraday` (first) | 21:33 | 21:43 | Reads mail, looks for fresh news that buyers have confirmed, trims oversized holdings |
| `intraday` (second) | 23:33 | 23:43 | Same again |
| `preclose` | 01:45 | 01:55 | Sells what has reached its time limit. Sells everything on the last day |
| `postclose` | 03:00 | 03:10 | Records final fills, updates trust, saves the day. Sends the wrap-up on the last day |
| `inbox` | hourly, 08:50 to 17:50 | Vercel, once in each hour | Answers emails during the Indian working day |

Whichever timer fires first does the work. A lock in the database (one run per job, slot and day) makes the second one exit.

## Pilot rules, and the code that enforces each one

| Rule | Enforced in |
|---|---|
| Paper account only | [lib/config.ts](lib/config.ts) refuses to start with any other broker address |
| No stock above 10% | [lib/risk/engine.ts](lib/risk/engine.ts) `riskCheck` sizes to 9.5% at a price 2% worse than quoted. [lib/jobs/exits.ts](lib/jobs/exits.ts) `trimOversized` cuts back later rises |
| Cash never below 10% | `riskCheck`, counting orders that have not filled yet |
| No borrowing, no short selling | Switched off at the broker, and every buying run checks that setting first ([lib/jobs/entries.ts](lib/jobs/entries.ts)) |
| Everything sold within 3 trading days | [lib/risk/hold.ts](lib/risk/hold.ts) counts trading days. `exitDue` in [lib/jobs/exits.ts](lib/jobs/exits.ts) sells |
| Nothing held after the last day | `exitDue` sells everything on `PILOT_END`, then `isFlat` confirms it or alerts the operator |
| Every trade has a working news link | [lib/tools/links.ts](lib/tools/links.ts) opens the page and looks for the headline. No verified link, no trade |
| Every trade has a written reason | [lib/pipeline/reason.ts](lib/pipeline/reason.ts) builds it from saved facts only |
| One trade per event | [lib/pipeline/decide.ts](lib/pipeline/decide.ts) groups reports of the same story. The order ID is built from the stock, event and date |
| At most 10 holdings, 4 new per run, 6 per day, 2 per sector | `riskCheck` |
| Stop buying at -3% in a day or -6% in total | `tradingHalted` in [lib/risk/engine.ts](lib/risk/engine.ts) |
| Kill switch | `tradingHalted`. A missing or unreadable setting counts as on |
| Only the investment head can change rules | [lib/inbox/filter.ts](lib/inbox/filter.ts) and [lib/conditions.ts](lib/conditions.ts) |

Every position also has a stop-loss (-4%) and target (+6%) held **at the broker**, so it stays protected if our jobs stop running.

## Five decisions made before building

1. **Outcome.** A week of trading that the investment head can audit: no rule broken, a checkable reason for every trade, and a report each evening. "The system placed trades" is not success.
2. **Baseline.** An analyst spends about 2 hours a day reading news, about 10 hours over the pilot. Performance is compared with SPY over the same days.
3. **Workflow change.** The analyst moves from doing the work to auditing it. The investment head reads one email and steers by reply.
4. **Measurement.** Rule breaches (target 0), completed trades (target 20), trades with a working link (100%), reports sent on time (100%), return against SPY, win rate, AI cost per day.
5. **Kill criteria.** Buying stops by itself at -3% in a day or -6% in total. The operator's kill switch stops all buying. Selling continues in every case.

## How a story becomes a trade

1. **Filter.** Listed US stocks above $5 that trade at least $20m a day, from a fixed list of sources. Legal notices and routine filings are dropped before the AI sees them.
2. **Label.** Gemini returns the event type, direction, importance, surprise, confidence and one fact from the text.
3. **Score.** `(importance x surprise / 25) x confidence x source trust x event trust x freshness`. News loses half its weight every 12 hours.
4. **Confirm.** The price must be up, but not already up more than the limit. During the session it must also be above the day's open, on at least 1.5 times normal volume.
5. **Read again.** Stories that pass are labelled a second time alongside different stories. Both readings must pass, and the lower score counts.
6. **Check.** Risk rules, then the news link, then the order.

Everything skipped is saved with its reason and shown under "Considered" on the dashboard.

## Calibration

The minimum score was set by replaying the five trading days before launch (8 to 14 December) through the same pipeline, without placing orders.

| Minimum score | Trades a day | Beat SPY | Average against SPY | Average with target and stop |
|---|---|---|---|---|
| 0.05 | 4.4 | 8 of 22 | -0.71% | -1.19% |
| 0.08 (the floor) | 3.8 | 8 of 19 | -0.05% | -0.86% |
| **0.10 (chosen)** | **3.8** | **8 of 19** | **-0.05%** | **-0.86%** |
| 0.15 | 2.8 | 5 of 14 | -0.73% | -1.16% |
| 0.20 | 1.6 | 1 of 8 | -2.81% | -3.38% |
| 0.45 (first guess) | 0.0 | none | none | none |

- **This is not evidence of an edge.** Fewer than half the trades beat SPY, and higher scores did no better.
- The level was chosen for the number of trades, not for returns. Picking the best-looking row out of 19 trades would only fit noise.
- The AI changed its mind on about 3 in 10 stories that either reading called good news. That is why two readings must agree.

Full tables, with the top 10 stories each day, are in [docs/calibration.md](docs/calibration.md).

## When something fails

Temporary faults (no reply, HTTP 429, 5xx) are retried after about 1, 2 and 4 seconds, with a little randomness. Permanent faults are not retried.

| Step | Retries | If it still fails |
|---|---|---|
| Alpaca account, prices, calendar | 3 | No new trades, and the operator is emailed. If only the pre-market news search is affected, the evening report still goes out |
| Alpaca News | 3 | The run continues on SEC filings, and the report says so |
| SEC EDGAR | 3 | The run continues on news articles, and the report says so |
| Gemini | 3 | **No new trades this run**, because the missing labels could be bad news. Selling is unaffected |
| News link check | 1 | The next report of the same story is tried, otherwise the trade is skipped |
| Placing an order | 2 | Before each retry it asks the broker whether the order already exists, so it cannot buy twice |
| Selling a whole position | 5 | The operator is emailed and asked to sell by hand |
| Trimming a position | 0 | The whole position is sold. A repeat could sell twice, and unprotected shares are worse than none |
| Sending email | 3 | Saved as failed. Reports are sent again at the next pre-market run, replies at the next run that reads mail |
| A whole run is missed | n/a | The next run catches up with the broker, sells anything overdue, and the report says a run was missed |

Error details go only to the operator, never to the investment head.

## Learning from results

- Each source and each event type starts with trust of 0.50 (a Beta(2,2) belief).
- When a trade closes, it is compared with SPY over the same holding period. Beating SPY counts as a win. Making money in a rising market does not.
- A win or loss moves the trust of that source and that event type. Trust changes the score by a factor between 0.5 and 1.5.
- Every change is saved with its reason and shown in the evening report and on the dashboard.

With about 20 trades, trust can only move a little. That is intended: a week of results should not swing the system.

Code: [lib/learning/trust.ts](lib/learning/trust.ts), [lib/learning/learn.ts](lib/learning/learn.ts).

## Email security

The inbox is the only way for an outsider to reach the system, so these checks are in code, not in the AI prompt.

1. **Who sent it.** The address must be on the authorised list **and** Gmail's own check (DKIM or SPF) must pass for that domain. Only Gmail's topmost result counts, so a forged one lower down is ignored.
2. **What it can change.** The AI returns a list of requested changes. Code then checks that each quote and figure really appears in the email, and that each value is within fixed limits.
3. **What it can never change.** Paper account only, no borrowing, no short selling, everything sold by the last day, a news link for every trade. Order requests such as "buy X now" are refused.
4. **Unclear requests.** The more cautious reading is applied, and the reply says which figure was used.
5. **Everyone else.** They get a polite reply saying nothing was changed. At most three automatic replies a day go to one sender.
6. **Hidden instructions.** News and emails are wrapped in tags and treated as data. Even if the model were fooled, it has no tools and code makes the decision.

The mailbox is a personal one. Mail that is not clearly about the pilot is never saved, answered, marked as read or sent to the AI.

## Why we rent the AI model

| Question | Answer |
|---|---|
| Can the data leave? | Yes. It is public news. Only pilot emails are sent, never other mail |
| Is it good enough? | For labelling, yes, with a second reading. It is not trusted with decisions |
| What does it cost at our volume? | Cents a day. A rented GPU would cost far more |
| Who looks after it? | Nobody is available to run a model server |

Nothing forces ownership, so we rent. We still built the parts that matter around a model: a fixed output format, guardrails in code, a log of every call with its cost, and an evaluation (the replay).

## Why we did not fine-tune

| Question | Answer |
|---|---|
| Is it failing its evaluation? | Not at labelling in general. It is inconsistent on some stories |
| Have the easy fixes run out? | No. A second reading was cheaper and dealt with the inconsistency |
| Is it the same mistake every time? | No. The disagreements are spread around |
| Can we teach it, and will the answer hold? | No. There are no labelled examples, and five days of results would teach noise |

The trust scores do the learning instead. They are small, visible and easy to undo.

## Cost

| Item | Measured |
|---|---|
| First market-hours run, 15 December | $0.09 |
| Second market-hours run, with few new stories | $0.01 |
| Practice pre-market run, 195 stories | $0.09 |
| **Estimated normal trading day** | **about $0.20 to $0.30 (₹17 to ₹26)** |
| Hosting, database, timers, market data | $0 on free plans |

Testing cost more than running: about $0.74 in logged calls by the end of 15 December, plus $1.55 for the replay. The real cost per run and per day is on the dashboard.

## Set up your own copy

You need Node 22 or newer, pnpm, and free accounts with Alpaca (paper), Google AI Studio, Neon, Gmail, GitHub and Vercel. [SETUP_CHECKLIST.md](SETUP_CHECKLIST.md) says where to find each key.

```bash
pnpm install
cp .env.example .env.local        # then fill it in; this file is never committed
pnpm check-env                    # checks every setting
pnpm migrate                      # creates the database tables
pnpm tsx scripts/secure-account.ts  # turns off borrowing and short selling
pnpm test
pnpm job premarket --force        # a full practice run; places no orders
```

To run it unattended:

1. `pnpm push-secrets` copies the settings to GitHub Actions.
2. Import the repository into Vercel and add the same settings, plus `CRON_SECRET`, `GITHUB_TOKEN` and `GITHUB_REPO`.
3. Add a timer on cron-job.org for each trading job: `POST https://<your-site>/api/trigger/<job>` with the header `Authorization: Bearer <CRON_SECRET>`.
4. Set the GitHub repository variable `DRY_RUN` to `false`. Until it says exactly that, every scheduled run is practice.

## Run a job by hand

On GitHub: **Actions, Pilot jobs, Run workflow**, then choose the job. Or from a terminal:

```bash
gh workflow run pilot.yml -f job=premarket   # or intraday, preclose, postclose, inbox
```

On your own computer:

| Command | What it does |
|---|---|
| `pnpm job <job>` | Runs a job once. Add `--force` to repeat one that has already run |
| `pnpm status` | Shows the account, recent runs and kill switch |
| `pnpm tsx scripts/kill-switch.ts on` | Stops all new buying from the next run. `off` restores it |
| `pnpm replay` | Repeats the calibration |
| `pnpm try-emails` | Runs sample emails through the real AI reader. Sends and saves nothing |
| `pnpm lint` | Checks the code for common mistakes |
| `pnpm dev` | Opens the dashboard locally |

## Known limitations

**Results**
- About 20 trades in a week cannot prove skill or luck.
- Monday 14 December was missed: live running began on the evening of 15 December. The target of 20 completed trades is therefore unlikely. The rules were not loosened to reach it.
- A quiet day can end with no trades at all. The report then says what was considered and why it was turned down.

**Data and prices**
- The news is not instant. The system looks a few times a day, so faster traders have usually acted first.
- Free market data is 15 minutes late during the session. The volume check assumes trading is spread evenly through the day.
- Paper orders fill at idealised prices. Real orders would cost more, especially at the open.
- Some publishers block automated readers. If the link cannot be verified the trade is skipped, even if the story is good.
- Two AI readings reduce labelling mistakes but do not remove them.

**Running**
- GitHub's timers are often late and may not fire at all. Up to the morning of 16 December they had not started a single run here: the backup timer or the operator started every one. Vercel's free timers can start at any minute of the hour, so they are used only for the `inbox` job.
- The kill switch stops new buying. It does not sell what is already held.

**Differences from the original brief**
- Orders stay active until cancelled instead of expiring each day. A day order would leave a holding without a stop-loss overnight.
- The minimum score is 0.10, not 0.45. The replay showed that 0.45 would never trade.
- ESLint lives in its own `lint` folder, because its TypeScript plugin does not support TypeScript 7 yet. It runs with `pnpm lint`, and on every push with the type checks and tests.

## Project layout

| Folder | Contents |
|---|---|
| `lib/jobs` | What each scheduled job does |
| `lib/pipeline` | News collection, labelling, scoring, decisions, written reasons |
| `lib/risk` | Position limits, brakes and holding periods |
| `lib/inbox`, `lib/email` | Reading mail, changing rules, replies and reports |
| `lib/learning` | Trust in sources and event types |
| `lib/tools` | Alpaca, SEC, Gemini, link checks and retries |
| `app`, `components` | The dashboard |
| `db/migrations` | Database tables |
| `tests` | Automated tests |

Paper trading only. Not investment advice.
