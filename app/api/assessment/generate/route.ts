import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import { callGeminiStructured } from "@/lib/ai/client";
import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { buildStudentContext } from "@/lib/ai/sanitize";
import { AssessmentQuestionsSchema } from "@/lib/ai/schemas";
import { buildAssessmentPrompt } from "@/lib/ai/prompts/assessment";
import { scheduleLazyCleanup } from "@/lib/cleanup";
import { fallbackAssessmentQuestions } from "@/lib/ai/fallback";
import {
  getInitialDifficulty,
  sanitizeQuizQuestionForClient,
} from "@/lib/core/quiz";
import quizBankJson from "@/prisma/seed-data/quiz-bank.json";

const generateAssessmentSchema = z
  .object({
    roleId: z.string().optional(),
    skillSlugs: z.array(z.string()).optional(),
  })
  .optional();

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const raw = await request.json().catch(() => ({}));
    const body = generateAssessmentSchema.parse(raw) ?? {};

    const rate = await checkAiRateLimit(session.userId);
    if (!rate.allowed) {
      return apiError(
        "RATE_LIMITED",
        `Rate limit reached. Try again in ${rate.retryAfterSeconds}s.`,
        429
      );
    }

    const { context } = await buildStudentContext(session.userId);
    const resolvedRoleId = body.roleId || context.goal.targetRoleId;
    const role = resolvedRoleId
      ? await prisma.role.findFirst({
          where: { OR: [{ id: resolvedRoleId }, { slug: resolvedRoleId }] },
          include: {
            roleSkills: {
              include: { skill: true },
              orderBy: [{ weight: "desc" }, { requiredLevel: "desc" }],
            },
          },
        })
      : await prisma.role.findFirst({
          include: {
            roleSkills: {
              include: { skill: true },
              orderBy: [{ weight: "desc" }, { requiredLevel: "desc" }],
            },
          },
        });

    if (!role) {
      return apiError("NOT_FOUND", "No role found to generate assessment.", 404);
    }

    const selfBySlug = new Map(
      context.skills.map((s) => [s.slug.toLowerCase(), s.selfLevel])
    );

    const roleSkillsFiltered = body.skillSlugs?.length
      ? role.roleSkills.filter((rs) =>
          body.skillSlugs!.includes(rs.skill.slug)
        )
      : role.roleSkills.slice(0, 7);

    const targetSkills = roleSkillsFiltered.map((rs) => ({
      name: rs.skill.name,
      slug: rs.skill.slug,
      selfLevel: selfBySlug.get(rs.skill.slug) ?? 0,
      requiredLevel: rs.requiredLevel,
    }));

    const prompt = buildAssessmentPrompt({
      student: context,
      roleName: role.name,
      targetSkills,
    });

    const aiResult = await callGeminiStructured({
      feature: "assessment_generate",
      cacheInput: {
        roleId: role.id,
        targetSkills: targetSkills.map((s) => `${s.slug}:${s.selfLevel}`),
      },
      systemInstruction: prompt.systemInstruction,
      userPrompt: prompt.userPrompt,
      schema: AssessmentQuestionsSchema,
      fallback: () =>
        fallbackAssessmentQuestions({
          roleName: role.name,
          targetSkills,
        }),
    });

    const slugBySkillName = new Map(
      role.roleSkills.map((rs) => [rs.skill.name.toLowerCase(), rs.skill.slug])
    );

    // Augment with static quiz-bank items per skill so adaptive step-up/down has multi-difficulty depth
    const bankPool = (
      quizBankJson as {
        skillSlug: string;
        difficulty: "easy" | "medium" | "hard";
        question: string;
        options: string[];
        correctIndex: number;
        explanation: string;
      }[]
    )
      .filter((q) => targetSkills.some((t) => t.slug === q.skillSlug))
      .map((q, idx) => ({
        id: `bank-${q.skillSlug}-${idx}`,
        skillSlug: q.skillSlug,
        skillName:
          targetSkills.find((t) => t.slug === q.skillSlug)?.name ?? q.skillSlug,
        difficulty: q.difficulty,
        question: q.question,
        options: q.options.slice(0, 4),
        correctIndex: q.correctIndex,
        explanation: q.explanation,
      }));

    const normalizedQuestions = aiResult.data.questions.map((q, idx) => {
      const skillSlug =
        slugBySkillName.get(q.skill.toLowerCase()) ??
        targetSkills.find((t) =>
          q.skill.toLowerCase().includes(t.name.toLowerCase())
        )?.slug ??
        targetSkills[idx % Math.max(1, targetSkills.length)]?.slug ??
        "python";
      return {
        id: q.id || `ai-${idx + 1}`,
        skillSlug,
        skillName:
          targetSkills.find((t) => t.slug === skillSlug)?.name ?? q.skill,
        difficulty: q.difficulty,
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
      };
    });

    // Deduplicate question text across AI + bank pool
    const seenTexts = new Set(normalizedQuestions.map((q) => q.question));
    const fullPool = [
      ...normalizedQuestions,
      ...bankPool.filter((b) => !seenTexts.has(b.question)),
    ];

    scheduleLazyCleanup();
    const quizSession = await prisma.quizSession.create({
      data: {
        userId: session.userId,
        roleId: role.id,
        questions: fullPool as Prisma.InputJsonValue,
        submitted: false,
        expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      },
    });

    return NextResponse.json({
      quizSessionId: quizSession.id,
      role: {
        id: role.id,
        name: role.name,
        slug: role.slug,
      },
      targetSkills: targetSkills.map((t) => ({
        ...t,
        initialDifficulty: getInitialDifficulty(t.selfLevel),
      })),
      questions: normalizedQuestions.map(sanitizeQuizQuestionForClient),
      adaptivePool: fullPool.map(sanitizeQuizQuestionForClient),
      source: aiResult.source,
      latencyMs: aiResult.latencyMs,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
