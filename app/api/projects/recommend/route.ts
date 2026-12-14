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
import { ProjectRecommendationsSchema } from "@/lib/ai/schemas";
import { buildProjectsPrompt } from "@/lib/ai/prompts/projects";
import { fallbackProjectRecommendations } from "@/lib/ai/fallback";
import { loadUserRoleGapInputs } from "@/lib/gap-service";

const reqSchema = z
  .object({
    refresh: z.boolean().optional(),
    difficultyFilter: z.enum(["all", "beginner", "intermediate", "advanced"]).optional(),
  })
  .optional();

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const raw = await request.json().catch(() => ({}));
    const body = reqSchema.parse(raw) ?? {};

    const rate = await checkAiRateLimit(session.userId);
    if (!rate.allowed) {
      return apiError("RATE_LIMITED", `Rate limit reached. Retry in ${rate.retryAfterSeconds}s.`, 429);
    }

    const [{ context, contextVersion }, inputs, seedProjects, userProjects] =
      await Promise.all([
        buildStudentContext(session.userId),
        loadUserRoleGapInputs(session.userId),
        prisma.project.findMany({ orderBy: { hours: "asc" } }),
        prisma.userProject.findMany({
          where: { userId: session.userId },
          include: { project: true },
        }),
      ]);

    const role = inputs.targetRole;
    if (!role) {
      return apiError("NOT_FOUND", "Target role not found.", 404);
    }

    const computedGaps = computeSkillGaps(
      inputs.toRequirements(role),
      inputs.skillCoverage
    );
    const topGaps = computedGaps.gaps.slice(0, 4).map((g) => g.skillName);

    const roleSeedProjects = seedProjects.filter(
      (p) => p.roleCategory.toLowerCase() === role.category.toLowerCase()
    );
    const seedTitles = roleSeedProjects.map((p) => p.title);

    const avgSkillScore =
      context.skills.length > 0
        ? context.skills.reduce((sum, s) => sum + (s.finalScore ?? 0), 0) /
          context.skills.length
        : 20;

    const prompt = buildProjectsPrompt({
      student: context,
      roleName: role.name,
      topGaps,
      seedCatalogTitles: seedTitles,
    });

    const aiResult = await callGeminiStructured({
      feature: "project_recommendations",
      cacheInput: {
        userId: session.userId,
        roleId: role.id,
        contextVersion,
      },
      systemInstruction: prompt.systemInstruction,
      userPrompt: prompt.userPrompt,
      schema: ProjectRecommendationsSchema,
      bypassCache: Boolean(body.refresh),
      fallback: () =>
        fallbackProjectRecommendations({
          roleCategory: role.category,
          roleName: role.name,
          topGaps,
          avgSkillScore,
        }),
    });

    const userProjectByProjectId = new Map(
      userProjects
        .filter((up) => up.projectId)
        .map((up) => [up.projectId!, up])
    );
    const seedByTitle = new Map(
      seedProjects.map((p) => [p.title.toLowerCase(), p])
    );

    const beginnerDone = userProjects.filter(
      (up) => up.status === "completed" && up.project?.difficulty === "beginner"
    ).length;
    const intermediateDone = userProjects.filter(
      (up) =>
        up.status === "completed" && up.project?.difficulty === "intermediate"
    ).length;

    const mergedAiCards = aiResult.data.projects.map((p, idx) => {
      const seedMatch = seedByTitle.get(p.title.toLowerCase());
      const tracked = seedMatch
        ? userProjectByProjectId.get(seedMatch.id)
        : userProjects.find(
            (up) =>
              (up.customJson as { title?: string } | null)?.title?.toLowerCase() ===
              p.title.toLowerCase()
          );

      return {
        id: seedMatch?.id ?? tracked?.id ?? `ai-proj-${idx}`,
        isSeedProject: Boolean(seedMatch),
        userProjectId: tracked?.id ?? null,
        title: seedMatch?.title ?? p.title,
        description: p.description,
        difficulty: seedMatch?.difficulty ?? p.difficulty,
        skillsPracticed: p.skillsPracticed,
        techStack: p.techStack,
        estimatedHours: seedMatch?.hours ?? p.estimatedHours,
        milestones: seedMatch
          ? (seedMatch.milestones as string[])
          : p.milestones,
        portfolioValue: seedMatch?.portfolioValue ?? p.portfolioValue,
        whyForYou: p.whyForYou,
        folderStructure:
          seedMatch?.folderStructure ||
          `${p.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}/\n  src/\n  tests/\n  README.md`,
        readmeTemplate:
          seedMatch?.readmeTemplate ||
          `# ${p.title}\n\n## Overview\n${p.portfolioValue}\n\n## Stack\n${p.techStack.join(", ")}`,
        status: tracked?.status ?? "not_started",
        githubUrl: tracked?.githubUrl ?? "",
        notes: tracked?.notes ?? "",
        repoAnalysis: tracked?.repoAnalysis ?? null,
        repoAnalyzedAt: tracked?.repoAnalyzedAt ?? null,
        lockedHint:
          p.difficulty === "intermediate" && beginnerDone === 0
            ? "Finish 1 beginner project to unlock intermediate recommendation bonus"
            : p.difficulty === "advanced" && intermediateDone === 0
              ? "Finish 1 intermediate project first for smoother capstone execution"
              : null,
      };
    });

    // Ensure all role seed projects are also browsable below
    const aiTitleSet = new Set(mergedAiCards.map((c) => c.title.toLowerCase()));
    const additionalCatalog = roleSeedProjects
      .filter((sp) => !aiTitleSet.has(sp.title.toLowerCase()))
      .map((sp) => {
        const tracked = userProjectByProjectId.get(sp.id);
        return {
          id: sp.id,
          isSeedProject: true,
          userProjectId: tracked?.id ?? null,
          title: sp.title,
          description: sp.portfolioValue,
          difficulty: sp.difficulty as "beginner" | "intermediate" | "advanced",
          skillsPracticed: sp.skills as string[],
          techStack: sp.stack as string[],
          estimatedHours: sp.hours,
          milestones: sp.milestones as string[],
          portfolioValue: sp.portfolioValue,
          whyForYou: `Curated ${role.name} portfolio project.`,
          folderStructure: sp.folderStructure,
          readmeTemplate: sp.readmeTemplate,
          status: tracked?.status ?? "not_started",
          githubUrl: tracked?.githubUrl ?? "",
          notes: tracked?.notes ?? "",
          repoAnalysis: tracked?.repoAnalysis ?? null,
          repoAnalyzedAt: tracked?.repoAnalyzedAt ?? null,
          lockedHint: null,
        };
      });

    return NextResponse.json({
      role: { id: role.id, name: role.name, category: role.category },
      unlockState: {
        beginnerDone,
        intermediateDone,
        unlockedIntermediate: beginnerDone >= 1,
        unlockedAdvanced: intermediateDone >= 1,
      },
      projects: [...mergedAiCards, ...additionalCatalog],
      source: aiResult.source,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
