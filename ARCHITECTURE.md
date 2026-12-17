# Architecture

Technical reference for `doom-ed` (branch `v2` — the clean-slate rewrite deployed to `doomed.sidevv.xyz` / `doom-ed.pages.dev`).

## Stack Overview

- **Frontend**: React 19, TypeScript, Vite (`src/`), KaTeX (`katex`) for math typography, custom CSS tokens & responsive `216px` sidebar rail (`src/index.css`).
- **Backend APIs**: Cloudflare Pages Functions (`functions/api/**`).
- **Database**: Cloudflare D1 (`doom-ed-db`, SQLite) defined in `schema.sql`.
- **Question Assets / Media**: Cloudflare R2 (`ibqb-images` bound to `env.IMAGES`) with upstream fallback (`IMAGE_UPSTREAM_FALLBACK`) via `functions/img/[[path]].ts`.
- **LLM Engine**: Cloudflare Workers AI binding (`env.AI`, `@cf/meta/llama-3.3-70b-instruct-fp8-fast`) in `functions/lib/llm.ts`, with optional OpenAI-compatible external endpoint override via `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`.

## Directory Map

```text
├── index.html                  # Theme bootstrap & SPA entry
├── schema.sql                  # D1 tables and indexes
├── wrangler.toml               # Pages output dir, D1/R2/AI bindings, env vars
├── scripts/
│   ├── build_question_data.py  # Compiles public/data/subjects/*.json & manifest.json from ../ib-questionbank
│   ├── build_resources_catalog.py # Builds public/data/resources.json from local ib-resource-scraping index
│   └── build_cs_terminle.py    # Generates public/data/cs_terminle.json Python tracing puzzles
├── src/
│   ├── App.tsx                 # Session bootstrap, hash router, 216px rail shell, onboarding trigger
│   ├── index.css               # Design tokens (light/dark), rail, home grid, split drill, colour tiers
│   ├── types.ts                # Shared frontend/backend TypeScript interfaces
│   ├── lib/
│   │   ├── api.ts              # Typed API client (/api/*)
│   │   ├── data.ts             # Manifest/chunk/resource loaders + image URL resolution
│   │   ├── drillPlanner.ts     # Deterministic queue builder & search/filter helpers
│   │   ├── format.ts           # Case study/Markdown/table parser, unit extractor, colour clarity tiers
│   │   └── terminle.ts         # Deterministic UTC puzzle selection, answer normalization, Python tokenizer
│   └── components/
│       ├── AuthScreen.tsx      # Email/password, OTP, and Google OAuth login UI
│       ├── OnboardingModal.tsx # 2-step popup (Subjects + Next Exam Syllabus Scope)
│       ├── TodayView.tsx       # Flush-left Home: Priority/Missed topics, Terminle card, 7d sparkline, Segmented scope
│       ├── DrillView.tsx       # Split-pane reader, auto-AI-shuffle, LLM Review + Report mistake, 5-way classify
│       ├── TopicsView.tsx      # Colour-coded unit/subtopic tree & live scope checkboxes
│       ├── CsTerminleView.tsx  # Python trace game (visible only when `cs` subject is enrolled)
│       ├── FeatureRequestsView.tsx # Community feature requests & upvotes
│       ├── LearnDrawer.tsx     # Slide-over IB resources drawer
│       └── MathText.tsx        # Inline/block KaTeX renderer
└── functions/
    ├── lib/
    │   ├── crypto.ts           # PBKDF2 password hashing, SHA-256 session tokens, cookies
    │   ├── db.ts               # Session resolution, D1 mappers, streak calculator
    │   ├── env.ts              # Env bindings & JSON response helpers
    │   ├── llm.ts              # Variant shuffle, mistake explanation, and short answer review prompts
    │   └── scheduler.ts        # Spaced interval & topic clarity scoring engine
    └── api/
        ├── health.ts           # GET /api/health
        ├── auth/*              # register, login, logout, me, otp-request, otp-verify, google, google-callback
        ├── profile/subjects.ts # PUT /api/profile/subjects (level, dailyGoal, focusTopics scope)
        ├── drill/summary.ts    # GET /api/drill/summary (+ 7-day clarityTrend)
        ├── drill/attempt.ts    # POST /api/drill/attempt (records attempt + updates question_states & topic_clarity)
        ├── llm/variant.ts      # POST /api/llm/variant (AI shuffle / new IB question)
        ├── llm/review.ts       # POST /api/llm/review (short examiner review + estimated marks)
        ├── llm/explain.ts      # POST /api/llm/explain
        ├── reports/ai-mistake.ts # POST /api/reports/ai-mistake (D1 + optional Resend notification)
        ├── feature-requests.ts # GET/POST /api/feature-requests
        ├── feature-requests/vote.ts # POST /api/feature-requests/vote
        ├── game/state.ts       # GET /api/game/state
        └── game/submit.ts      # POST /api/game/submit
```

