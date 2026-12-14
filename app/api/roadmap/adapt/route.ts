import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import { computeSkillGaps } from "@/lib/core/gaps";
import { validateAndRepairRoadmap } from "@/lib/core/roadmap";
import { callGeminiStructured } from "@/lib/ai/client";
import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { buildStudentContext } from "@/lib/ai/sanitize";
import { RoadmapAdaptationSchema } from "@/lib/ai/schemas";
import { buildAdaptRoadmapPrompt } from "@/lib/ai/prompts/adapt";
import { fallbackAdaptRoadmap } from "@/lib/ai/fallback";
import { loadUserRoleGapInputs } from "@/lib/gap-service";
import { getResourcesForSkill, type CuratedResource } from "@/lib/resources";
import {
  getActiveRoadmapPayload,
  persistRoadmapFromSpec,
} from "@/lib/roadmap-service";

const adaptSchema = z
  .object({
    paceMode: z.enum(["ahead", "behind", "rebalance"]).default("rebalance"),
    note: z.string().max(300).optional(),
    hoursPerWeek: z.coerce.number().int().min(2).max(40).optional(),
  })
  .optional();

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const raw = await request.json().catch(() => ({}));
    const body = adaptSchema.parse(raw) ?? { paceMode: "rebalance" as const };

    const rate = await checkAiRateLimit(session.userId);
    if (!rate.allowed) {
      return apiError(
        "RATE_LIMITED",
        `Rate limit reached. Try again in ${rate.retryAfterSeconds}s.`,
        429
      );
    }

    const activeRoadmap = await prisma.roadmap.findFirst({
      where: { userId: session.userId, active: true },
      include: {
        role: true,
        tasks: {
          include: { skill: true },
          orderBy: [{ weekNumber: "asc" }, { orderIndex: "asc" }],
        },
      },
    });

    if (!activeRoadmap) {
      return apiError(
        "BAD_REQUEST",
        "Generate an initial roadmap before adapting it.",
        400
      );
    }

    const [{ context }, inputs] = await Promise.all([
      buildStudentContext(session.userId),
      loadUserRoleGapInputs(session.userId, activeRoadmap.roleId),
    ]);

    const role = inputs.targetRole ?? activeRoadmap.role;
    const targetRoleFull = inputs.roles.find((r) => r.id === role.id) ?? inputs.targetRole;
    if (!targetRoleFull) {
      return apiError("NOT_FOUND", "Role metadata missing.", 404);
    }

    const computed = computeSkillGaps(
      inputs.toRequirements(targetRoleFull),
      inputs.skillCoverage
    );
    const masteredSkills = computed.existingSkills.map((s) => s.name);

    const hoursPerWeek = body.hoursPerWeek ?? activeRoadmap.hoursPerWeek;
    const timelineWeeks = activeRoadmap.weeks;

    const completedTasks = activeRoadmap.tasks
      .filter((t) => t.done)
      .map((t) => ({
        weekNumber: t.weekNumber,
        title: t.title,
        skill: t.skill?.name ?? "General",
      }));

    const remainingTasks = activeRoadmap.tasks
      .filter((t) => !t.done && !t.skipped)
      .map((t) => ({
        weekNumber: t.weekNumber,
        title: t.title,
        skill: t.skill?.name ?? "General",
        estimatedHours: t.estimatedHours,
      }));

    const paceNote =
      body.note?.trim() ||
      (body.paceMode === "ahead"
        ? "Student is ahead of schedule and ready for deeper projects sooner."
        : body.paceMode === "behind"
          ? "Student needs more breathing room and consolidated priorities."
          : "Rebalance remaining weeks around current skill progress.");

    const curatedResourcesBySkill: Record<string, CuratedResource[]> = {};
    for (const g of computed.gaps) {
      curatedResourcesBySkill[g.skillName] = getResourcesForSkill(g.skillSlug);
    }

    const prompt = buildAdaptRoadmapPrompt({
      student: context,
      roleName: targetRoleFull.name,
      hoursPerWeek,
      timelineWeeks,
      paceNote,
      completedTasks,
      remainingTasks,
      orderedGaps: computed.gaps,
      curatedResourcesBySkill,
    });

    const overdueCount = remainingTasks.filter(
      (t) =>
        t.weekNumber <
        Math.max(
          1,
          Math.ceil(
            (Date.now() - activeRoadmap.createdAt.getTime()) /
              (7 * 24 * 60 * 60 * 1000)
          )
        )
    ).length;

    const aiResult = await callGeminiStructured({
      feature: "roadmap_adapt",
      cacheInput: {
        roadmapId: activeRoadmap.id,
        doneCount: completedTasks.length,
        paceMode: body.paceMode,
        hoursPerWeek,
        note: paceNote,
      },
      systemInstruction: prompt.systemInstruction,
      userPrompt: prompt.userPrompt,
      schema: RoadmapAdaptationSchema,
      bypassCache: true,
      fallback: () =>
        fallbackAdaptRoadmap({
          roleName: targetRoleFull.name,
          roleSlug: targetRoleFull.slug,
          hoursPerWeek,
          timelineWeeks,
          paceNote,
          completedCount: completedTasks.length,
          overdueCount,
          orderedGaps: computed.gaps,
          masteredSkills,
        }),
    });

    const repaired = validateAndRepairRoadmap({
      roadmap: aiResult.data.roadmap,
      hoursPerWeek,
      timelineWeeks,
      gaps: computed.gaps,
    });

    const completedTitleSet = new Set(
      completedTasks.map((c) => c.title.toLowerCase())
    );
    const preservedDoneTasks = activeRoadmap.tasks
      .filter((t) => t.done)
      .map((t) => ({
        weekNumber: t.weekNumber,
        orderIndex: t.orderIndex,
        title: t.title,
        description: t.description,
        type: t.type,
        skillId: t.skillId,
        estimatedHours: t.estimatedHours,
        resources: t.resources as Prisma.InputJsonValue,
        doneAt: t.doneAt,
        hoursSpent: t.hoursSpent,
      }));

    await persistRoadmapFromSpec({
      userId: session.userId,
      roleId: targetRoleFull.id,
      hoursPerWeek,
      weeks: timelineWeeks,
      spec: repaired,
      changesExplanation: aiResult.data.changesExplanation,
      completedTitles: completedTitleSet,
      preservedDoneTasks,
    });

    await prisma.profile.updateMany({
      where: { userId: session.userId },
      data: {
        hoursPerWeek,
        staleFlags: {
          ...((inputs.profile?.staleFlags as Record<string, unknown>) ?? {}),
          roadmap: false,
        } as Prisma.InputJsonValue,
      },
    });

    const payload = await getActiveRoadmapPayload(session.userId);
    return NextResponse.json({
      ...payload,
      changesExplanation: aiResult.data.changesExplanation,
      source: aiResult.source,
      latencyMs: aiResult.latencyMs,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
