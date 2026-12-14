import { z } from "zod";
import { buildAiCacheKey, isAiCacheEntryExpired, setCachedAiOutput } from "@/lib/ai/cache";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";

const GITHUB_API_BASE = "https://api.github.com";
const REQUEST_TIMEOUT_MS = 8_000;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const MAX_README_CHARS = 6_000;

const OWNER_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;
const REPO_RE = /^[a-zA-Z0-9._-]{1,100}$/;

const RESERVED_OWNER_PATHS = new Set([
  "features",
  "enterprise",
  "pricing",
  "topics",
  "collections",
  "trending",
  "events",
  "marketplace",
  "explore",
  "settings",
  "organizations",
  "login",
  "signup",
  "about",
  "search",
  "sponsors",
]);

export type GithubErrorCode =
  | "INVALID_URL"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "NETWORK_ERROR"
  | "API_ERROR";

export class GithubIntegrationError extends Error {
  readonly code: GithubErrorCode;
  readonly status?: number;
  readonly retryAfterSeconds?: number;

  constructor(
    code: GithubErrorCode,
    message: string,
    opts?: { status?: number; retryAfterSeconds?: number }
  ) {
    super(message);
    this.name = "GithubIntegrationError";
    this.code = code;
    this.status = opts?.status;
    this.retryAfterSeconds = opts?.retryAfterSeconds;
  }
}

export interface ParsedGithubRepo {
  owner: string;
  repo: string;
  canonicalUrl: string;
}

export const GithubRepoSummarySchema = z.object({
  owner: z.string(),
  repo: z.string(),
  canonicalUrl: z.string(),
  description: z.string(),
  primaryLanguage: z.string().nullable(),
  languages: z.record(z.string(), z.number()),
  stars: z.number(),
  forks: z.number(),
  pushedAt: z.string().nullable(),
  recentCommitCount: z.number(),
  topLevelFiles: z.array(z.string()),
  hasTests: z.boolean(),
  hasLicense: z.boolean(),
  hasCi: z.boolean(),
  hasDocker: z.boolean(),
  readmeText: z.string(),
  fetchedAt: z.string(),
});

export type GithubRepoSummary = z.infer<typeof GithubRepoSummarySchema>;

/**
 * Strictly validate and normalize GitHub repository URLs to `https://github.com/<owner>/<repo>`.
 * Rejects non-HTTPS schemes, non-github.com hosts, credentials, custom ports, and malformed segments
 * to prevent SSRF. Strips trailing `.git`, trailing slashes, and extra path segments (`/tree/main`, etc.).
 */
export function parseGithubRepoUrl(rawUrl: string): ParsedGithubRepo | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.hostname.toLowerCase() !== "github.com") return null;
  if (parsed.port !== "" || parsed.username !== "" || parsed.password !== "") {
    return null;
  }

  const segments = parsed.pathname.split("/").filter(Boolean);
  if (segments.length < 2) return null;

  const owner = segments[0];
  let repo = segments[1];
  if (repo.toLowerCase().endsWith(".git")) {
    repo = repo.slice(0, -4);
  }

  if (
    !OWNER_RE.test(owner) ||
    RESERVED_OWNER_PATHS.has(owner.toLowerCase()) ||
    !REPO_RE.test(repo) ||
    repo === "." ||
    repo === ".."
  ) {
    return null;
  }

  return {
    owner,
    repo,
    canonicalUrl: `https://github.com/${owner}/${repo}`,
  };
}