## Authentication & Sessions

- All `/api/*` user endpoints authenticate via an `HttpOnly`, `SameSite=Lax` cookie (`doom_session`) mapped via SHA-256 token hash to the `sessions` table in D1 (`30d` TTL).
- Supports Google OAuth 2.0 (`/api/auth/google` -> `/api/auth/google-callback`, using `${origin}/api/auth/google-callback` when `GOOGLE_REDIRECT_URI` is unset), email + password (`PBKDF2-SHA256`), and 6-digit email OTP (`/api/auth/otp-request` via Resend or `ALLOW_DEV_OTP=1` in local dev).

## Spaced Scheduling, Auto-Shuffle & Topic Clarity

- **`functions/lib/scheduler.ts`**: Maps each classification (`got_it`, `careless`, `command_term`, `concept_gap`, `no_clue`) to stability intervals and updates `question_states` + `topic_clarity` (`clarity_score` 0–100). Schedule timestamps are kept strictly internal and omitted from student-facing UI.
- **`src/lib/drillPlanner.ts`**: Builds daily and per-topic drill queues prioritized by urgency (`next_due_at`, miss severity) followed by low-clarity topics (`< 65%`) and unseen curriculum items, constrained strictly by each subject's `focusTopics` scope and `SL`/`HL` level.
- **Auto-Shuffle on Repeats**: When `questionStates` records `attemptsCount > 0` for a canonical `questionId`, `DrillView` automatically calls `/api/llm/variant` (`mode: "shuffle"`) and tracks the variant attempt back to `sourceQuestionId`.
- **Colour Tiers (`src/lib/format.ts`)**: `>= 75%` (`mastered`, green), `55%–74%` (`reviewing`, teal), `< 55%` (`needs_work`, amber), `0` attempts (`unseen`, grey).

## Data Build Pipeline

All question bank JSON chunks, resource indexes, and Terminle puzzles are generated offline into `public/data/` so production requests incur zero runtime scraper calls:

```bash
npm run data:build
```

- `build_question_data.py` reads `../ib-questionbank/site/data/manifest.json` and question chunks, normalizes eras, and splits assets cleanly under Cloudflare Pages' 25 MiB per-file ceiling (`max_chunk` ~2.55 MB).
- `formatCaseStudyBlocks()` parses `[Case Study]`, headings (`##`), numbered/bullet lists, long unformatted prose paragraphs, and Markdown pipe tables (`| ... |`).

## Local Development

```bash
npm install
cp .env.example .dev.vars
npm run db:init:local
npm run data:build        # requires ../ib-questionbank and ~/ib-resource-scraping
npm run cf:dev            # builds dist/ and serves full stack with local D1 at localhost:8788
```

## Verification & Deployment

```bash
npm run test:unit
npm run lint
npx tsc -p tsconfig.functions.json --noEmit
npm run build
npx wrangler d1 execute doom-ed-db --remote --yes --file=./schema.sql
npx wrangler pages deploy dist --project-name=doom-ed --branch=v2
```

Production secrets (`SESSION_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, optional `RESEND_API_KEY`, `LLM_API_KEY`) are managed in Cloudflare Pages (`wrangler pages secret put`). Custom domain `doomed.sidevv.xyz` routes via proxied Cloudflare CNAME -> `doom-ed.pages.dev`.
