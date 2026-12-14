import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  DEFAULT_GEMINI_MODEL,
  resetEnvWarningsForTests,
  validateEnv,
} from "@/lib/env";
import {
  checkAuthRateLimit,
  InMemoryRateLimitAdapter,
  resetRateLimitsForTests,
  UpstashRedisRateLimitAdapter,
} from "@/lib/rate-limit";

const {
  mockPrisma,
  mockGetSessionUser,
  mockSetSessionCookie,
  mockInteractionsCreate,
} = vi.hoisted(() => ({
  mockPrisma: {
    skill: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    userSkill: {
      findMany: vi.fn(),
      upsert: vi.fn(),
      delete: vi.fn(),
    },
    aiCache: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    quizSession: {
      deleteMany: vi.fn(),
    },
    activity: {
      deleteMany: vi.fn(),
    },
    user: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
  },
  mockGetSessionUser: vi.fn(),
  mockSetSessionCookie: vi.fn(),
  mockInteractionsCreate: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: mockPrisma,
}));

vi.mock("@/lib/auth", () => ({
  getSessionUser: mockGetSessionUser,
  setSessionCookie: mockSetSessionCookie,
  verifyPassword: vi.fn(),
  hashPassword: vi.fn(),
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: class MockGoogleGenAI {
    interactions = {
      create: mockInteractionsCreate,
    };
  },
}));

import { GET as getSkills } from "@/app/api/skills/route";
import { GET as getDemo, POST as postDemo } from "@/app/api/auth/demo/route";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { syncUserSkills } from "@/lib/profile-service";
import { pruneExpiredRecords, resetCleanupScheduleForTests } from "@/lib/cleanup";
import { getCachedAiOutput, isAiCacheEntryExpired } from "@/lib/ai/cache";
import {
  callGeminiStructured,
  resetModelNotFoundWarningsForTests,
} from "@/lib/ai/client";

describe("PHASE 2 env validation (lib/env.ts)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    resetEnvWarningsForTests();
  });

  it("enforces 32+ char JWT_SECRET and PostgreSQL DATABASE_URL in production", () => {
    expect(() =>
      validateEnv({
        NODE_ENV: "production",
        DATABASE_URL: "file:./dev.db",
        JWT_SECRET: "short-secret-under-32",
      })
    ).toThrow(/DATABASE_URL|JWT_SECRET/);

    expect(() =>
      validateEnv({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://user:pass@localhost:5432/pathfinder",
        JWT_SECRET: "only-20-characters-lo",
      })
    ).toThrow(/at least 32 characters/);

    const validProd = validateEnv({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/pathfinder",
      JWT_SECRET: "a-very-secure-production-secret-32chars!",
      ENABLE_DEMO_LOGIN: "false",
    });

    expect(validProd.NODE_ENV).toBe("production");
    expect(validProd.DIRECT_URL).toBe(validProd.DATABASE_URL);
    expect(validProd.GEMINI_MODEL).toBe(DEFAULT_GEMINI_MODEL);
    expect(validProd.ENABLE_DEMO_LOGIN).toBe(false);
  });

  it("warns in development instead of throwing and defaults ENABLE_DEMO_LOGIN to true", () => {
    vi.stubEnv("NODE_ENV", "development");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const devEnv = validateEnv({
      NODE_ENV: "development",
      DATABASE_URL: "",
      JWT_SECRET: "short",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    });

    expect(devEnv.ENABLE_DEMO_LOGIN).toBe(true);
    expect(devEnv.GEMINI_MODEL).toBe(DEFAULT_GEMINI_MODEL);
    expect(devEnv.NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");
    expect(warnSpy).toHaveBeenCalled();
  });
});

