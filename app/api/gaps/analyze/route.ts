import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import { computeSkillGaps } from "@/lib/core/gaps";
import { callGeminiStructured } from "@/lib/ai/client";
import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { buildStudentContext } from "@/lib/ai/sanitize";
import { GapAnalysisSchema } from "@/lib/ai/schemas";
import { buildGapAnalysisPrompt } from "@/lib/ai/prompts/gaps";
import { fallbackGapAnalysis } from "@/lib/ai/fallback";
import {
  buildSimulatorAndComparison,
  loadUserRoleGapInputs,
} from "@/lib/gap-service";

const analyzeSchema = z
  .object({
    roleId: z.string().optional(),
    compareRoleId: z.string().optional(),
    refresh: z.boolean().optional(),
  })
  .optional();

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const raw = await request.json().catch(() => ({}));
    const body = analyzeSchema.parse(raw) ?? {};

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
      return apiError("NOT_FOUND", "No target role found.", 404);
    }

    const reqs = inputs.toRequirements(inputs.targetRole);
    const computed = computeSkillGaps(reqs, inputs.skillCoverage);

    const prompt = buildGapAnalysisPrompt({
      student: context,
      roleName: inputs.targetRole.name,
      computed,
    });

    const aiResult = await callGeminiStructured({
      feature: "gap_analysis",
      cacheInput: {
        userId: session.userId,
        roleId: inputs.targetRole.id,
        contextVersion,
      },
      systemInstruction: prompt.systemInstruction,
      userPrompt: prompt.userPrompt,
      schema: GapAnalysisSchema,
      bypassCache: Boolean(body.refresh),
      fallback: () =>
        fallbackGapAnalysis({
          roleName: inputs.targetRole!.name,
          computed,
        }),
    });

    // Lock deterministic math from code while preserving AI explanations
    const aiBySkill = new Map(
      aiResult.data.gaps.map((g) => [g.skill.toLowerCase(), g])
    );

    const mergedOutput = {
      targetRole: inputs.targetRole.name,
      readinessScore: computed.readinessScore,
      existingSkills: computed.existingSkills.map((e) => ({
        name: e.name,
        level: e.level,
        evidence: e.evidence,
      })),
      gaps: computed.gaps.map((g) => {
        const aiGap = aiBySkill.get(g.skillName.toLowerCase());
        return {
          skill: g.skillName,
          skillSlug: g.skillSlug,
          currentLevel: g.currentLevel,
          requiredLevel: g.requiredLevel,
          priority: g.priority,
          whyItMatters:
            aiGap?.whyItMatters ??
            `Important competency for ${inputs.targetRole!.name} execution.`,
          estimatedHours: g.estimatedHours,
        };
      }),
      mainGapSummary: aiResult.data.mainGapSummary || computed.mainGapSummary,
      recommendedNextStep: aiResult.data.recommendedNextStep,
    };

    const report = await prisma.gapReport.create({
      data: {
        userId: session.userId,
        roleId: inputs.targetRole.id,
        readiness: computed.readinessScore,
        data: mergedOutput as Prisma.InputJsonValue,
      },
    });

    const extras = await buildSimulatorAndComparison({
      userId: session.userId,
      targetRole: inputs.targetRole,
      roles: inputs.roles,
      skillCoverage: inputs.skillCoverage,
      toRequirements: inputs.toRequirements,
      compareRoleId: body.compareRoleId,
      profile: inputs.profile,
    });
    await extras.clearStaleFlag();

    return NextResponse.json({
      reportId: report.id,
      role: {
        id: inputs.targetRole.id,
        name: inputs.targetRole.name,
        slug: inputs.targetRole.slug,
      },
      analysis: mergedOutput,
      simulation: extras.simulation,
      simulatorInputs: extras.simulatorInputs,
      comparison: extras.comparison,
      roles: inputs.roles.map((r) => ({ id: r.id, name: r.name, slug: r.slug })),
      source: aiResult.source,
      latencyMs: aiResult.latencyMs,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
