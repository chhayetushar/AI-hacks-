# PathFinder AI

[![CI](https://github.com/chhayetushar/AI-Powered-Career-Development-Platform-/actions/workflows/ci.yml/badge.svg)](https://github.com/chhayetushar/AI-Powered-Career-Development-Platform-/actions/workflows/ci.yml)

**From career confusion to a structured, adaptive development journey.**
PathFinder AI helps students and fresh graduates understand where they stand today, choose a well-fitting tech role with explainable hybrid scoring, quantify their real skill gaps, and execute a time-budgeted weekly roadmap backed by projects, verified GitHub repositories, focus tracking, and mock interviews.

---

## Live Demo & Links

- **Live URL:** `<TODO_LIVE_DEPLOYMENT_URL>`
- **Demo Video:** `<TODO_DEMO_VIDEO_URL>`
- **Deployment Guide:** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)

## Screenshots

> `TODO:` Refresh screenshots from the final deployed URL if desired (`docs/screenshots/` currently holds local UI captures).

| Progress Dashboard | AI Mentor Drawer |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.png) | ![AI Mentor](docs/screenshots/mentor.png) |

| Skill-Gap Analysis | Adaptive Learning Roadmap |
|---|---|
| ![Skill Gaps](docs/screenshots/gaps.png) | ![Roadmap](docs/screenshots/roadmap.png) |

---

## Implemented Features

- **Onboarding & Student Profile (`/onboarding`, `/profile`):** Resumable 6-step setup covering education, interests, 91 catalog skills + owner-scoped custom skills, target goal (or *"I'm not sure yet"*), weekly study budget, and stale-recommendation flags when goals change.
- **Career Discovery (`/careers`, `/careers/[roleId]`):** Searchable 13-role catalog with hybrid role fit scoring (`0.55*skillOverlap + 0.25*interestMatch + 0.10*educationFit + 0.10*goalAlignment`), AI *"Why this?"* explainability popovers, side-by-side role comparison, and Try-Before-You-Commit intro modules (deduplicated XP).
- **Server-Graded Adaptive Quiz (`/assessment`):** Adaptive MCQ session engine (`QuizSession`) that strips `correctIndex` and `explanation` from client payloads, locks submitted answers on the server in Practice Mode, grades submissions purely server-side by `questionId`, draws from a 192-question bank + AI generation, computes confidence calibration, and also supports Quick Assess mode.
- **Skill-Gap Analysis & Live What-If Simulator (`/gaps`):** Weighted readiness gauge, topological prerequisite-ordered gap list, cross-role comparison, and an interactive client-side What-If Simulator (sliders for weekly hours and timeline + missing skill toggles) that updates readiness and Recharts projections live without extra API calls.
- **Adaptive Versioned Roadmap (`/roadmap`):** Phase/week accordions with strict weekly hour-budget repair, study-time reality checks, peer benchmarks, task reordering/skipping, one-click pace adaptation (`v1 -> v2`), `.ics` calendar export, and print/PDF view.
- **Portfolio Projects & GitHub Repo Analyzer (`/projects`):** 42 curated + AI-recommended projects sorted by tier, folder/README templates, SSRF-safe GitHub URL parser (`https://github.com/<owner>/<repo>`), GitHub REST API inspection (languages, 90-day commits, top-level tree, README text cached for 1 hour), quality score rubric (`0–100`), *"Verified repo"* badge, and evidence-grounded resume bullets.
- **Live Study Focus Timer (`FocusTimer` & Persistent Mini-Timer):** Server-timestamped focus sessions (`/api/study-sessions`) with Start / Pause / Resume / Stop & Log controls on `/roadmap` and `/dashboard`, persistent header mini-timer across navigation, single-active-session enforcement, 60-second minimum discard, 4-hour session cap, automatic overnight close at cap, daily 60 study XP cap, task hours logging, and TanStack Query cache invalidation.
- **Progress Dashboard & Heatmap (`/dashboard`):** Timezone-aware 52-week study activity heatmap, consecutive day streaks, XP & 8 badges, completion/readiness/radar charts (Recharts), daily check-in, and weekly AI insights.
- **Opportunities, Interview Prep & Mentor Drawer (`/opportunities` & Global Drawer):** 195-question role bank, AI mock interview evaluator (`0–10`), portfolio checklist + GitHub-grounded resume guidance, and streaming AI Mentor Chat (returns latest 40 messages cleanly in chronological order).
- **Deterministic Offline Fallback:** Every AI feature degrades cleanly to deterministic TypeScript logic (`lib/ai/fallback.ts`) whenever `GEMINI_API_KEY` is unset, timed out, or the configured `GEMINI_MODEL` returns not found.

