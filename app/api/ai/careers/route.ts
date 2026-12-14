import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import { computeRoleFits } from "@/lib/core/fit";
import { callGeminiStructured } from "@/lib/ai/client";
import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { buildStudentContext } from "@/lib/ai/sanitize";
import { CareerRecommendationSchema } from "@/lib/ai/schemas";
import { buildCareerPrompt } from "@/lib/ai/prompts/careers";
import { fallbackCareerRecommendations } from "@/lib/ai/fallback";
import { clamp } from "@/lib/utils";

const careerRequestSchema = z
  .object({
    refresh: z.boolean().optional(),
    exploredRoleSlug: z.string().optional(),
    completedTryModuleRoleId: z.string().optional(),
  })
  .optional();

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const rawBody = await request.json().catch(() => ({}));
    const body = careerRequestSchema.parse(rawBody) ?? {};

    // Handle "Try-before-you-commit" intro completion for unsure students (award +25 XP once per role)
    if (body.completedTryModuleRoleId) {
      const exploredRole = await prisma.role.findUnique({
        where: { id: body.completedTryModuleRoleId },
      });
      if (exploredRole) {
        await prisma.$transaction(async (tx) => {
          const priorActivities = await tx.activity.findMany({
            where: { userId: session.userId, type: "try_module_done" },
            select: { meta: true },
          });
          const alreadyRewarded = priorActivities.some(
            (a) => (a.meta as { roleId?: string } | null)?.roleId === exploredRole.id
          );
          if (!alreadyRewarded) {
            await tx.activity.create({
              data: {
                userId: session.userId,
                type: "try_module_done",
                meta: {
                  roleId: exploredRole.id,
                  roleName: exploredRole.name,
                  category: exploredRole.category,
                } as Prisma.InputJsonValue,
              },
            });
            await tx.user.update({
              where: { id: session.userId },
              data: { xp: { increment: 25 } },
            });
          }
        });
      }
    }

    const rate = await checkAiRateLimit(session.userId);
    if (!rate.allowed) {
      return apiError(
        "RATE_LIMITED",
        `Rate limit reached. Try again in ${rate.retryAfterSeconds}s.`,
        429
      );
    }

    const [{ context, contextVersion }, roles, tryActivities, starterProjects] =
      await Promise.all([
        buildStudentContext(session.userId),
        prisma.role.findMany({
          include: {
            roleSkills: {
              include: { skill: true },
            },
          },
        }),
        prisma.activity.findMany({
          where: { userId: session.userId, type: "try_module_done" },
          orderBy: { createdAt: "desc" },
        }),
        prisma.project.findMany({
          where: { difficulty: "beginner" },
        }),
      ]);

    const exploredRoleIds = new Set(
      tryActivities
        .map((a) => (a.meta as { roleId?: string } | null)?.roleId)
        .filter((x): x is string => Boolean(x))
    );

    const roleForFits = roles.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      category: r.category,
      demandOutlook: r.demandOutlook,
      skills: r.roleSkills.map((rs) => ({
        skillId: rs.skillId,
        skillName: rs.skill.name,
        skillSlug: rs.skill.slug,
        requiredLevel: rs.requiredLevel,
        weight: rs.weight,
      })),
    }));

    const baselineFits = computeRoleFits(roleForFits, {
      degree: context.education.degree,
      branch: context.education.branch,
      interests: context.interests,
      goalType: context.goal.type,
      targetRoleId: context.goal.targetRoleId,
      skills: context.skills.map((s) => ({
        skillSlug: s.slug,
        skillName: s.name,
        selfLevel: s.selfLevel,
        assessedScore: s.assessedScore,
        finalScore: s.finalScore,
      })),
    }).map((fit) => {
      if (exploredRoleIds.has(fit.roleId)) {
        const boosted = clamp(fit.fitScore + 6, 0, 100);
        return {
          ...fit,
          fitScore: boosted,
          reasoning: `${fit.reasoning} Plus hands-on affinity from completing the Try-Before-You-Commit starter module.`,
        };
      }
      return fit;
    });
    baselineFits.sort((a, b) => b.fitScore - a.fitScore);

    const roleCatalogSummary = roles.map((r) => ({
      id: r.id,
      name: r.name,
      category: r.category,
      demandOutlook: r.demandOutlook,
      requiredSkills: r.roleSkills.map((rs) => rs.skill.name),
    }));

    const prompt = buildCareerPrompt({
      student: context,
      baselineFits,
      roleCatalogSummary,
    });

    const baselineById = new Map(baselineFits.map((b) => [b.roleId, b]));
    const roleById = new Map(roles.map((r) => [r.id, r]));

    const result = await callGeminiStructured({
      feature: "career_recommendations",
      cacheInput: {
        userId: session.userId,
        contextVersion,
        exploredCount: exploredRoleIds.size,
      },
      systemInstruction: prompt.systemInstruction,
      userPrompt: prompt.userPrompt,
      schema: CareerRecommendationSchema,
      bypassCache: Boolean(body.refresh),
      fallback: () =>
        fallbackCareerRecommendations({
          student: context,
          baselineFits,
        }),
    });

    // Enforce ±15 fitScore adjustment bound & canonical roleId grounding
    const groundedCareers = result.data.careers
      .map((c) => {
        const matchedRole =
          roleById.get(c.roleId) ??
          roles.find((r) => r.name.toLowerCase() === c.roleName.toLowerCase());
        if (!matchedRole) return null;
        const base = baselineById.get(matchedRole.id);
        const boundedFit = base
          ? clamp(c.fitScore, Math.max(0, base.fitScore - 15), Math.min(100, base.fitScore + 15))
          : clamp(c.fitScore, 0, 100);
        return {
          ...c,
          roleId: matchedRole.id,
          roleName: matchedRole.name,
          roleSlug: matchedRole.slug,
          category: matchedRole.category,
          fitScore: Math.round(boundedFit),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.fitScore - a.fitScore);

    // Clear stale careers flag
    const profile = await prisma.profile.findUnique({ where: { userId: session.userId } });
    if (profile?.staleFlags && typeof profile.staleFlags === "object") {
      const flags = { ...(profile.staleFlags as Record<string, unknown>), careers: false };
      await prisma.profile.update({
        where: { userId: session.userId },
        data: { staleFlags: flags as Prisma.InputJsonValue },
      });
    }

    // Build Try-Before-You-Commit modules for top 2 tracks
    const tryModules = groundedCareers.slice(0, 2).map((c) => {
      const roleObj = roleById.get(c.roleId);
      const starter =
        starterProjects.find((p) => p.roleCategory === roleObj?.category) ??
        starterProjects[0];
      return {
        roleId: c.roleId,
        roleName: c.roleName,
        roleSlug: c.roleSlug,
        completed: exploredRoleIds.has(c.roleId),
        introSummary:
          roleObj?.dayInLife ??
          `Spend 15 minutes exploring core ${c.roleName} workflows.`,
        miniProjectTitle: starter?.title ?? `${c.roleName} Starter Exercise`,
        miniProjectMilestones: Array.isArray(starter?.milestones)
          ? (starter.milestones as string[]).slice(0, 2)
          : ["Set up starter repo", "Complete one core working example"],
      };
    });

    return NextResponse.json({
      careers: groundedCareers,
      overallAdvice: result.data.overallAdvice,
      tryModules,
      goalType: context.goal.type,
      targetRoleId: context.goal.targetRoleId ?? null,
      source: result.source,
      latencyMs: result.latencyMs,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
