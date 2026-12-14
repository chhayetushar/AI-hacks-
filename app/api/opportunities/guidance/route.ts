import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import { computeSkillGaps } from "@/lib/core/gaps";
import { callGeminiStructured } from "@/lib/ai/client";
import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { buildStudentContext } from "@/lib/ai/sanitize";
import { OpportunitiesGuidanceSchema } from "@/lib/ai/schemas";
import { buildOpportunitiesGuidancePrompt } from "@/lib/ai/prompts/opportunities";
import { fallbackOpportunitiesGuidance } from "@/lib/ai/fallback";
import { loadUserRoleGapInputs } from "@/lib/gap-service";

const reqSchema = z.object({ refresh: z.boolean().optional() }).optional();

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const raw = await request.json().catch(() => ({}));
    const body = reqSchema.parse(raw) ?? {};

    const rate = await checkAiRateLimit(session.userId);
    if (!rate.allowed) {
      return apiError("RATE_LIMITED", `Rate limit reached. Retry in ${rate.retryAfterSeconds}s.`, 429);
    }

    const [
      { context, contextVersion },
      inputs,
      userProjects,
      assessmentCount,
      interviewCount,
    ] = await Promise.all([
      buildStudentContext(session.userId),
      loadUserRoleGapInputs(session.userId),
      prisma.userProject.findMany({
        where: { userId: session.userId },
        include: { project: true },
      }),
      prisma.assessmentAttempt.count({ where: { userId: session.userId } }),
      prisma.interviewAttempt.count({ where: { userId: session.userId } }),
    ]);

    const role = inputs.targetRole;
    if (!role) {
      return apiError("NOT_FOUND", "Target role not found.", 404);
    }

    const computedGaps = computeSkillGaps(
      inputs.toRequirements(role),
      inputs.skillCoverage
    );
    const completedProjects = userProjects
      .filter((up) => up.status === "completed")
      .map((up) => {
        const analysis =
          up.repoAnalysis &&
          typeof up.repoAnalysis === "object" &&
          !Array.isArray(up.repoAnalysis)
            ? (up.repoAnalysis as {
                status?: string;
                detectedStack?: string[];
                resumeBullets?: string[];
                qualityScore?: number;
                canonicalUrl?: string;
              })
            : null;
        return {
          title:
            up.project?.title ??
            (up.customJson as { title?: string } | null)?.title ??
            "Portfolio Project",
          stack:
            analysis?.status === "verified" &&
            Array.isArray(analysis.detectedStack) &&
            analysis.detectedStack.length > 0
              ? analysis.detectedStack
              : up.project
                ? (up.project.stack as string[])
                : (up.customJson as { techStack?: string[] } | null)?.techStack ??
                  [],
          notes: up.notes,
          githubUrl: up.githubUrl,
          repoAnalysis:
            analysis?.status === "verified"
              ? {
                  status: analysis.status,
                  detectedStack: analysis.detectedStack,
                  resumeBullets: analysis.resumeBullets,
                  qualityScore: analysis.qualityScore,
                  canonicalUrl: analysis.canonicalUrl,
                }
              : null,
        };
      });

    const analyzedVersion = userProjects
      .map((up) => up.repoAnalyzedAt?.getTime() ?? 0)
      .join(",");

    const entryTitles = Array.isArray(role.entryTitles)
      ? (role.entryTitles as string[])
      : [`Junior ${role.name}`];
    const topGaps = computedGaps.gaps.slice(0, 3).map((g) => g.skillName);

    const prompt = buildOpportunitiesGuidancePrompt({
      student: context,
      roleName: role.name,
      readinessScore: computedGaps.readinessScore,
      completedProjects,
      entryTitles,
      topGaps,
    });

    const aiResult = await callGeminiStructured({
      feature: "opportunities_guidance",
      cacheInput: {
        userId: session.userId,
        roleId: role.id,
        contextVersion,
        completedCount: completedProjects.length,
        analyzedVersion,
      },
      systemInstruction: prompt.systemInstruction,
      userPrompt: prompt.userPrompt,
      schema: OpportunitiesGuidanceSchema,
      bypassCache: Boolean(body.refresh),
      fallback: () =>
        fallbackOpportunitiesGuidance({
          roleName: role.name,
          readinessScore: computedGaps.readinessScore,
          completedProjects,
          entryTitles,
          topGaps,
        }),
    });

    const checklist = [
      {
        id: "goal",
        label: `Locked target career goal (${role.name})`,
        done: Boolean(inputs.profile?.targetRoleId),
      },
      {
        id: "assess",
        label: "Completed adaptive skill assessment",
        done: assessmentCount > 0,
      },
      {
        id: "proj1",
        label: "Completed at least 1 portfolio project",
        done: completedProjects.length >= 1,
      },
      {
        id: "github",
        label: "Attached a GitHub repository link to a completed project",
        done: completedProjects.some((p) => Boolean(p.githubUrl?.trim())),
      },
      {
        id: "proj2",
        label: "Built 2+ role-aligned portfolio projects",
        done: completedProjects.length >= 2,
      },
      {
        id: "mock",
        label: "Completed at least 1 mock interview check",
        done: interviewCount > 0,
      },
    ];

    return NextResponse.json({
      role: { id: role.id, name: role.name },
      readinessScore: computedGaps.readinessScore,
      checklist,
      guidance: aiResult.data,
      source: aiResult.source,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