---

## Architecture

PathFinder AI separates **deterministic computation** (fit formulas, adaptive scoring math, readiness coverage, weekly hour budgeting, streak calculation, focus timer enforcement) from **generative AI reasoning** (explanations, curriculum generation, interview critiques, repo analysis, coaching).

```mermaid
flowchart TD
    UI["Next.js 16 App Router UI<br/>(RSC + TanStack Query + Recharts + FocusTimer)"]
    Proxy["proxy.ts<br/>(HS256 JWT Check, Route Guards & x-request-id)"]
    API["API Route Handlers (/app/api/**)<br/>(withApiContext + Zod + Rate Limiter)"]
    Svc["Domain Services (/lib/*)<br/>(profile, gap, roadmap, project-analysis, study-session, badge, cleanup)"]
    Core["Deterministic Core (/lib/core/*)<br/>(fit, quiz, gaps, roadmap, streaks, study-session)"]
    GitHub["GitHub Integration (/lib/integrations/github.ts)<br/>(SSRF-safe URL parser + REST API + 1h cache)"]
    AIGW["Gemini Gateway (/lib/ai/client.ts)<br/>(GEMINI_MODEL + Zod Retry + AiCache + fallback.ts)"]
    Obs["Observability (/lib/logger.ts & /lib/sentry.ts)<br/>(PII Redaction + JSON Logs + Optional SENTRY_DSN)"]
    DB[("PostgreSQL via Prisma 6<br/>(Pooled DATABASE_URL + Direct DIRECT_URL)")]

    UI --> Proxy --> API
    API --> Svc
    API --> Obs
    Svc --> Core
    Svc --> GitHub
    Svc --> AIGW
    GitHub --> DB
    AIGW --> DB
    Svc --> DB
```

---

## Tech Stack

- **Framework & Language:** Next.js 16.4 (App Router), React 19, TypeScript 5
- **Styling & Charts:** Tailwind CSS v4, Recharts, `lucide-react`, Geist font (`next/font/google`)
- **State & Validation:** TanStack Query v5, Zod v4
- **Database & ORM:** PostgreSQL 17, Prisma 6 (`prisma` + `@prisma/client`)
- **Authentication & Security:** `bcryptjs`, `jose` (HS256 JWT cookies), Next.js security headers + CSP, sliding-window rate limiting (`InMemoryRateLimitAdapter` + optional Upstash Redis REST)
- **AI & External Integrations:** Google Gemini via `@google/genai` (with deterministic fallback), GitHub REST API v3
- **Testing & Tooling:** Vitest v5, ESLint, `tsx`, Docker / GitHub Actions

---

## Quick Start (Local Development)

### Prerequisites
- Node.js `>= 22.0.0` and npm
- Docker Desktop / Docker Engine (or a local PostgreSQL 17+ instance)

### Setup Steps

**1. Clone and install dependencies**
```bash
git clone https://github.com/chhayetushar/AI-Powered-Career-Development-Platform-.git
cd AI-Powered-Career-Development-Platform-
npm install
```

**2. Create `.env.local` from `.env.example`**
- **macOS / Linux (Bash):**
  ```bash
  cp .env.example .env.local
  ```
- **Windows (PowerShell):**
  ```powershell
  Copy-Item .env.example .env.local
  ```

