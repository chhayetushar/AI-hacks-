import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GithubIntegrationError,
  parseGithubRepoUrl,
  type GithubRepoSummary,
} from "@/lib/integrations/github";
import { fallbackRepoAnalysis } from "@/lib/ai/fallback";

const { mockAiCacheFindUnique, mockAiCacheUpsert } = vi.hoisted(() => ({
  mockAiCacheFindUnique: vi.fn(),
  mockAiCacheUpsert: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    aiCache: {
      findUnique: mockAiCacheFindUnique,
      upsert: mockAiCacheUpsert,
    },
  },
}));

import { fetchRepoSummary } from "@/lib/integrations/github";

describe("STEP 3 GitHub portfolio analyzer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    mockAiCacheFindUnique.mockReset();
    mockAiCacheUpsert.mockReset();
  });

  it("parses valid GitHub URLs and rejects SSRF / non-GitHub / malformed inputs", () => {
    expect(parseGithubRepoUrl("https://github.com/vercel/next.js")).toEqual({
      owner: "vercel",
      repo: "next.js",
      canonicalUrl: "https://github.com/vercel/next.js",
    });
    expect(parseGithubRepoUrl("https://github.com/a-user/my_repo.git/")).toEqual({
      owner: "a-user",
      repo: "my_repo",
      canonicalUrl: "https://github.com/a-user/my_repo",
    });
    expect(
      parseGithubRepoUrl("https://github.com/org1/repo-name/tree/main/src/index.ts?foo=1")
    ).toEqual({
      owner: "org1",
      repo: "repo-name",
      canonicalUrl: "https://github.com/org1/repo-name",
    });

    // Rejections
    expect(parseGithubRepoUrl("http://github.com/vercel/next.js")).toBeNull();
    expect(parseGithubRepoUrl("https://gitlab.com/user/repo")).toBeNull();
    expect(parseGithubRepoUrl("https://api.github.com/repos/a/b")).toBeNull();
    expect(parseGithubRepoUrl("https://169.254.169.254/latest/meta-data")).toBeNull();
    expect(parseGithubRepoUrl("javascript:alert(1)")).toBeNull();
    expect(parseGithubRepoUrl("https://user:pass@github.com/a/b")).toBeNull();
    expect(parseGithubRepoUrl("https://github.com:8443/a/b")).toBeNull();
    expect(parseGithubRepoUrl("https://github.com/only-owner")).toBeNull();
    expect(parseGithubRepoUrl("https://github.com/features/copilot")).toBeNull();
  });

  it("scores strong vs weak repos deterministically via fallbackRepoAnalysis", () => {
    const refDate = new Date("2026-12-10T00:00:00Z");

    const strongRepo: GithubRepoSummary = {
      owner: "student",
      repo: "churn-api",
      canonicalUrl: "https://github.com/student/churn-api",
      description: "FastAPI ML prediction service with Python scikit-learn pipelines",
      primaryLanguage: "Python",
      languages: { Python: 42000, Dockerfile: 900 },
      stars: 12,
      forks: 2,
      pushedAt: "2026-12-05T12:00:00Z",
      recentCommitCount: 24,
      topLevelFiles: ["src", "tests", "Dockerfile", "requirements.txt", "LICENSE", ".github"],
      hasTests: true,
      hasLicense: true,
      hasCi: true,
      hasDocker: true,
      readmeText:
        "# Customer Churn Prediction API\n\n## Setup & Installation\nRun pytest and docker build.\n" +
        "Detailed explanation of scikit-learn ColumnTransformer pipeline and FastAPI validation. ".repeat(15),
      fetchedAt: refDate.toISOString(),
    };

    const weakRepo: GithubRepoSummary = {
      owner: "student",
      repo: "scratch",
      canonicalUrl: "https://github.com/student/scratch",
      description: "",
      primaryLanguage: null,
      languages: {},
      stars: 0,
      forks: 0,
      pushedAt: "2024-01-01T00:00:00Z",
      recentCommitCount: 0,
      topLevelFiles: ["notes.txt"],
      hasTests: false,
      hasLicense: false,
      hasCi: false,
      hasDocker: false,
      readmeText: "",
      fetchedAt: refDate.toISOString(),
    };

    const strongResult = fallbackRepoAnalysis({
      roleName: "AI/ML Engineer",
      targetRoleSkills: ["Python", "Scikit-learn", "FastAPI", "Docker"],
      projectTitle: "Churn API",
      repoSummary: strongRepo,
      referenceDate: refDate,
    });
    const weakResult = fallbackRepoAnalysis({
      roleName: "AI/ML Engineer",
      targetRoleSkills: ["Python", "Scikit-learn", "FastAPI", "Docker"],
      projectTitle: "Scratch",
      repoSummary: weakRepo,
      referenceDate: refDate,
    });

    const strongSum =
      strongResult.rubric.readmeClarity +
      strongResult.rubric.structure +
      strongResult.rubric.activity +
      strongResult.rubric.techRelevance;
    expect(strongResult.qualityScore).toBe(strongSum);
    expect(strongResult.qualityScore).toBeGreaterThan(80);
    expect(weakResult.qualityScore).toBeLessThan(25);
    expect(strongResult.resumeBullets.length).toBeGreaterThanOrEqual(3);
    expect(strongResult.resumeBullets.length).toBeLessThanOrEqual(4);
    expect(strongResult.detectedStack).toContain("Python");
    expect(strongResult.detectedStack).toContain("Docker");
  });

  it("handles 404, 403 rate limits, network errors, and 1h cache cleanly in fetchRepoSummary", async () => {
    mockAiCacheFindUnique.mockResolvedValue(null);

    // 404 Not Found
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Not Found" }), { status: 404 })
    );
    await expect(fetchRepoSummary("student", "private-repo")).rejects.toMatchObject({
      name: "GithubIntegrationError",
      code: "NOT_FOUND",
    } satisfies Partial<GithubIntegrationError>);

    // 403 Rate Limited
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
        status: 403,
        headers: { "retry-after": "45" },
      })
    );
    await expect(fetchRepoSummary("student", "rate-limited")).rejects.toMatchObject({
      name: "GithubIntegrationError",
      code: "RATE_LIMITED",
      retryAfterSeconds: 45,
    } satisfies Partial<GithubIntegrationError>);

    // Network failure
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(fetchRepoSummary("student", "offline")).rejects.toMatchObject({
      name: "GithubIntegrationError",
      code: "NETWORK_ERROR",
    } satisfies Partial<GithubIntegrationError>);

    // Full successful fetch + README truncation
    const longReadme = "A".repeat(7500);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/languages")) {
        return new Response(JSON.stringify({ TypeScript: 9000 }), { status: 200 });
      }
      if (url.includes("/commits?")) {
        return new Response(JSON.stringify([{}, {}, {}]), { status: 200 });
      }
      if (url.endsWith("/contents")) {
        return new Response(
          JSON.stringify([{ name: "src" }, { name: "tests" }, { name: "LICENSE" }]),
          { status: 200 }
        );
      }
      if (url.endsWith("/readme")) {
        return new Response(longReadme, {
          status: 200,
          headers: { "content-type": "text/plain" },
        });
      }
      return new Response(
        JSON.stringify({
          description: "Portfolio app",
          language: "TypeScript",
          stargazers_count: 5,
          forks_count: 1,
          pushed_at: "2026-12-01T00:00:00Z",
        }),
        { status: 200 }
      );
    });

    const summary = await fetchRepoSummary("student", "valid-repo");
    expect(summary.recentCommitCount).toBe(3);
    expect(summary.hasTests).toBe(true);
    expect(summary.hasLicense).toBe(true);
    expect(summary.readmeText.length).toBe(6000);
    expect(mockAiCacheUpsert).toHaveBeenCalledTimes(1);

    // 1-hour cache hit avoids calling fetch
    mockAiCacheFindUnique.mockResolvedValueOnce({
      key: "cached",
      feature: "github_repo_summary",
      output: summary,
      createdAt: new Date(),
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockClear();
    const cachedSummary = await fetchRepoSummary("student", "valid-repo");
    expect(cachedSummary.canonicalUrl).toBe("https://github.com/student/valid-repo");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