describe("PHASE 2 rate limiting (auth + Upstash adapter)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitsForTests();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("rate limits per IP on login, signup, and demo auth actions", async () => {
    const mkReq = (ip: string) =>
      new Request("https://pathfinder.local/api/auth/login", {
        method: "POST",
        headers: { "x-forwarded-for": ip },
      });

    for (let i = 0; i < 10; i++) {
      const r = await checkAuthRateLimit(mkReq("203.0.113.10"), "login");
      expect(r.allowed).toBe(true);
    }

    const blocked = await checkAuthRateLimit(mkReq("203.0.113.10"), "login");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    // Different IP stays isolated
    const otherIp = await checkAuthRateLimit(mkReq("203.0.113.11"), "login");
    expect(otherIp.allowed).toBe(true);

    // HTTP /api/auth/login route returns 429 + Retry-After when limit is exceeded
    const res = await postLogin(
      new Request("https://pathfinder.local/api/auth/login", {
        method: "POST",
        headers: {
          "x-forwarded-for": "203.0.113.10",
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: "a@b.com", password: "password123" }),
      })
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();

    // Signup limit is 5 requests per 15m per IP
    for (let i = 0; i < 5; i++) {
      expect((await checkAuthRateLimit(mkReq("198.51.100.2"), "signup")).allowed).toBe(
        true
      );
    }
    expect((await checkAuthRateLimit(mkReq("198.51.100.2"), "signup")).allowed).toBe(
      false
    );
  });

  it("supports Upstash Redis REST adapter and falls back to in-memory on network errors", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([{ result: 6 }, { result: 1 }, { result: 45000 }]),
          { status: 200 }
        )
      )
      .mockRejectedValueOnce(new Error("Redis unreachable"));

    const adapter = new UpstashRedisRateLimitAdapter(
      "https://upstash.example.com",
      "secret-token",
      new InMemoryRateLimitAdapter(new Map())
    );

    const overLimit = await adapter.consume("auth:signup:1.2.3.4", 5, 60_000);
    expect(overLimit.allowed).toBe(false);
    expect(overLimit.retryAfterSeconds).toBe(45);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // When Upstash fails, falls back to in-memory cleanly without breaking traffic
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fallbackAllowed = await adapter.consume("auth:signup:1.2.3.4", 5, 60_000);
    expect(fallbackAllowed.allowed).toBe(true);
    expect(warnSpy).toHaveBeenCalled();
  });

  it("enforces ENABLE_DEMO_LOGIN flag cleanly on GET and POST /api/auth/demo", async () => {
    vi.stubEnv("ENABLE_DEMO_LOGIN", "false");

    const getRes = await getDemo();
    const getBody = (await getRes.json()) as { enabled: boolean };
    expect(getBody.enabled).toBe(false);

    const postRes = await postDemo(
      new Request("https://pathfinder.local/api/auth/demo", {
        method: "POST",
        headers: { "x-forwarded-for": "198.51.100.99" },
      })
    );
    expect(postRes.status).toBe(403);
  });
});

describe("PHASE 2 custom skill scoping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("filters GET /api/skills to global catalog + session owner custom skills only", async () => {
    mockGetSessionUser.mockResolvedValueOnce(null);
    mockPrisma.skill.findMany.mockResolvedValueOnce([]);
    await getSkills(new Request("https://pathfinder.local/api/skills"));
    expect(mockPrisma.skill.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { createdByUserId: null },
      })
    );

    mockGetSessionUser.mockResolvedValueOnce({
      userId: "user_b",
      email: "b@test.edu",
      name: "User B",
    });
    mockPrisma.skill.findMany.mockResolvedValueOnce([]);
    await getSkills(new Request("https://pathfinder.local/api/skills"));
    expect(mockPrisma.skill.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          OR: [{ createdByUserId: null }, { createdByUserId: "user_b" }],
        },
      })
    );
  });

  it("assigns createdByUserId on custom skills and isolates different users' custom skills", async () => {
    mockPrisma.userSkill.findMany.mockResolvedValueOnce([]);
    mockPrisma.skill.findFirst.mockResolvedValueOnce(null);
    // Slug "zig" is already owned by user_a, so user_b must get a separate scoped custom skill
    mockPrisma.skill.findUnique
      .mockResolvedValueOnce({
        id: "skill_zig_a",
        name: "Zig",
        slug: "zig",
        createdByUserId: "user_a",
      })
      .mockResolvedValueOnce({ id: "skill_zig_a" });

    mockPrisma.skill.create.mockResolvedValueOnce({
      id: "skill_zig_b",
      name: "Zig",
      slug: "zig-user_b-ts",
      createdByUserId: "user_b",
    });
    mockPrisma.userSkill.upsert.mockResolvedValueOnce({});

    await syncUserSkills("user_b", [{ name: "Zig", selfLevel: 1 }]);

    expect(mockPrisma.skill.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "Zig",
          createdByUserId: "user_b",
        }),
      })
    );
    expect(mockPrisma.userSkill.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_skillId: { userId: "user_b", skillId: "skill_zig_b" } },
      })
    );
  });
});