> `.env.example` is preconfigured for the local `docker-compose.yml` Postgres database (`postgres:postgres@localhost:5432/pathfinder`). Leaving `GEMINI_API_KEY` blank runs the app in deterministic offline fallback mode.

**3. Start PostgreSQL, migrate, seed, and launch dev server**
```bash
docker compose up -d
npx prisma generate
npm run db:migrate
npm run db:seed
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

> **Windows PowerShell note:** If script execution policy blocks `npm`, run `npm.cmd` and `npx.cmd` instead.

---

## Demo Account & Toggle

Click **"Try demo student"** on `/` or `/login`, or sign in manually:
- **Email:** `demo@pathfinder.ai`
- **Password:** `DemoStudent@2026`

- `GET /api/auth/demo` exposes `{ enabled }` based on `ENABLE_DEMO_LOGIN` (default `"true"`).
- When `ENABLE_DEMO_LOGIN="false"`, the UI hides the demo button and `POST /api/auth/demo` responds with HTTP `403 FORBIDDEN`.
- `npm run db:seed` uses upserts and deterministic demo IDs, so running it repeatedly preserves `demo@pathfinder.ai` and its realistic history idempotently without duplicating records.

---

## Environment Variables

All environment variables are validated with Zod in [lib/env.ts](file:///d:/AI%20Hacks/lib/env.ts). Production mode fails fast on startup (`instrumentation.ts`) if required values are missing or invalid; development mode logs warnings and applies safe local fallbacks.

| Name | Required | Default | Description | Example |
|---|---|---|---|---|
| `DATABASE_URL` | Yes (prod) | `""` (warn in dev) | PostgreSQL connection string (use pooled URL with PgBouncer in serverless prod) | `postgresql://postgres:postgres@localhost:5432/pathfinder?schema=public` |
| `DIRECT_URL` | No (recommended for Neon/poolers) | Falls back to `DATABASE_URL` | Direct PostgreSQL URL used by Prisma CLI migrations (`prisma migrate deploy`) | `postgresql://user:pass@ep-direct.neon.tech/pathfinder?sslmode=require` |
| `JWT_SECRET` | Yes (prod, min 32 chars) | Dev fallback key (warn in dev) | Secret for HS256 session JWT signing/verification (`32+` chars required in production) | `<generate-32+-random-chars>` |
| `NEXT_PUBLIC_APP_URL` | No | `undefined` | Optional public origin URL (`http://` or `https://`) | `https://pathfinder.example.vercel.app` |
| `ENABLE_DEMO_LOGIN` | No | `true` | Enables or disables one-click demo login (`true` or `false`) | `true` |
| `GEMINI_API_KEY` | No | `undefined` | Google Gemini API key; omit to run deterministic fallback mode | `""` |
| `GEMINI_MODEL` | No | `gemini-4-hydrogen` | Gemini model ID passed to `@google/genai`; falls back gracefully on 404/not-found | `gemini-4-hydrogen` |
| `GITHUB_TOKEN` | No | `undefined` | Optional GitHub PAT raising GitHub REST rate limit from 60 to 5,000 req/hr | `""` |
| `UPSTASH_REDIS_REST_URL` | No | `undefined` | Enables distributed Upstash Redis rate limiting when set with token | `https://example-12345.upstash.io` |
| `UPSTASH_REDIS_REST_TOKEN` | If Upstash URL set in prod | `undefined` | Bearer token for Upstash Redis REST API | `<upstash-rest-token>` |
| `SENTRY_DSN` | No | `undefined` | Enables lazy error envelope reporting when set; skipped silently if empty | `https://<key>@o0.ingest.sentry.io/<id>` |
| `NEXT_OUTPUT_STANDALONE` | No | Unset (`false`) | Set `"true"` in Docker builds to emit `.next/standalone` bundle | `true` |
| `SEED_ON_START` | No | `"false"` | Docker entrypoint flag to run idempotent `node /app/prisma/seed.cjs` on boot | `false` |

---

## NPM Scripts

