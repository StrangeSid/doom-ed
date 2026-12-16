# doom-ed

Daily adaptive IB practice, error classification & spaced retesting, curated topic learning resources, and an IBDP Computer Science (Python) Terminle game.

> Clean-slate rebuild on `v2` (previous `main` branch is frozen as an inactive archive).

## Features

- **Accounts & sync (Cloudflare Pages + D1)**: Email + password, 6-digit email OTP (Resend in production, local dev helper via `ALLOW_DEV_OTP=1`), and optional Google OAuth 2.0. All progress is strictly scoped by `user_id` from server-verified `HttpOnly` session cookies.
- **Daily Drill Engine**: Prioritizes due spaced-retest items, low-clarity topics (`<65%`), and fresh syllabus coverage across your enrolled IB subjects (`SL`/`HL`) and focus topics.
- **5-way Classification & Topic Clarity**: After revealing the official markscheme, classify each question as `Got it`, `Careless`, `Concept gap`, `Command term`, or `No clue`. Updates per-question spaced intervals and per-topic `clarityScore` (`0–100`).
- **Offline IB Resource Catalog**: Built from the local `ib-resource-scraping` SQLite index (`notes`, `textbook`, `syllabus`, `report`, `boundary`, `specimen`, `markscheme`) + `ib-questionbank` question chunks (`29,747` questions across `19` subjects) — zero runtime calls to Vercel.
- **IBDP CS (2027 Python) Terminle**: Daily puzzle and topic-filtered practice mode (`A1.2`, `B2.1`–`B2.5`, `B3.1`–`B3.2`, `B4.1`) where students trace Python snippets and predict exact stdout or exception names with Wordle-style tile feedback and progressive trace hints.
- **Optional LLM Layer**: When `LLM_API_KEY` is configured, generates `AI Variant` shuffled/synthesized IB-style questions and markscheme-grounded mistake explanations driven by classification & topic clarity.

## Local Setup

### 1. Install & generate data

Requires Node.js, Python 3.10+, and local sibling data repos (`../ib-questionbank` and `~/ib-resource-scraping`).

```bash
npm install
npm run data:build
```

### 2. Initialize local D1 & dev secrets

```bash
cp .env.example .dev.vars
npx wrangler d1 execute doom-ed-db --local --file=./schema.sql
```

### 3. Run locally

```bash
npm run cf:dev
```

For Vite hot reload alongside the local Pages Functions API:

```bash
# Terminal 1
npm run cf:dev

# Terminal 2
npm run dev
```

## Verification

```bash
npm run lint
npx tsc -p tsconfig.functions.json --noEmit
npm run test:unit
npm run build
```

## Deploying to Cloudflare Pages

1. Create a D1 database (`npx wrangler d1 create doom-ed-db`) and set `database_id` in `wrangler.toml`.
2. Apply schema remotely (`npm run db:init:remote`).
3. Set secrets (`SESSION_SECRET`, optional `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `RESEND_API_KEY`, `EMAIL_FROM`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`) via `wrangler pages secret put`.
4. Build data & bundle, then deploy: `npm run data:build && npm run build && npx wrangler pages deploy dist --project-name doom-ed`.
