# Deployment Guide — PathFinder AI

This guide covers deploying **PathFinder AI** to production with PostgreSQL and verifying every critical flow after release.

---

## Option A (Recommended): Vercel + Neon PostgreSQL

> **Status note:** Deploying live to Vercel + Neon has **not** been run from the author's local machine; steps below reflect the verified build configuration (`vercel.json`, `prisma.config.ts`, `prisma/schema.prisma`, and `lib/env.ts`).

### 1. Create a Neon PostgreSQL Database
1. Create a project in [Neon](https://neon.tech/) (PostgreSQL 17 recommended).
2. Copy two connection strings from the Neon dashboard:
   - **Pooled URL** (PgBouncer enabled) -> set as `DATABASE_URL`:
     ```text
     postgresql://<user>:<password>@<ep-pooler>.<region>.aws.neon.tech/<db>?sslmode=require&pgbouncer=true&connection_limit=1
     ```
   - **Direct URL** (non-pooled endpoint) -> set as `DIRECT_URL`:
     ```text
     postgresql://<user>:<password>@<ep-direct>.<region>.aws.neon.tech/<db>?sslmode=require
     ```

### 2. Apply Migrations & Seed Externally Against `DIRECT_URL`
Database schema migrations run from your local machine or CI against `DIRECT_URL`—**never** during Vercel build time (`vercel.json` runs only `prisma generate && next build`).

From your local clone:
- **macOS / Linux (Bash):**
  ```bash
  export DATABASE_URL="postgresql://<user>:<password>@<ep-pooler>.<region>.aws.neon.tech/<db>?sslmode=require&pgbouncer=true&connection_limit=1"
  export DIRECT_URL="postgresql://<user>:<password>@<ep-direct>.<region>.aws.neon.tech/<db>?sslmode=require"
  npx prisma migrate deploy
  npm run db:seed
  ```
- **Windows (PowerShell):**
  ```powershell
  $env:DATABASE_URL="postgresql://<user>:<password>@<ep-pooler>.<region>.aws.neon.tech/<db>?sslmode=require&pgbouncer=true&connection_limit=1"
  $env:DIRECT_URL="postgresql://<user>:<password>@<ep-direct>.<region>.aws.neon.tech/<db>?sslmode=require"
  npx.cmd prisma migrate deploy
  npm.cmd run db:seed
  ```

### 3. Generate a Production `JWT_SECRET` (32+ chars)
- **macOS / Linux (Bash):**
  ```bash
  openssl rand -base64 32
  ```
- **Windows (PowerShell):**
  ```powershell
  [Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Minimum 0 -Maximum 256 }) -as [byte[]])
  ```
  *(Or cross-platform with Node.js: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`)*.

### 4. Create the Vercel Project & Configure Environment Variables
1. Import the GitHub repository in Vercel.
2. Confirm settings (auto-loaded from [vercel.json](../vercel.json)):
   - **Framework Preset:** Next.js
   - **Build Command:** `prisma generate && next build` (also backed by `"postinstall": "prisma generate"`)
   - Do **not** set `NEXT_OUTPUT_STANDALONE=true` on Vercel.
3. Add Environment Variables in Vercel Project Settings -> Environment Variables (Production + Preview as desired):
   - `DATABASE_URL`: Neon **pooled** URL
   - `DIRECT_URL`: Neon **direct** URL
   - `JWT_SECRET`: generated 32+ char random secret
   - `ENABLE_DEMO_LOGIN`: `"true"` (or `"false"` to disable demo login)
   - `GEMINI_API_KEY`: your Gemini API key (optional; omit for deterministic fallback mode)
   - `GEMINI_MODEL`: `gemini-4-hydrogen`
   - Optional: `GITHUB_TOKEN`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `SENTRY_DSN`, `NEXT_PUBLIC_APP_URL`
4. Trigger **Deploy** and run the [Smoke-Test Checklist](#smoke-test-checklist).

---

## Option B: Docker (`docker-compose.prod.yml`)

> **Status note:** Docker Desktop was **not** installed on the author's Windows machine, so `docker build` and `docker compose -f docker-compose.prod.yml up` have **not** been executed locally. However, the `docker` job in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) verifies `docker build`, `sh -n docker-entrypoint.sh` syntax and LF line endings were verified, and `NEXT_OUTPUT_STANDALONE=true` + `node .next/standalone/server.js` were verified locally.

1. Create `.env` from `.env.example` and configure strong values (`DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET` with 32+ chars). Note that inside Compose networking, the Postgres host is `postgres`:
   ```env
   DATABASE_URL="postgresql://postgres:postgres@postgres:5432/pathfinder?schema=public"
   DIRECT_URL="postgresql://postgres:postgres@postgres:5432/pathfinder?schema=public"
   JWT_SECRET="<replace-with-32+-char-random-secret>"
   SEED_ON_START="true"
   ```
2. Build and start PostgreSQL + App together:
   ```bash
   docker compose -f docker-compose.prod.yml up --build -d
   ```
3. Inspect container startup logs to confirm `prisma migrate deploy` and initial seeding completed:
   ```bash
   docker compose -f docker-compose.prod.yml logs -f app
   ```
4. Once seeded, set `SEED_ON_START="false"` in `.env` (optional—the seed script is idempotent, though disabling it speeds restarts slightly).

---

## Option C: Render or Railway with Managed PostgreSQL

1. Provision a **PostgreSQL 17** managed database service on Render or Railway.
2. Create a **Web Service** linked to this repository (or Dockerfile):
   - **Node buildpack:** Build command `npm ci && npx prisma generate && npm run build`, Start command `npx prisma migrate deploy && npm start`, Node 22+.
   - **Dockerfile mode:** Point directly to `Dockerfile`; `docker-entrypoint.sh` automatically runs `prisma migrate deploy` (and seed if `SEED_ON_START=true`) before booting `node /app/server.js` on port `3000`.
3. Set `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET` (32+ chars), `GEMINI_MODEL`, and optional integrations (`GEMINI_API_KEY`, `GITHUB_TOKEN`, `UPSTASH_REDIS_REST_*`, `SENTRY_DSN`).
4. Configure health check path to `/api/health`.

---

## Smoke-Test Checklist

Run every check after deploying to production:

- [ ] **Health Endpoint:** `GET /api/health` returns `200` with `{"status":"ok","db":"up","version":"0.1.0","aiMode":"live"|"fallback"}` and an `x-request-id` header (no secrets or DB URLs leaked).
- [ ] **Signup:** Create a fresh student account at `/signup`, confirm redirect to `/onboarding`.
- [ ] **Login & Logout:** Sign out via header/sidebar menu, sign back in at `/login`, confirm session persists across reload.
- [ ] **Demo Login:** On `/login` (with `ENABLE_DEMO_LOGIN=true`), click **Try demo student** and confirm `/dashboard` loads `Aarav Mehta`'s seeded data.
- [ ] **Onboarding:** Complete or update a profile step + add a custom skill; confirm custom skill appears only for that user.
- [ ] **Adaptive Quiz:** Start an assessment at `/assessment`, answer questions cleanly (confirm network response on `generate` contains no `correctIndex`/`explanation`), submit, and verify readiness updates.
- [ ] **Gap Analysis & What-If Simulator:** Visit `/gaps`, adjust weekly hours / timeline sliders and toggle missing skills; verify Recharts projection updates immediately with zero extra API requests.
- [ ] **Roadmap Generation & Adaptation:** Generate or adapt a roadmap on `/roadmap`; verify weekly hours respect budget and tasks persist.
- [ ] **Live Focus Timer:** Start timer on `/roadmap`, confirm persistent mini-timer stays visible while navigating to `/dashboard`, pause/resume/stop after `>= 60s`, and confirm daily study goal bar, XP, heatmap, and streaks refresh cleanly.
- [ ] **GitHub Repo Analyzer:** On `/projects`, save a real public URL (e.g. `https://github.com/vercel/next.js`), confirm **"Verified repo"** badge, quality score, rubric breakdown, and copyable bullets render.
- [ ] **AI Mentor Chat:** Open **Ask Mentor**, send a message, verify streamed response + persistence after reload.
- [ ] **Dashboard Heatmap:** Confirm 52-week contribution grid renders cleanly in both light and dark modes and on mobile widths (`375px`).
- [ ] **Auth Rate Limit:** Submit `11` rapid failed logins on `/api/auth/login` from one IP and confirm HTTP `429` with a `Retry-After` header.
- [ ] **Custom 404 Page:** Visit `/this-route-does-not-exist` and confirm styled 404 page renders with **0** stack traces.

---

## Operations

- **Rotating `JWT_SECRET`:** Update `JWT_SECRET` in your hosting environment (minimum 32 random characters) and redeploy/restart. All previously issued `pathfinder_session` cookies will fail HS256 verification cleanly, signing every user out safely to re-authenticate.
- **Enabling Live Gemini AI:** Set `GEMINI_API_KEY` and `GEMINI_MODEL` (default `gemini-4-hydrogen`), redeploy, and verify `GET /api/health` switches `"aiMode"` from `"fallback"` to `"live"`.
- **Optional Upstash Redis Rate Limiting:** Provision an Upstash Redis database and set both `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. Requests automatically switch from per-instance memory to Upstash REST `/pipeline` counters (falling back silently if Redis is temporarily unreachable).
- **Optional Sentry Error Monitoring:** Set `SENTRY_DSN`; unhandled `500` API errors will send scrubbed envelopes via `lib/sentry.ts` (emails, DSNs, tokens, cookies, and Postgres URLs redacted).
- **Backups:** Rely on Neon branches / automated PITR snapshots or schedule `pg_dump "$DIRECT_URL" -Fc -f backup.dump` outside Vercel serverless workers.
- **Disabling Demo Login:** Set `ENABLE_DEMO_LOGIN="false"` and redeploy; `/api/auth/demo` (`POST`) immediately returns `403 FORBIDDEN` and `<DemoButton />` hides itself cleanly.

---

## Troubleshooting

| Symptom / Error | Likely Cause & Fix |
|---|---|
| Prisma queries time out or hit connection limits on Vercel | Use the **pooled** PgBouncer URL (`?pgbouncer=true&connection_limit=1&sslmode=require`) for `DATABASE_URL`, and keep the unpooled connection in `DIRECT_URL`. |
| `prisma migrate deploy` hangs on PgBouncer | Ensure `DIRECT_URL` is exported and points directly to Postgres (not the PgBouncer pooler endpoint). |
| `P3009` (failed migration blocking deploy) or `P3018` (DDL apply failure) | Inspect `_prisma_migrations` against `DIRECT_URL`. Fix the underlying DB permission/conflict, then run `npx prisma migrate resolve --rolled-back <migration_name>` (or `--applied` if manually fixed) before re-running `npx prisma migrate deploy`. |
| Crash on boot: `JWT_SECRET must be at least 32 characters in production` | `instrumentation.ts` enforces `lib/env.ts` in `NODE_ENV=production`. Set a random 32+ char `JWT_SECRET`. |
| CSP blocks scripts, styles, fonts, or API requests | Security headers live in `next.config.ts`. External `connect-src` currently permits `'self'` and `https://api.github.com`; inline styles are permitted for Recharts SVGs (`style-src 'self' 'unsafe-inline'`). Note `upgrade-insecure-requests` is intentionally omitted so local `http://localhost` production tests work without HTTPS errors. |
| Logs show `[AI_MODEL_NOT_FOUND]` | Your configured `GEMINI_MODEL` returned HTTP 404/not-found from Gemini; PathFinder logs this once and safely drops to deterministic fallback mode. Update `GEMINI_MODEL` (e.g. `gemini-4-hydrogen`). |
| Frequent `429 Rate limit reached` on AI routes | Per-user limit is `20 requests / 10 minutes`. Retry after `Retry-After` seconds or switch off unnecessary repeated refreshes. |
| Vercel build fails on `prisma generate` | Verify `vercel.json` specifies `"buildCommand": "prisma generate && next build"`, Node 22+ is selected in Vercel project settings, and `"postinstall": "prisma generate"` exists in `package.json`. |

---

## Production Launch Checklist

- [ ] `DATABASE_URL` (pooled) and `DIRECT_URL` (direct) configured on PostgreSQL 17 with SSL (`sslmode=require`)
- [ ] `npx prisma migrate deploy` executed successfully against production `DIRECT_URL`
- [ ] `JWT_SECRET` randomly generated (`>= 32` characters) and never committed to git
- [ ] `ENABLE_DEMO_LOGIN` intentionally set (`"false"` for strict student deployments, `"true"` for public demo)
- [ ] `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` set if expecting multi-instance traffic spikes
- [ ] `GITHUB_TOKEN` configured if expecting heavy GitHub portfolio repo verifications (`> 60/hr`)
- [ ] `GET /api/health` returns `200` (`"db": "up"`) and all smoke-test checks pass
