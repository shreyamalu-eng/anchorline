# Setup checklist: do this before or while Claude Code starts (~30 min)

## 1. On your computer
- [ ] Node.js 20 or newer (`node -v`), pnpm (`npm i -g pnpm`), Git, GitHub CLI (`gh auth login`)
- [ ] Claude Code installed and signed in

## 2. Alpaca (paper only)
- [ ] Sign up at alpaca.markets and switch to the **Paper** account (top-left account switcher)
- [ ] Paper dashboard → API Keys → Generate. Copy the **Key ID** and **Secret** (the secret is shown once)
- [ ] Check the endpoint shown is `https://paper-api.alpaca.markets`
- [ ] Never create or fund a live account for this build

## 3. Gemini
- [ ] aistudio.google.com/apikey → Create API key
- [ ] Note the current **Flash** model name and its input/output price per 1M tokens (ai.google.dev pricing page) → `GEMINI_MODEL`, `GEMINI_PRICE_*`

## 4. Neon
- [ ] console.neon.tech → New project (region: closest available, e.g. AWS Singapore or US East)
- [ ] Connect → choose **Pooled connection** → copy the string → `DATABASE_URL`

## 5. Gmail (a new account just for the pilot)
- [ ] Create e.g. `anchorline.pilot.<yourname>@gmail.com`
- [ ] Google Account → Security → turn on **2-Step Verification**
- [ ] myaccount.google.com/apppasswords → create "Anchorline" → copy the 16-character password (no spaces) → `GMAIL_APP_PASSWORD`
- [ ] Gmail settings → Forwarding and POP/IMAP → IMAP enabled (newer accounts have it on by default)

## 6. GitHub
- [ ] Create an empty **public** repo (assessors need to open it), e.g. `anchorline-pilot`
- [ ] Settings → Developer settings → Fine-grained token → this repo only → Actions: Read and write → `GITHUB_TOKEN` (for the backup trigger)
- [ ] Later, Claude Code adds all `.env` values as repo **Actions secrets** (`gh secret set`)

## 7. Vercel
- [ ] Sign in with GitHub → Import the repo (after the first push)
- [ ] Add the same env vars under Project → Settings → Environment Variables
- [ ] Make sure **Deployment Protection is off** for production, or assessors will hit a login wall. A link that doesn't open scores zero.

## 8. cron-job.org (backup scheduler)
- [ ] Sign up free. Claude Code gives you the 4 URLs and times to add (10 minutes after each GitHub cron), each with the `CRON_SECRET` header.

## 9. Before submitting
- [ ] Dashboard URL opens in incognito on a phone
- [ ] GitHub repo is public and has no secrets in it
- [ ] Alpaca paper Key ID + Secret ready for the submission form
- [ ] Pilot Gmail address ready for the form
- [ ] `DRY_RUN=false` in GitHub secrets
- [ ] `PILOT_START` / `PILOT_END` match the confirmed window
