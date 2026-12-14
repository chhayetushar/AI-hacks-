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
import { InterviewEvaluationSchema } from "@/lib/ai/schemas";
import { buildInterviewEvalPrompt } from "@/lib/ai/prompts/interview";
import { fallbackInterviewEvaluation } from "@/lib/ai/fallback";
import { syncUserBadges } from "@/lib/badge-service";

const evalSchema = z.object({
  questionId: z.string().optional(),
  customQuestion: z.string().trim().min(5).max(300).optional(),
  answer: z.string().trim().min(10, "Write at least a couple of sentences to evaluate.").max(2500),
});

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const body = await request.json();
    const input = evalSchema.parse(body);

    const rate = await checkAiRateLimit(session.userId);
    if (!rate.allowed) {
      return apiError("RATE_LIMITED", `Rate limit reached. Retry in ${rate.retryAfterSeconds}s.`, 429);
    }

    const [{ context }, questionRecord] = await Promise.all([
      buildStudentContext(session.userId),
      input.questionId
        ? prisma.interviewQuestion.findUnique({
            where: { id: input.questionId },
            include: { role: true },
          })
        : Promise.resolve(null),
    ]);

    const questionText =
      questionRecord?.question ??
      input.customQuestion ??
      "Walk me through a technical challenge you solved in one of your projects.";
    const category = questionRecord?.category ?? "technical";
    const idealPoints = Array.isArray(questionRecord?.idealPoints)
      ? (questionRecord.idealPoints as string[])
      : ["Clear problem statement", "Concrete technical reasoning", "Measurable outcome"];
    const roleName =
      questionRecord?.role?.name ?? context.goal.targetRole ?? "Software Engineer";

    const prompt = buildInterviewEvalPrompt({
      student: context,
      roleName,
      question: questionText,
      category,
      idealPoints,
      answer: input.answer,
    });

    const aiResult = await callGeminiStructured({
      feature: "interview_evaluate",
      cacheInput: {
        questionText,
        answer: input.answer,
      },
      systemInstruction: prompt.systemInstruction,
      userPrompt: prompt.userPrompt,
      schema: InterviewEvaluationSchema,
      fallback: () =>
        fallbackInterviewEvaluation({
          answer: input.answer,
          idealPoints,
        }),
    });

    const attempt = await prisma.interviewAttempt.create({
      data: {
        userId: session.userId,
        questionId: questionRecord?.id ?? null,
        customQuestion: questionRecord ? null : questionText,
        answer: input.answer,
        score: aiResult.data.score,
        feedback: aiResult.data as Prisma.InputJsonValue,
      },
    });

    await Promise.all([
      prisma.activity.create({
        data: {
          userId: session.userId,
          type: "interview",
          meta: { score: aiResult.data.score, question: questionText } as Prisma.InputJsonValue,
        },
      }),
      prisma.user.update({
        where: { id: session.userId },
        data: { xp: { increment: 25 } },
      }),
    ]);

    const unlockedBadges = await syncUserBadges(session.userId);

    return NextResponse.json({
      attemptId: attempt.id,
      evaluation: aiResult.data,
      unlockedBadges,
      source: aiResult.source,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
