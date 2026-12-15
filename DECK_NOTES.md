# Session deck notes — concepts to apply in the Anchorline build

Summarised from MESA Term 2 lectures L1, L4, L6, L8, L9, L10. Each section ends with **→ In this build**, which says where the idea shows up.

## L1 — Why AI Systems Fail
- Most AI deployments "work technically" but don't deliver the outcome (Klarna measured chats handled, not problems solved; McDonald's dropped the human review step; Air Canada's chatbot gave binding wrong answers).
- **Behavioural vs outcome requirements:** describe what must be true in the world after the system runs, not what the system does. Test: can you judge success without looking at the AI?
- **Five pre-build decisions:** outcome definition, baseline (in numbers), workflow change, measurement plan, kill criterion.
- **→ In this build:** the outcome requirement and 5 decisions go in the README. Measure rule compliance, return vs SPY and auditability, not "trades placed". Kill criteria are coded as automatic brakes.

## L4 — Data Acquisition & Agent Loops
- Reasoning is cheap; **good input is scarce**. Scraping is a **last resort**: official API → data provider → scraping.
- Clean before you send: raw pages are ~15k tokens of noise; cleaned is ~400. Send less = cheaper and better.
- Most scraper failures are silent. Record the failure reason and continue (degrade gracefully).
- Loops need a decision point ("do I know enough?"), and the **code** checks named fields, not the model's confidence. **Every loop has an iteration cap** and a designed exit.
- **Evidence map:** per question, which fact settles it, where it lives, when it's sufficient, the fetch limit, what happens if unanswered.
- **→ In this build:** use only APIs (Alpaca News, SEC EDGAR), no scraping. Send only headline + summary + excerpt to Gemini. Named extraction fields checked in code. Caps on LLM calls, news items and orders per run. A failed source is logged and skipped, never fatal.

## L6 — Agents as Actors with Tools
- A **tool** is a function the model can call; the model only sees the **description**. Four golden rules for descriptions: what it does, when to use it, when NOT to use it, what it returns.
- **State object:** fields decided up front, read before and written after every step (versus an unstructured scratchpad, where facts get lost).
- Frameworks (LangGraph) are for complex loops; simple loops are hand-built. **"Most problems are pipelines. Build the simpler thing."**
- **The irreversible line:** before an action you can't undo, write a **retry/abort table** per tool. Two questions: would retrying help (transient vs permanent)? Does anything downstream depend on it?
- Someone else's tool (e.g. a broker API): you inherit its descriptions and failure behaviour, so wrap it.
- **→ In this build:** a pipeline with one judgement step, no agent framework. Typed tool wrappers with four-rule docblocks. A `RunState` object per run. The retry/abort table in the README and in code. Order placement is gated by code checks.

## L8 — From Prototype to Production
- **Knight Capital** lost $440M in 45 minutes: "Machines act at machine speed. The brake has to be automatic." **GitLab:** backups had been failing silently.
- **Five ship questions:** Does it work? Is it safe? Can it handle real-world use? Can you operate it? Do the economics work?
- Safety = access: send less data in prompts, keep less lying around, least privilege, no keys in code, test and live kept separate.
- Real-world load: 429 "too many requests" → retry with exponential backoff + jitter (1s, 2s, 4s); queue floods; cache repeats.
- Operate: the worst failures are silent (wrong output, green status). Record every model call (tokens, time, cost). An alert without a hard stop isn't protection ($47k agent loop).
- Economics: measure cost per run/day/month; four levers: send less, cache, cap spend, cheaper model.
- **→ In this build:** kill switch, daily-loss and drawdown stops, order caps, bracket stop-losses held on Alpaca's servers, a DRY_RUN flag, the paper-URL assertion, retries with backoff, idempotency, an `llm_calls` cost table, daily cost on the dashboard, missed-run detection, failure alert emails.

## L9 — Fine-tuning
- A feedback loop injects corrections as notes; fine-tuning changes the model's weights. Climb the ladder first: clearer instructions → better information → stronger model → fine-tune.
- Four questions before fine-tuning: Is it failing its eval? Have the easy fixes run out? Is it the same mistake every time? Can you teach it, and will the answer hold?
- After fine-tuning, the loop still handles recent and case-specific facts.
- **→ In this build:** **no fine-tuning** (5-day pilot, no training data, the task changes daily). The learning loop is **Bayesian source and event-type trust** updated from closed-trade outcomes vs SPY. The README explains this using the four questions.

## L10 — Rent or Own
- Rent (API, pay per use, provider runs it) vs own (open model you host, fixed cost, you run it).
- Four questions: **Can the data leave? Is it good enough? What does it cost at your volume? Who looks after it?** Data, quality and ops are gates; cost breaks ties. Default rent; own only when a gate forces it.
- Owning means six surrounding jobs: guardrails, gateway, structured output, evaluation, observability, fine-tuning tools.
- Decide per step, not per company.
- **→ In this build:** **rent Gemini.** The data is public news (it can leave), volume is ~100 calls a day (renting is far cheaper), nobody is available to run a GPU. We still implement the jobs that matter: structured output (JSON schema), guardrails (injection-safe prompts, code-side risk checks), observability (`llm_calls`, `runs`), evaluation (replay calibration). README section "Rent vs own".
