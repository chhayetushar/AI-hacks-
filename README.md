# PathFinder AI

**From career confusion to a structured, adaptive development journey.**  
PathFinder AI helps students and fresh graduates understand where they stand today, choose the right tech role with explainable AI matching, quantify their real skill gaps, and follow a time-budgeted weekly roadmap that adapts as they progress.

---

## Demo & Live Links
- **Demo video:** [Watch the working demo](<GOOGLE_DRIVE_LINK_PLACEHOLDER>)
- **Live deployment:** [Open live app](<LIVE_DEPLOYMENT_URL_PLACEHOLDER>)

---

## Screenshots

| Progress Dashboard | AI Mentor Drawer |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.png) | ![AI Mentor](docs/screenshots/mentor.png) |

| Skill-Gap Analysis | Adaptive Learning Roadmap |
|---|---|
| ![Skill Gaps](docs/screenshots/gaps.png) | ![Roadmap](docs/screenshots/roadmap.png) |

---

## Features Mapped to the 7 Mission Items & 8 Deliverables

| Mission / Deliverable | Implementation in PathFinder AI | Key Routes |
|---|---|---|
| **1. Onboarding & Student Profile (D1)** | Resumable 6-step wizard (Education, Interests, 91-skill picker + custom skills, Goal or *"I'm not sure yet"*, Availability, Review) + editable profile with stale-recommendation prompts + 1-click Demo Student | `/onboarding`, `/profile`, `/login` |
| **2. Career Exploration (D2, M1)** | AI-ranked *"For you"* matches with fit rings, *"Why this?"* explainability popovers, searchable 13-role catalog, role detail + side-by-side comparison, and *"Try-before-you-commit"* starter modules | `/careers`, `/careers/[roleId]` |
| **3. Skill Assessment (D3, M2)** | Adaptive MCQ quiz stepping difficulty up/down per skill, Practice Mode explanations, optional timer, per-skill retake, Quick Assess fallback, Radar chart & over/underconfidence calibration | `/assessment` |
| **4. AI Skill-Gap Analysis (D4, M3)** | Readiness gauge, *You Have / You Need* split, prerequisite-ordered gap bars, AI *why it matters*, Role Comparison, and **Role-Readiness Simulator** | `/gaps` |
| **5. Personalised Learning Roadmap (D5, M4)** | Time-budgeted phase & week accordions, Gantt overview, study-time reality check, peer benchmark, task reorder/skip, milestone celebrations, `.ics` calendar & Print/PDF export, **Adaptive Re-planning (v1 → v2)** | `/roadmap` |
| **6. Project Recommendations (D6, M5)** | 42+ curated & AI-matched projects ordered easiest-to-hardest, folder structures, README templates, GitHub/status tracking, skill score bumps, and tier unlock progression | `/projects` |
| **7. Progress Dashboard (D7, M6)** | Next-step action card, readiness gauge, 5 live KPIs, Weekly Bar / Readiness Trend / Baseline-vs-Now Radar charts, daily check-in streaks, XP & 8 badges, Weekly AI Insight, adaptation banner | `/dashboard` |
| **8. Prepare for Opportunities (M7) & Mentor** | Role interview bank (195 questions), AI Mock Interview evaluator (`0–10` + strengths/improvements/outline), portfolio checklist + AI resume bullets, career guidance, and persistent streaming **AI Mentor Drawer** | `/opportunities`, Global Drawer |

---

## How Personalisation & Adaptability Work

### Personalisation (Hybrid Intelligence)
Every AI feature receives a sanitized `StudentContext` containing the student's degree/branch/year, interests, rated + assessed skill scores, career goal, weekly hours, timeline, and live roadmap progress. Deterministic math runs in TypeScript (`/lib/core/*`) while Gemini adds reasoning, explanations, curriculum details, and coaching:

1. **Baseline Role Fit (`/lib/core/fit.ts`):**
   $$\text{fit} = 0.55 \cdot \text{skillOverlap} + 0.25 \cdot \text{interestMatch} + 0.10 \cdot \text{educationFit} + 0.10 \cdot \text{goalAlignment}$$
   Gemini explains the match and may adjust $\pm 15$ points with an explicit reason cited in the *"Why this?"* popover.
2. **Adaptive Quiz & Blended Skill Score (`/lib/core/quiz.ts`):**
   Questions weight `easy = 1`, `medium = 2`, `hard = 3`.
   $$\text{assessedScore} = \text{round}\left(100 \cdot \frac{\sum w_i \cdot \text{correct}_i}{\sum w_i}\right)$$
   $$\text{finalScore} = 0.6 \cdot \text{assessedScore} + 0.4 \cdot \text{selfMapped}$$
   where self-ratings map `0 → 0`, `1 → 30`, `2 → 60`, `3 → 85`.
3. **Weighted Readiness & Prerequisite Ordering (`/lib/core/gaps.ts`):**
   $$\text{coverage}_i = \min\left(1, \frac{\text{finalScore}_i}{\text{requiredLevel}_i}\right), \quad \text{readiness} = 100 \cdot \frac{\sum w_i \cdot \text{coverage}_i}{\sum w_i}$$
   Gaps are sorted by priority `weight * (1 - coverage)` respecting skill prerequisites (e.g., `Python → Pandas & NumPy → ML Fundamentals`).

### Adaptability (`/lib/core/roadmap.ts` & `/api/roadmap/adapt`)
- **Hard Budget Enforcement:** Post-generation repair guarantees `weeks === timelineWeeks`, every week's task sum $\le$ `hoursPerWeek`, curated/search resources are attached, and the final phase builds an end-to-end capstone.
- **Adaptation Triggers:** The dashboard and roadmap detect when overdue tasks $\ge 3$, completion pace $> 120\%$, skills shift by $\ge 15$ points, or profile availability changes—offering one-click **"Adapt my plan"** (`I'm ahead` / `I need more time` / `Rebalance`).
- **Versioned History:** Adapting preserves completed tasks and archives prior versions (`v1`, `v2`, ...) as read-only snapshots.

