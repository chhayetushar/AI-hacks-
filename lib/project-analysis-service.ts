import { callGeminiStructured } from "@/lib/ai/client";
import { fallbackRepoAnalysis } from "@/lib/ai/fallback";
import { buildRepoAnalysisPrompt } from "@/lib/ai/prompts/repo-analysis";
import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { RepoAnalysisSchema, type RepoAnalysisOutput } from "@/lib/ai/schemas";
import {
  fetchRepoSummary,
  GithubIntegrationError,
  parseGithubRepoUrl,
  type GithubRepoSummary,
} from "@/lib/integrations/github";

export interface StoredRepoAnalysis {
  status:
    | "verified"
    | "rate_limited"
    | "not_found"
    | "invalid_github_url"
    | "error";
  canonicalUrl: string;
  analyzedAt: string;
  source?: "ai" | "cache" | "fallback";
  errorMessage?: string;
  retryAfterSeconds?: number;
  qualityScore?: number;
  rubric?: RepoAnalysisOutput["rubric"];
  strengths?: string[];
  improvements?: string[];
  detectedStack?: string[];
  resumeBullets?: string[];
  repoMetrics?: {
    owner: string;
    repo: string;
    description: string;
    primaryLanguage: string | null;
    languages: Record<string, number>;
    stars: number;
    forks: number;
    pushedAt: string | null;
    recentCommitCount: number;
    hasTests: boolean;
    hasLicense: boolean;
    hasCi: boolean;
    hasDocker: boolean;
  };
}

function extractMetricsSnapshot(
  summary: GithubRepoSummary
): StoredRepoAnalysis["repoMetrics"] {
  return {
    owner: summary.owner,
    repo: summary.repo,
    description: summary.description,
    primaryLanguage: summary.primaryLanguage,
    languages: summary.languages,
    stars: summary.stars,
    forks: summary.forks,
    pushedAt: summary.pushedAt,
    recentCommitCount: summary.recentCommitCount,
    hasTests: summary.hasTests,
    hasLicense: summary.hasLicense,
    hasCi: summary.hasCi,
    hasDocker: summary.hasDocker,
  };
}

export async function analyzeGithubProjectRepo(params: {
  userId: string;
  githubUrl: string;
  roleName: string;
  targetRoleSkills: string[];
  projectTitle: string;
  bypassCache?: boolean;
}): Promise<StoredRepoAnalysis> {
  const analyzedAt = new Date().toISOString();
  const parsed = parseGithubRepoUrl(params.githubUrl);
  if (!parsed) {
    return {
      status: "invalid_github_url",
      canonicalUrl: params.githubUrl,
      analyzedAt,
      errorMessage:
        "Use a valid https://github.com/<owner>/<repo> URL to verify this repository.",
    };
  }

  const rate = await checkAiRateLimit(params.userId);
  if (!rate.allowed) {
    return {
      status: "rate_limited",
      canonicalUrl: parsed.canonicalUrl,
      analyzedAt,
      retryAfterSeconds: rate.retryAfterSeconds,
      errorMessage: `AI & analysis rate limit reached. Try again in ${rate.retryAfterSeconds}s.`,
    };
  }

  let repoSummary: GithubRepoSummary;
  try {
    repoSummary = await fetchRepoSummary(parsed.owner, parsed.repo, {
      bypassCache: params.bypassCache,
    });
  } catch (err) {
    if (err instanceof GithubIntegrationError) {
      if (err.code === "NOT_FOUND") {
        return {
          status: "not_found",
          canonicalUrl: parsed.canonicalUrl,
          analyzedAt,
          errorMessage:
            "Repository not found or private on GitHub. Make it public or check the owner/repo spelling.",
        };
      }
      if (err.code === "RATE_LIMITED") {
        return {
          status: "rate_limited",
          canonicalUrl: parsed.canonicalUrl,
          analyzedAt,
          retryAfterSeconds: err.retryAfterSeconds,
          errorMessage:
            "GitHub REST API rate limit reached. Wait a few minutes or set GITHUB_TOKEN.",
        };
      }
      return {
        status: "error",
        canonicalUrl: parsed.canonicalUrl,
        analyzedAt,
        errorMessage: err.message,
      };
    }
    return {
      status: "error",
      canonicalUrl: parsed.canonicalUrl,
      analyzedAt,
      errorMessage: "Unexpected error while fetching GitHub repository.",
    };
  }

  try {
    const prompt = buildRepoAnalysisPrompt({
      roleName: params.roleName,
      targetRoleSkills: params.targetRoleSkills,
      projectTitle: params.projectTitle,
      repoSummary,
    });

    const aiResult = await callGeminiStructured({
      feature: "repo_analysis",
      cacheInput: {
        canonicalUrl: repoSummary.canonicalUrl,
        pushedAt: repoSummary.pushedAt,
        recentCommitCount: repoSummary.recentCommitCount,
        roleName: params.roleName,
        readmeLength: repoSummary.readmeText.length,
      },
      systemInstruction: prompt.systemInstruction,
      userPrompt: prompt.userPrompt,
      schema: RepoAnalysisSchema,
      bypassCache: Boolean(params.bypassCache),
      fallback: () =>
        fallbackRepoAnalysis({
          roleName: params.roleName,
          targetRoleSkills: params.targetRoleSkills,
          projectTitle: params.projectTitle,
          repoSummary,
        }),
    });

    return {
      status: "verified",
      canonicalUrl: repoSummary.canonicalUrl,
      analyzedAt,
      source: aiResult.source,
      repoMetrics: extractMetricsSnapshot(repoSummary),
      ...aiResult.data,
    };
  } catch {
    const fb = fallbackRepoAnalysis({
      roleName: params.roleName,
      targetRoleSkills: params.targetRoleSkills,
      projectTitle: params.projectTitle,
      repoSummary,
    });
    return {
      status: "verified",
      canonicalUrl: repoSummary.canonicalUrl,
      analyzedAt,
      source: "fallback",
      repoMetrics: extractMetricsSnapshot(repoSummary),
      ...fb,
    };
  }
}