function buildGithubHeaders(rawAccept = "application/vnd.github+json"): HeadersInit {
  const headers: Record<string, string> = {
    Accept: rawAccept,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "PathFinder-AI-Portfolio-Analyzer",
  };
  const token = getEnv().GITHUB_TOKEN;
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function parseRetryAfter(res: Response): number | undefined {
  const retryAfterHeader = res.headers.get("retry-after");
  if (retryAfterHeader) {
    const secs = Number(retryAfterHeader);
    if (Number.isFinite(secs) && secs > 0) return Math.ceil(secs);
  }
  const resetHeader = res.headers.get("x-ratelimit-reset");
  if (resetHeader) {
    const resetUnix = Number(resetHeader);
    if (Number.isFinite(resetUnix) && resetUnix > 0) {
      const diff = Math.ceil(resetUnix - Date.now() / 1000);
      if (diff > 0) return diff;
    }
  }
  return undefined;
}

async function githubFetch(url: string, accept?: string): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      headers: buildGithubHeaders(accept),
      signal: controller.signal,
    });

    if (res.status === 404) {
      throw new GithubIntegrationError(
        "NOT_FOUND",
        "GitHub repository was not found or is private.",
        { status: 404 }
      );
    }

    if (res.status === 403 || res.status === 429) {
      const retryAfterSeconds = parseRetryAfter(res);
      throw new GithubIntegrationError(
        "RATE_LIMITED",
        "GitHub API rate limit reached or access denied.",
        { status: res.status, retryAfterSeconds }
      );
    }

    if (!res.ok) {
      throw new GithubIntegrationError(
        "API_ERROR",
        `GitHub API responded with status ${res.status}.`,
        { status: res.status }
      );
    }

    return res;
  } catch (err) {
    if (err instanceof GithubIntegrationError) {
      throw err;
    }
    const isAbort =
      err instanceof Error &&
      (err.name === "AbortError" || err.name === "TimeoutError");
    throw new GithubIntegrationError(
      "NETWORK_ERROR",
      isAbort
        ? "GitHub API request timed out after 8 seconds."
        : "Network error while contacting GitHub API."
    );
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchReadmeSafe(owner: string, repo: string): Promise<string> {
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme`;
  try {
    const res = await githubFetch(url, "application/vnd.github.raw+json");
    const contentType = res.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const json = (await res.json()) as { content?: string; encoding?: string };
      if (json.content && json.encoding === "base64") {
        const decoded = Buffer.from(json.content, "base64").toString("utf8");
        return decoded.slice(0, MAX_README_CHARS);
      }
      return "";
    }
    const text = await res.text();
    return text.slice(0, MAX_README_CHARS);
  } catch (err) {
    if (err instanceof GithubIntegrationError && err.code === "NOT_FOUND") {
      return "";
    }
    if (err instanceof GithubIntegrationError && err.code === "RATE_LIMITED") {
      throw err;
    }
    return "";
  }
}

/**
 * Fetch repository metadata, language breakdown, recent commits (last 90 days),
 * top-level file tree, and README content via GitHub REST API with 1-hour AiCache reuse.
 */
export async function fetchRepoSummary(
  owner: string,
  repo: string,
  opts?: { bypassCache?: boolean }
): Promise<GithubRepoSummary> {
  if (
    !OWNER_RE.test(owner) ||
    !REPO_RE.test(repo) ||
    repo === "." ||
    repo === ".."
  ) {
    throw new GithubIntegrationError(
      "INVALID_URL",
      "Invalid GitHub owner or repository name."
    );
  }

  const cacheKey = buildAiCacheKey("github_repo_summary", {
    owner: owner.toLowerCase(),
    repo: repo.toLowerCase(),
  });

  if (!opts?.bypassCache) {
    try {
      const cached = await prisma.aiCache.findUnique({ where: { key: cacheKey } });
      if (
        cached &&
        !isAiCacheEntryExpired(cached, new Date(), CACHE_TTL_MS)
      ) {
        const parsed = GithubRepoSummarySchema.safeParse(cached.output);
        if (parsed.success) {
          return parsed.data;
        }
      }
    } catch {
      // Cache read failures are non-fatal
    }
  }

  const encodedOwner = encodeURIComponent(owner);
  const encodedRepo = encodeURIComponent(repo);
  const baseRepoUrl = `${GITHUB_API_BASE}/repos/${encodedOwner}/${encodedRepo}`;

  // Fetch core metadata first so 404/private/rate-limit surfaces cleanly
  const repoRes = await githubFetch(baseRepoUrl);
  const repoJson = (await repoRes.json()) as {
    description?: string | null;
    language?: string | null;
    stargazers_count?: number;
    forks_count?: number;
    pushed_at?: string | null;
    license?: { spdx_id?: string | null; name?: string | null } | null;
  };

  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();

  const [langsRes, commitsRes, contentsRes, readmeText] = await Promise.all([
    githubFetch(`${baseRepoUrl}/languages`).catch((err) => {
      if (err instanceof GithubIntegrationError && err.code === "RATE_LIMITED") {
        throw err;
      }
      return null;
    }),
    githubFetch(
      `${baseRepoUrl}/commits?since=${encodeURIComponent(ninetyDaysAgo)}&per_page=100`
    ).catch((err) => {
      if (err instanceof GithubIntegrationError && err.code === "RATE_LIMITED") {
        throw err;
      }
      return null;
    }),
    githubFetch(`${baseRepoUrl}/contents`).catch((err) => {
      if (err instanceof GithubIntegrationError && err.code === "RATE_LIMITED") {
        throw err;
      }
      return null;
    }),
    fetchReadmeSafe(owner, repo),
  ]);

  const languages = langsRes
    ? ((await langsRes.json().catch(() => ({}))) as Record<string, number>)
    : {};

  let recentCommitCount = 0;
  if (commitsRes) {
    const commitsArr = (await commitsRes.json().catch(() => [])) as unknown[];
    if (Array.isArray(commitsArr)) {
      recentCommitCount = commitsArr.length;
    }
  }

  let topLevelFiles: string[] = [];
  if (contentsRes) {
    const items = (await contentsRes.json().catch(() => [])) as {
      name?: string;
      type?: string;
    }[];
    if (Array.isArray(items)) {
      topLevelFiles = items
        .map((item) => item.name ?? "")
        .filter(Boolean)
        .slice(0, 60);
    }
  }

  const lowerFiles = topLevelFiles.map((f) => f.toLowerCase());
  const hasTests = lowerFiles.some(
    (f) =>
      f === "tests" ||
      f === "test" ||
      f === "__tests__" ||
      f.includes(".test.") ||
      f.includes(".spec.") ||
      f.startsWith("vitest.config") ||
      f === "pytest.ini" ||
      f === "jest.config.js" ||
      f === "jest.config.ts"
  );
  const hasLicense =
    Boolean(repoJson.license) ||
    lowerFiles.some((f) => f.startsWith("license"));
  const hasCi = lowerFiles.includes(".github");
  const hasDocker = lowerFiles.some(
    (f) => f === "dockerfile" || f.startsWith("docker-compose")
  );

  const summary: GithubRepoSummary = {
    owner,
    repo,
    canonicalUrl: `https://github.com/${owner}/${repo}`,
    description: (repoJson.description ?? "").trim(),
    primaryLanguage: repoJson.language ?? null,
    languages,
    stars: typeof repoJson.stargazers_count === "number" ? repoJson.stargazers_count : 0,
    forks: typeof repoJson.forks_count === "number" ? repoJson.forks_count : 0,
    pushedAt: repoJson.pushed_at ?? null,
    recentCommitCount,
    topLevelFiles,
    hasTests,
    hasLicense,
    hasCi,
    hasDocker,
    readmeText,
    fetchedAt: new Date().toISOString(),
  };

  await setCachedAiOutput(cacheKey, "github_repo_summary", summary, CACHE_TTL_MS);
  return summary;
}
