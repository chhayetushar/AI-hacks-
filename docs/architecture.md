# PathFinder AI — Architecture Overview

## Hybrid Intelligence Design
PathFinder AI separates **deterministic computation** (math, scores, budgets, constraints) from **generative AI reasoning** (explanations, curriculum copy, mock interview feedback, mentor coaching).

```mermaid
flowchart TD
    UI["Next.js App Router UI (RSC + TanStack Query + Recharts)"]
    Proxy["proxy.ts (httpOnly JWT via jose)"]
    API["Next.js Route Handlers (/app/api/** + Zod Validation)"]
    Core["Deterministic Core (/lib/core/*): Fit, Quiz, Gaps, Budget, Streaks"]
    AI["Gemini Wrapper (/lib/ai/client.ts): @google/genai + 25s timeout + 1x Zod retry"]
    Cache["AiCache (SHA-256) & Rate Limiter (20 req/10 min)"]
    Fallback["Offline Fallback Engine (/lib/ai/fallback.ts + Seed Banks)"]
    DB["SQLite via Prisma 6 (Postgres-compatible schema)"]

    UI --> Proxy --> API
    API --> Core
    API --> Cache
    Cache -->|Miss| AI
    AI -->|Key missing / Timeout / Error| Fallback
    Core --> DB
    Cache --> DB
    API --> DB
```

## Key Layers
- **Authentication & Authorization (`proxy.ts`, `lib/auth.ts`, `lib/session-token.ts`):** Passwords hashed with `bcryptjs` (`10` salt rounds); signed `HS256` JWTs stored in `httpOnly`, `SameSite=Lax` cookies; every API route verifies `requireSessionUser()` and scopes queries strictly to `session.userId`.
- **Deterministic Core (`lib/core/*`):**
  - `fit.ts`: `0.55*skillOverlap + 0.25*interestMatch + 0.10*educationFit + 0.10*goalAlignment`
  - `quiz.ts`: Difficulty-weighted quiz score (`easy=1, medium=2, hard=3`) blended with self-rating (`0.6*assessed + 0.4*selfMapped`)
  - `gaps.ts`: Weighted readiness coverage + topological prerequisite sorting + Role-Readiness Simulator
  - `roadmap.ts`: Weekly hour budget clamping (`sum(hours) <= hoursPerWeek`), study-time reality check, peer benchmark, and adaptation triggers
  - `streaks.ts`: Calendar day streaks and deterministic badge evaluation
- **Resilient Gemini Wrapper (`lib/ai/client.ts`):** Uses `@google/genai` Interactions API (`GEMINI_MODEL`, default `gemini-4-hydrogen`) with strict JSON schema `response_format`, `<student_input>` prompt-injection delimiters, SHA-256 `AiCache`, single Zod retry, and automatic fallback with `"Offline mode"` surfacing.
