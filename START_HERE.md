# START HERE

## What's in this folder
| File | Purpose |
|---|---|
| `CLAUDE.md` | Standing rules. Claude Code reads it automatically when it's in the project root. |
| `CLAUDE_CODE_MASTER_PROMPT.md` | The full build spec: problem, rules, architecture, pipeline, emails, dashboard, DB, quality bar, phases, tests |
| `case_study.txt` | The original Anchorline case |
| `DECK_NOTES.md` | Concepts from sessions L1, L4, L6, L8, L9, L10 and where each is applied |
| `.env.example` | Every key and setting the build needs |
| `SETUP_CHECKLIST.md` | Where to get each key and how to configure it |
| `TEST_EMAILS.md` | 5 emails to send during Phase 3 to test inbox handling |

Add to this folder if you have them: the **dataset** (family shares), the **template**, and the **evaluation rubric**.

## Steps
1. Unzip this folder; it becomes your project folder. Optionally put the deck PDFs in `/docs`.
2. Work through `SETUP_CHECKLIST.md` sections 1–5 (keys).
3. Open a terminal in the folder and run `claude`.
4. Paste this as your first message:

> Read CLAUDE.md, CLAUDE_CODE_MASTER_PROMPT.md, case_study.txt and DECK_NOTES.md fully. Summarise back in 10 lines what we're building, the non-negotiable rules, and the phase plan with target times in IST, aiming to be live before 20:00 IST today. Then start Phase 0. Ask me for anything you need; I'll put keys in .env.local myself.

5. After each phase, check its output before saying "continue".
6. Phase 3: send the emails in `TEST_EMAILS.md`.
7. Before submitting, go through section 9 of `SETUP_CHECKLIST.md`.