---

## AI Tools, APIs, Models & Data Privacy
- **AI Provider & SDK:** Google Gemini API via `@google/genai` (`Interactions API`) through a single server wrapper `/lib/ai/client.ts`.
  - **Model:** Configured via `GEMINI_MODEL` (defaults to `gemini-4-hydrogen`; legacy `gemini-1.5-flash` references are upgraded cleanly to `gemini-4-hydrogen`).
  - **Structured Output & Reliability:** Enforces JSON schemas via `response_format`, retries once with Zod validation errors appended, enforces a `25s` timeout and `20 req / 10 min` per-user rate limit, caches responses in `AiCache` (SHA-256), and degrades gracefully to the deterministic offline engine (`/lib/ai/fallback.ts`) with an **"Offline mode"** badge whenever `GEMINI_API_KEY` is absent or unavailable.
- **Libraries & Assets:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Prisma 6 + SQLite, Recharts, Framer Motion, `lucide-react`, `bcryptjs`, `jose`, Zod, TanStack Query, Vitest, Geist font (`next/font/google`).
- **Data Sent to Gemini & Privacy:**
  - Stored locally in SQLite (`User`, `Profile`, `UserSkill`, `AssessmentAttempt`, `GapReport`, `Roadmap`, `UserProject`, `InterviewAttempt`, `ChatMessage`, `Activity`, `AiCache`).
  - Passwords are hashed with `bcryptjs` and never leave the server.
  - When `GEMINI_API_KEY` is set, only sanitized academic profile fields, skill scores, anonymized task titles, and the user's prompt (wrapped in `<student_input>` delimiters) are sent to Gemini—never passwords, emails, or tokens.

---

## Architecture Diagram
See [docs/architecture.md](docs/architecture.md) for the full system overview and Mermaid diagram.

---

## Setup Instructions

### Prerequisites
- Node.js `>= 20` (tested on `v24.22.1`) and npm

### Local Quickstart
```bash
git clone <YOUR_PUBLIC_REPO_URL>
cd pathfinder-ai
npm install
cp .env.example .env.local
# Optional: add your GEMINI_API_KEY in .env.local (app runs in Offline mode automatically if blank)
npx prisma migrate dev
npm run db:seed
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

> **Windows PowerShell note:** If script execution policy restricts `npm.ps1`, run commands with `npm.cmd` and `npx.cmd`. `prisma.config.ts` automatically loads `.env.local` for Prisma CLI commands.

### Demo Student Credentials
Click **"Try demo student"** on `/` or `/login`, or sign in manually:
- **Email:** `demo@pathfinder.ai`
- **Password:** `DemoStudent@2026`

### Testing & Verification Commands
```bash
npm run test        # Vitest unit tests (fit, quiz, gaps, roadmap, streaks)
npm run typecheck   # TypeScript strict check (tsc --noEmit)
npm run lint        # ESLint
npm run build       # Production Next.js build
```

---

## Project Structure
```text
app/
  (marketing)/page.tsx          # Landing page
  (auth)/login, signup/         # Auth pages + 1-click Demo login
  (app)/                        # Authenticated shell + all 9 core app pages
  api/                          # Zod-validated Route Handlers
components/
  ai/                           # MentorDrawer, WhyThisPopover, OfflineModeBadge
  charts/                       # ScoreRing, SkillsRadar, WeeklyCompletionBar, ReadinessTrendLine
  layout/                       # AppShell, JourneyStepper, ThemeToggle
  ui/                           # Reusable UI primitives + ToastProvider
lib/
  ai/                           # client.ts, cache.ts, fallback.ts, rate-limit.ts, sanitize.ts, schemas.ts, prompts/*
  core/                         # fit.ts, quiz.ts, gaps.ts, roadmap.ts, streaks.ts
  auth.ts, db.ts, ics.ts, resources.ts
prisma/
  schema.prisma                 # Postgres-compatible SQLite schema
  seed.ts & seed-data/*.json    # 13 roles, 91 skills, 42 projects, 195 interview Qs, 156 quiz Qs, demo user
tests/                          # Vitest unit tests
docs/                           # architecture.md & screenshots/
```

---

## Limitations, Ethics & Future Work
- **Indicative Demand & Resources:** Role demand tags (`high`, `medium`, `growing`) are indicative guidance rather than live labor-market guarantees. External resources come strictly from curated official documentation, open courses, or explicit search queries—no invented URLs or unverified job listings.
- **Self-Reported Calibration:** When students pick *"Quick Assess"*, readiness relies on self-ratings and is clearly flagged as less accurate until verified via the adaptive quiz.
- **Future Work:** Hosting migration to PostgreSQL (swap `datasource db` provider), spaced-repetition flashcards on completed modules, and instructor/mentor cohort sharing.

---

## Submission Checklist
- [x] No API keys or secrets in code or git history (`.env.example` committed; `.env*` ignored)
- [x] Demo mode works in one click (`demo@pathfinder.ai`)
- [x] All AI tools, models, and privacy notes documented
- [ ] Push to a **PUBLIC** GitHub repository
- [ ] Record ~4-minute working demo video, upload to Google Drive (*"Anyone with the link"*), verify in logged-out browser, and update the video link above
- [ ] Submit public repo URL & demo link on Unstop before the deadline

## License & Credits
MIT License. Icons by [Lucide](https://lucide.dev/), charts by [Recharts](https://recharts.org/), font by Vercel [Geist](https://vercel.com/font).