| Script | Command | Purpose |
|---|---|---|
| `dev` | `next dev` | Start Next.js development server with Turbopack |
| `build` | `next build` | Build production application (`NEXT_OUTPUT_STANDALONE=true` for Docker) |
| `start` | `next start` | Start built Next.js server in production mode |
| `lint` | `eslint` | Run ESLint across project source files |
| `typecheck` | `tsc --noEmit` | Run strict TypeScript typechecking |
| `test` | `vitest run` | Execute Vitest unit test suite once |
| `db:migrate` | `prisma migrate deploy` | Apply pending PostgreSQL migrations safely |
| `db:migrate:dev` | `prisma migrate dev` | Create and apply migrations during local schema development |
| `db:seed` | `tsx prisma/seed.ts` | Idempotently upsert catalog data and `demo@pathfinder.ai` |
| `db:reset` | `prisma migrate reset` | Drop/recreate local dev DB and re-seed (development only) |
| `postinstall` | `prisma generate` | Automatically generate Prisma Client after `npm install` / `npm ci` |

---

## Testing

The unit suite consists of **11 test files (58 tests)** executed with `npm test` (`vitest run`):

- **Deterministic Core (`tests/fit.test.ts`, `quiz.test.ts`, `gaps.test.ts`, `roadmap.test.ts`, `streaks.test.ts`, `study-session.test.ts`):** Role fit weights & bounds, adaptive difficulty stepping & blended scoring, readiness & what-if simulator math, week-budget repair & overdue task adaptation, timezone-aware streak/heatmap math, timer elapsed math, 60s discard, 4h cap, overnight auto-close, daily XP cap, and idempotent stop.
- **Integrations & Persistence (`tests/github.test.ts`, `db-compatibility.test.ts`):** Strict GitHub URL parsing & SSRF rejections, deterministic repo scoring, rate-limit/404 handling, case-insensitive Postgres skill lookups, and custom skill slug collision avoidance.
- **Security, Hardening & Observability (`tests/security.test.ts`, `hardening.test.ts`, `observability.test.ts`):** Server-side quiz grading & answer-key stripping, `?next=` redirect validation, `JWT_SECRET` enforcement, per-IP auth rate limiting (`429` + `Retry-After`), Upstash Redis REST adapter + fallback, `ENABLE_DEMO_LOGIN`, custom skill scoping, `AiCache` TTL & lazy cleanup, Gemini `"not found"` single-warn fallback, logger PII/secret redaction, `x-request-id` propagation, `/api/health` (`200`/`503`), and lazy Sentry skipping/redaction.

**Not covered by automated tests yet:**
- No browser end-to-end suite (Playwright/Cypress) and no live API route integration tests hitting an unmocked PostgreSQL server during `vitest run` (Vitest mocks `@/lib/db`, `@google/genai`, and external HTTP calls; CI separately runs `prisma migrate deploy`, idempotent `npm run db:seed` twice, SQL count assertions, `next build`, and Docker image build).

---

## Security Notes