describe("PHASE 2 AiCache TTL, cleanup pruning, and Gemini model fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetCleanupScheduleForTests();
    resetModelNotFoundWarningsForTests();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("treats expired AiCache entries as misses and triggers delete cleanup", async () => {
    const now = new Date("2026-12-11T10:00:00.000Z");
    expect(
      isAiCacheEntryExpired(
        {
          createdAt: new Date("2026-12-10T00:00:00.000Z"),
          expiresAt: new Date("2026-12-11T09:59:59.000Z"),
        },
        now
      )
    ).toBe(true);
    expect(
      isAiCacheEntryExpired(
        {
          createdAt: new Date("2026-12-11T09:00:00.000Z"),
          expiresAt: new Date("2026-12-11T11:00:00.000Z"),
        },
        now
      )
    ).toBe(false);

    mockPrisma.aiCache.findUnique.mockResolvedValueOnce({
      key: "expired-key",
      feature: "test",
      output: { ok: true },
      createdAt: new Date(Date.now() - 100_000),
      expiresAt: new Date(Date.now() - 10_000),
    });
    mockPrisma.aiCache.delete.mockResolvedValueOnce({});

    const hit = await getCachedAiOutput("expired-key", z.object({ ok: z.boolean() }));
    expect(hit).toBeNull();
    expect(mockPrisma.aiCache.delete).toHaveBeenCalledWith({
      where: { key: "expired-key" },
    });
  });

  it("prunes expired AiCache, expired QuizSession, and old Activity rows and throttles repeats", async () => {
    mockPrisma.aiCache.deleteMany.mockResolvedValueOnce({ count: 3 });
    mockPrisma.quizSession.deleteMany.mockResolvedValueOnce({ count: 2 });
    mockPrisma.activity.deleteMany.mockResolvedValueOnce({ count: 5 });

    const refNow = new Date("2026-12-11T10:00:00.000Z");
    const first = await pruneExpiredRecords({ now: refNow, force: false });

    expect(first).toEqual({
      skipped: false,
      aiCacheDeleted: 3,
      quizSessionsDeleted: 2,
      activitiesDeleted: 5,
    });
    expect(mockPrisma.aiCache.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.quizSession.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.activity.deleteMany).toHaveBeenCalledTimes(1);

    // Immediate non-forced call is throttled
    const throttled = await pruneExpiredRecords({
      now: new Date(refNow.getTime() + 60_000),
      force: false,
    });
    expect(throttled.skipped).toBe(true);
    expect(mockPrisma.aiCache.deleteMany).toHaveBeenCalledTimes(1);
  });

  it("logs once and falls back deterministically when GEMINI_MODEL is not found", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-fake-key");
    vi.stubEnv("GEMINI_MODEL", "nonexistent-gemini-model");

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    mockPrisma.aiCache.findUnique.mockResolvedValue(null);

    const notFoundErr = Object.assign(new Error("models/nonexistent-gemini-model is not found"), {
      status: 404,
    });
    mockInteractionsCreate.mockRejectedValue(notFoundErr);

    const schema = z.object({ ok: z.boolean() });
    const res1 = await callGeminiStructured({
      feature: "test_not_found_1",
      cacheInput: { n: 1 },
      systemInstruction: "Sys",
      userPrompt: "Usr",
      schema,
      fallback: () => ({ ok: false }),
    });
    const res2 = await callGeminiStructured({
      feature: "test_not_found_2",
      cacheInput: { n: 2 },
      systemInstruction: "Sys",
      userPrompt: "Usr",
      schema,
      fallback: () => ({ ok: false }),
    });

    expect(res1.source).toBe("fallback");
    expect(res2.source).toBe("fallback");
    const modelNotFoundLogs = warnSpy.mock.calls.filter((c) =>
      String(c[0]).includes("[AI_MODEL_NOT_FOUND]")
    );
    expect(modelNotFoundLogs).toHaveLength(1);
  });
});
