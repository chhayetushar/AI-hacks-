import { NextResponse, type NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import { syncUserBadges } from "@/lib/badge-service";
import { loadUserRoleGapInputs } from "@/lib/gap-service";
import { logger } from "@/lib/logger";
import { analyzeGithubProjectRepo } from "@/lib/project-analysis-service";
import { isValidHttpUrl } from "@/lib/utils";

const statusSchema = z.object({
  status: z.enum(["not_started", "in_progress", "completed"]),
  githubUrl: z
    .string()
    .trim()
    .max(300)
    .refine((val) => val === "" || isValidHttpUrl(val), {
      message: "GitHub URL must be a valid http or https URL.",
    })
    .transform((val) => (val === "" ? null : val))
    .optional()
    .nullable(),
  notes: z.string().trim().max(1500).optional().nullable(),
  reanalyze: z.boolean().optional(),
  customProject: z
    .object({
      title: z.string(),
      difficulty: z.string(),
      skillsPracticed: z.array(z.string()),
      techStack: z.array(z.string()),
      estimatedHours: z.number(),
    })
    .optional(),
});

export const PATCH = withApiContext(async function PATCH(
  request: NextRequest,
  ctx: RouteContext<"/api/projects/[id]/status">
) {
  try {
    const session = await requireSessionUser();
    const { id } = await ctx.params;
    const body = await request.json();
    const input = statusSchema.parse(body);

    const seedProject = await prisma.project.findUnique({ where: { id } });
    const existingByUserProjectId = await prisma.userProject.findFirst({
      where: { id, userId: session.userId },
      include: { project: true },
    });

    let previousStatus = "not_started";
    let previousGithubUrl: string | null = null;
    let saved;

    if (seedProject) {
      const existing = await prisma.userProject.findFirst({
        where: { userId: session.userId, projectId: seedProject.id },
      });
      previousStatus = existing?.status ?? "not_started";
      previousGithubUrl = existing?.githubUrl ?? null;

      if (existing) {
        saved = await prisma.userProject.update({
          where: { id: existing.id },
          data: {
            status: input.status,
            githubUrl:
              input.githubUrl !== undefined ? input.githubUrl : existing.githubUrl,
            notes: input.notes !== undefined ? input.notes : existing.notes,
            startedAt:
              input.status !== "not_started"
                ? existing.startedAt ?? new Date()
                : existing.startedAt,
            completedAt:
              input.status === "completed" ? existing.completedAt ?? new Date() : null,
          },
        });
      } else {
        saved = await prisma.userProject.create({
          data: {
            userId: session.userId,
            projectId: seedProject.id,
            status: input.status,
            githubUrl: input.githubUrl ?? null,
            notes: input.notes ?? null,
            startedAt: input.status !== "not_started" ? new Date() : null,
            completedAt: input.status === "completed" ? new Date() : null,
          },
        });
      }
    } else if (existingByUserProjectId) {
      previousStatus = existingByUserProjectId.status;
      previousGithubUrl = existingByUserProjectId.githubUrl ?? null;
      saved = await prisma.userProject.update({
        where: { id: existingByUserProjectId.id },
        data: {
          status: input.status,
          githubUrl:
            input.githubUrl !== undefined
              ? input.githubUrl
              : existingByUserProjectId.githubUrl,
          notes:
            input.notes !== undefined ? input.notes : existingByUserProjectId.notes,
          completedAt:
            input.status === "completed"
              ? existingByUserProjectId.completedAt ?? new Date()
              : null,
        },
      });
    } else if (input.customProject) {
      const customRows = await prisma.userProject.findMany({
        where: { userId: session.userId, projectId: null },
      });
      const existingCustom = customRows.find(
        (up) =>
          (up.customJson as { title?: string } | null)?.title?.toLowerCase() ===
          input.customProject!.title.toLowerCase()
      );
      if (existingCustom) {
        previousStatus = existingCustom.status;
        previousGithubUrl = existingCustom.githubUrl ?? null;
        saved = await prisma.userProject.update({
          where: { id: existingCustom.id },
          data: {
            status: input.status,
            githubUrl:
              input.githubUrl !== undefined
                ? input.githubUrl
                : existingCustom.githubUrl,
            notes: input.notes !== undefined ? input.notes : existingCustom.notes,
            completedAt: input.status === "completed" ? new Date() : null,
          },
        });
      } else {
        saved = await prisma.userProject.create({
          data: {
            userId: session.userId,
            customJson: input.customProject as Prisma.InputJsonValue,
            status: input.status,
            githubUrl: input.githubUrl ?? null,
            notes: input.notes ?? null,
            startedAt: input.status !== "not_started" ? new Date() : null,
            completedAt: input.status === "completed" ? new Date() : null,
          },
        });
      }
    } else {
      return apiError("NOT_FOUND", "Project not found.", 404);
    }

    // Non-blocking GitHub repository verification & analysis when URL is added/changed or re-analyze requested
    const effectiveGithubUrl = saved.githubUrl?.trim() || null;
    const githubUrlChanged = effectiveGithubUrl !== (previousGithubUrl?.trim() || null);
    const shouldAnalyzeRepo =
      Boolean(effectiveGithubUrl) &&
      (githubUrlChanged || Boolean(input.reanalyze) || !saved.repoAnalysis);

    if (!effectiveGithubUrl && (saved.repoAnalysis || saved.repoAnalyzedAt)) {
      saved = await prisma.userProject.update({
        where: { id: saved.id },
        data: {
          repoAnalysis: Prisma.DbNull,
          repoAnalyzedAt: null,
        },
      });
    } else if (shouldAnalyzeRepo && effectiveGithubUrl) {
      try {
        const inputs = await loadUserRoleGapInputs(session.userId);
        const roleName = inputs.targetRole?.name ?? "Software Engineer";
        const targetRoleSkills =
          inputs.targetRole?.roleSkills.map((rs) => rs.skill.name) ?? [];
        const projectTitle =
          seedProject?.title ??
          input.customProject?.title ??
          (saved.customJson as { title?: string } | null)?.title ??
          "Portfolio Project";

        const analysis = await analyzeGithubProjectRepo({
          userId: session.userId,
          githubUrl: effectiveGithubUrl,
          roleName,
          targetRoleSkills,
          projectTitle,
          bypassCache: Boolean(input.reanalyze),
        });

        saved = await prisma.userProject.update({
          where: { id: saved.id },
          data: {
            repoAnalysis: analysis as unknown as Prisma.InputJsonValue,
            repoAnalyzedAt: new Date(),
          },
        });
      } catch (analysisErr) {
        logger.warn("[GITHUB_ANALYZER_NONBLOCKING]", {
          error:
            analysisErr instanceof Error
              ? analysisErr.message
              : "unknown error",
        });
      }
    }

    // Award XP + capped skill bump (+5 up to 85) when newly completed
    let unlockedBadges: { code: string; name: string }[] = [];
    if (previousStatus !== "completed" && input.status === "completed") {
      const practicedSkills: string[] = seedProject
        ? (seedProject.skills as string[])
        : input.customProject?.skillsPracticed ?? [];

      if (practicedSkills.length > 0) {
        const dbSkills = await prisma.skill.findMany({
          where: {
            name: { in: practicedSkills },
            OR: [{ createdByUserId: null }, { createdByUserId: session.userId }],
          },
        });
        for (const sk of dbSkills) {
          const existingUs = await prisma.userSkill.findUnique({
            where: {
              userId_skillId: { userId: session.userId, skillId: sk.id },
            },
          });
          const nextScore = Math.min(85, (existingUs?.finalScore ?? 25) + 5);
          await prisma.userSkill.upsert({
            where: {
              userId_skillId: { userId: session.userId, skillId: sk.id },
            },
            update: { finalScore: nextScore },
            create: {
              userId: session.userId,
              skillId: sk.id,
              selfLevel: 1,
              finalScore: nextScore,
            },
          });
        }
      }

      await Promise.all([
        prisma.activity.create({
          data: {
            userId: session.userId,
            type: "project_done",
            meta: {
              title: seedProject?.title ?? input.customProject?.title ?? "Project",
            } as Prisma.InputJsonValue,
          },
        }),
        prisma.user.update({
          where: { id: session.userId },
          data: { xp: { increment: 75 } },
        }),
      ]);

      unlockedBadges = await syncUserBadges(session.userId);
    }

    return NextResponse.json({
      userProject: saved,
      unlockedBadges,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
