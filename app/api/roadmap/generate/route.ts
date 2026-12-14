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
import { RoadmapGenerationSchema } from "@/lib/ai/schemas";
import { buildRoadmapPrompt } from "@/lib/ai/prompts/roadmap";
import { fallbackRoadmapGeneration } from "@/lib/ai/fallback";
import { loadUserRoleGapInputs } from "@/lib/gap-service";
import { getResourcesForSkill, type CuratedResource } from "@/lib/resources";
import {
  getActiveRoadmapPayload,
  persistRoadmapFromSpec,
} from "@/lib/roadmap-service";

const generateRoadmapSchema = z
  .object({
    roleId: z.string().optional(),
    hoursPerWeek: z.coerce.number().int().min(2).max(40).optional(),
    timelineWeeks: z.coerce.number().int().min(2).max(52).optional(),
    refresh: z.boolean().optional(),
  })
  .optional();

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const raw = await request.json().catch(() => ({}));
    const body = generateRoadmapSchema.parse(raw) ?? {};

    const rate = await checkAiRateLimit(session.userId);
    if (!rate.allowed) {
      return apiError(
        "RATE_LIMITED",
        `Rate limit reached. Try again in ${rate.retryAfterSeconds}s.`,
        429
      );
    }

    const [{ context, contextVersion }, inputs] = await Promise.all([
      buildStudentContext(session.userId),
      loadUserRoleGapInputs(session.userId, body.roleId),
    ]);

    if (!inputs.targetRole) {
      return apiError("NOT_FOUND", "Target role not found.", 404);
    }

    const hoursPerWeek = body.hoursPerWeek ?? inputs.profile?.hoursPerWeek ?? 10;
    const timelineWeeks = body.timelineWeeks ?? inputs.profile?.timelineWeeks ?? 12;

    // Persist confirmed budget/role back onto Profile
    await prisma.profile.updateMany({
      where: { userId: session.userId },
      data: {
        goalType: "known",
        targetRoleId: inputs.targetRole.id,
        hoursPerWeek,
        timelineWeeks,
        staleFlags: {
          ...((inputs.profile?.staleFlags as Record<string, unknown>) ?? {}),
          roadmap: false,
        } as Prisma.InputJsonValue,
      },
    });

    const computed = computeSkillGaps(
      inputs.toRequirements(inputs.targetRole),
      inputs.skillCoverage
    );
    const masteredSkills = computed.existingSkills.map((s) => s.name);

    const curatedResourcesBySkill: Record<string, CuratedResource[]> = {};
    for (const g of computed.gaps) {
      curatedResourcesBySkill[g.skillName] = getResourcesForSkill(g.skillSlug);
    }

    const prompt = buildRoadmapPrompt({
      student: {
        ...context,
        availability: { ...context.availability, hoursPerWeek, timelineWeeks },
      },
      roleName: inputs.targetRole.name,
      hoursPerWeek,
      timelineWeeks,
      orderedGaps: computed.gaps,
      masteredSkills,
      curatedResourcesBySkill,
    });

    const aiResult = await callGeminiStructured({
      feature: "roadmap_generate",
      cacheInput: {
        userId: session.userId,
        roleId: inputs.targetRole.id,
        hoursPerWeek,
        timelineWeeks,
        contextVersion,
      },
      systemInstruction: prompt.systemInstruction,
      userPrompt: prompt.userPrompt,
      schema: RoadmapGenerationSchema,
      bypassCache: Boolean(body.refresh),
      fallback: () =>
        fallbackRoadmapGeneration({
          roleName: inputs.targetRole!.name,
          roleSlug: inputs.targetRole!.slug,
          hoursPerWeek,
          timelineWeeks,
          orderedGaps: computed.gaps,
          masteredSkills,
        }),
    });

    const repaired = validateAndRepairRoadmap({
      roadmap: aiResult.data,
      hoursPerWeek,
      timelineWeeks,
      gaps: computed.gaps,
    });

    await persistRoadmapFromSpec({
      userId: session.userId,
      roleId: inputs.targetRole.id,
      hoursPerWeek,
      weeks: timelineWeeks,
      spec: repaired,
    });

    await prisma.activity.create({
      data: {
        userId: session.userId,
        type: "roadmap_generated",
        meta: {
          roleName: inputs.targetRole.name,
          hoursPerWeek,
          timelineWeeks,
        } as Prisma.InputJsonValue,
      },
    });

    const payload = await getActiveRoadmapPayload(session.userId);
    return NextResponse.json({
      ...payload,
      source: aiResult.source,
      latencyMs: aiResult.latencyMs,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