**Implemented controls:**
- Server-side quiz answer storage and grading (`QuizSession`) plus atomic `updateMany` claim guards preventing XP replay/double-awards on quizzes, tasks, try-modules, and focus timer stops.
- Strict GitHub URL validation (`parseGithubRepoUrl`) allowing only `https://github.com/<owner>/<repo>`, plus server-side prompt delimiting (`<student_input>` tags) treating external repo READMEs and student text as untrusted data.
- Security headers in [next.config.ts](file:///d:/AI%20Hacks/next.config.ts) (`Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`, `poweredByHeader: false`).
- Session cookies signed with HS256 JWT (`32+` char secret enforced in production) set as `HttpOnly`, `SameSite=Lax`, and `Secure` in production.
- Per-IP rate limits on `/api/auth/login` (`10/15m`), `/api/auth/signup` (`5/15m`), and `/api/auth/demo` (`10/15m`), plus per-user AI rate limiting (`20/10m`) supporting Upstash Redis REST or in-memory fallback.
- Owner-scoped custom skills (`Skill.createdByUserId`), sanitized production errors (no stack traces in API responses), lazy TTL/retention pruning (`AiCache`, `QuizSession`, `Activity`), and automatic secret/email redaction in [lib/logger.ts](file:///d:/AI%20Hacks/lib/logger.ts).

**Known limitations:**
- Without `UPSTASH_REDIS_REST_URL`, rate limiting uses per-process memory and resets across serverless cold starts or multiple replicas.
- Email verification, OAuth sign-in, and password reset emails are not implemented.

---

## Project Structure

```text
.github/workflows/ci.yml      # GitHub Actions CI: Postgres migrations, double seed, lint, typecheck, test, build, Docker check
app/
  (marketing)/page.tsx        # Public landing page
  (auth)/                     # /login, /signup, loading & error boundaries
  (app)/                      # Authenticated shell + onboarding, careers, assessment, gaps, roadmap, projects, dashboard, opportunities, profile
  api/                        # Zod-validated Route Handlers wrapped with withApiContext (incl. public /api/health & /api/study-sessions)
  error.tsx, not-found.tsx    # Root error boundary and custom 404 page
components/
  ai/                         # MentorDrawer, WhyThisPopover, OfflineModeBadge
  auth/                       # DemoButton
  charts/                     # ScoreRing, SkillsRadar, WeeklyCompletionBar, ReadinessTrendLine, StudyHeatmap
  layout/                     # AppShell, JourneyStepper, ThemeToggle
  timer/                      # FocusTimer & header StudyMiniTimer
  ui/                         # Shared Button, Card, Dialog, Input/Select, Badge, Progress, ToastProvider
lib/
  ai/                         # client.ts, cache.ts, fallback.ts, rate-limit.ts, sanitize.ts, schemas.ts, prompts/*
  core/                       # fit.ts, quiz.ts, gaps.ts, roadmap.ts, streaks.ts, study-session.ts
  integrations/github.ts      # SSRF-safe GitHub REST portfolio client
  validators/                 # Zod request schemas for auth & profile
  auth.ts, db.ts, env.ts, cleanup.ts, logger.ts, rate-limit.ts, request-context.ts, sentry.ts, session-token.ts
  badge-service.ts, gap-service.ts, profile-service.ts, project-analysis-service.ts, roadmap-service.ts, study-session-service.ts
prisma/
  schema.prisma               # PostgreSQL schema (DATABASE_URL + DIRECT_URL)
  migrations/                 # Initial & hardening PostgreSQL migrations
  seed.ts & seed-data/*.json  # Idempotent upserts: 91 skills, 13 roles, 42 projects, 195 interview Qs, 192 quiz Qs, 8 badges, demo user
tests/                        # 11 Vitest unit test suites (58 tests)
docs/                         # DEPLOYMENT.md, architecture.md, screenshots/
Dockerfile, .dockerignore, docker-entrypoint.sh, docker-compose.yml, docker-compose.prod.yml, vercel.json
```

---

## Future Scope

- **Voice Mock Interviews:** Speech-to-text capture and spoken audio playback for realistic live interview practice with pacing and clarity feedback.
- **Spaced Repetition:** Scheduled flashcard and micro-quiz reviews on completed modules to reinforce long-term skill retention.
- **OAuth & Password Reset:** Social login providers (GitHub/Google) alongside token-based email password reset flows.
- **Shared Cross-Instance Caching:** Full distributed AI response caching and multi-region Redis rate limiting beyond single-instance memory.
- **Real-Time Sync:** Multi-tab and cross-device live updates via WebSockets or Server-Sent Events for study timers, streaks, and roadmap progress.

## License & Notes

Licensed under the [MIT License](LICENSE). No standalone `CONTRIBUTING.md` workflow is configured—feel free to open an issue or pull request against `main` (which triggers the CI verification suite).

Icons by [Lucide](https://lucide.dev/), charts by [Recharts](https://recharts.org/), font by Vercel [Geist](https://vercel.com/font).
