import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { getSecretKey } from "@/lib/session-token";
import { isSafeInternalRedirect } from "@/lib/validators/auth";
import { isValidHttpUrl } from "@/lib/utils";
import {
  gradeQuizSessionAnswers,
  sanitizeQuizQuestionForClient,
  type QuizQuestionItem,
} from "@/lib/core/quiz";

const { mockInteractionsCreate } = vi.hoisted(() => ({
  mockInteractionsCreate: vi.fn(),
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: class MockGoogleGenAI {
    interactions = {
      create: mockInteractionsCreate,
    };
  },
}));

vi.mock("@/lib/ai/cache", () => ({
  buildAiCacheKey: () => "test-cache-key",
  getCachedAiOutput: async () => null,
  setCachedAiOutput: async () => {},
}));

import { callGeminiStructured } from "@/lib/ai/client";

describe("STEP 1 security & reliability fixes", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    mockInteractionsCreate.mockReset();
  });

  it("enforces strong JWT_SECRET in production and permits dev fallback locally", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("JWT_SECRET", "");
    expect(() => getSecretKey()).toThrow(/JWT_SECRET/);

    vi.stubEnv("JWT_SECRET", "short-secret");
    expect(() => getSecretKey()).toThrow(/JWT_SECRET/);

    vi.stubEnv("JWT_SECRET", "super-strong-production-secret-32-chars");
    expect(getSecretKey().length).toBeGreaterThanOrEqual(16);

    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("JWT_SECRET", "");
    expect(getSecretKey().length).toBeGreaterThan(0);
  });

  it("rejects unsafe ?next= redirect targets while allowing relative internal paths", () => {
    expect(isSafeInternalRedirect("/dashboard")).toBe(true);
    expect(isSafeInternalRedirect("/careers/ai-ml-engineer?tab=fit")).toBe(true);

    expect(isSafeInternalRedirect(null)).toBe(false);
    expect(isSafeInternalRedirect("//evil.com")).toBe(false);
    expect(isSafeInternalRedirect("/\\evil.com")).toBe(false);
    expect(isSafeInternalRedirect("https://evil.com")).toBe(false);
    expect(isSafeInternalRedirect("javascript:alert(1)")).toBe(false);
    expect(isSafeInternalRedirect("/%2f/evil.com")).toBe(false);
    expect(isSafeInternalRedirect("/path\\sub")).toBe(false);
  });

  it("validates githubUrl schemes strictly to http/https", () => {
    expect(isValidHttpUrl("https://github.com/student/project")).toBe(true);
    expect(isValidHttpUrl("http://localhost:3000/repo")).toBe(true);

    expect(isValidHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isValidHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isValidHttpUrl("ftp://github.com/repo")).toBe(false);
    expect(isValidHttpUrl("not a url")).toBe(false);
  });

  it("strips answer keys for client and grades quiz sessions purely server-side", () => {
    const serverPool: QuizQuestionItem[] = [
      {
        id: "q1",
        skillSlug: "python",
        skillName: "Python",
        difficulty: "medium",
        question: "What does list.append do?",
        options: ["Adds to end", "Adds to start", "Sorts", "Deletes"],
        correctIndex: 0,
        explanation: "append mutates list in place by adding at the end.",
      },
      {
        id: "q2",
        skillSlug: "sql",
        skillName: "SQL",
        difficulty: "hard",
        question: "Which clause filters grouped rows?",
        options: ["WHERE", "HAVING", "ORDER BY", "LIMIT"],
        correctIndex: 1,
        explanation: "HAVING filters aggregates after GROUP BY.",
      },
    ];

    const pub = sanitizeQuizQuestionForClient(serverPool[0]);
    expect("correctIndex" in pub).toBe(false);
    expect("explanation" in pub).toBe(false);
    expect(pub.id).toBe("q1");

    const graded = gradeQuizSessionAnswers({
      sessionQuestions: serverPool,
      submissions: [
        { questionId: "q1", selectedIndex: 0 },
        { questionId: "q1", selectedIndex: 0 }, // duplicate ignored
        { questionId: "unknown-q", selectedIndex: 0 }, // forged question ignored
        { questionId: "q2", selectedIndex: 0 }, // wrong
      ],
      selfLevelBySlug: { python: 2, sql: 1 },
    });

    expect(graded.verifiedAnswers).toHaveLength(2);
    expect(graded.overallScore).toBe(50);
    expect(graded.bySkill.find((s) => s.skillSlug === "python")?.assessedScore).toBe(100);
    expect(graded.bySkill.find((s) => s.skillSlug === "sql")?.assessedScore).toBe(0);
  });

  it("retries callGeminiStructured when Gemini returns malformed JSON (SyntaxError)", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-fake-key-for-unit-test");
    const sampleSchema = z.object({ message: z.string() });

    mockInteractionsCreate
      .mockResolvedValueOnce({ output_text: "{ invalid json response" })
      .mockResolvedValueOnce({ output_text: '{"message":"ok"}' });

    const res = await callGeminiStructured({
      feature: "test_retry",
      cacheInput: { x: 1 },
      systemInstruction: "Return JSON",
      userPrompt: "Test",
      schema: sampleSchema,
      fallback: () => ({ message: "fallback" }),
    });

    expect(mockInteractionsCreate).toHaveBeenCalledTimes(2);
    expect(res.source).toBe("ai");
    expect(res.data).toEqual({ message: "ok" });
  });
});
