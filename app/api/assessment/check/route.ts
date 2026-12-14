import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import type { QuizQuestionItem } from "@/lib/core/quiz";

const checkAnswerSchema = z.object({
  quizSessionId: z.string().min(1),
  questionId: z.string().min(1),
  selectedIndex: z.number().int().min(0).max(3),
  practiceMode: z.boolean().default(false),
});

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const body = await request.json();
    const input = checkAnswerSchema.parse(body);

    const quizSession = await prisma.quizSession.findUnique({
      where: { id: input.quizSessionId },
    });

    if (!quizSession || quizSession.userId !== session.userId) {
      return apiError("NOT_FOUND", "Quiz session not found.", 404);
    }
    if (quizSession.submitted) {
      return apiError("BAD_REQUEST", "Quiz session has already been submitted.", 400);
    }
    if (quizSession.expiresAt && quizSession.expiresAt.getTime() < Date.now()) {
      return apiError("BAD_REQUEST", "Quiz session has expired.", 400);
    }

    const sessionQuestions = Array.isArray(quizSession.questions)
      ? (quizSession.questions as unknown as QuizQuestionItem[])
      : [];
    const question = sessionQuestions.find((q) => q.id === input.questionId);
    if (!question) {
      return apiError("NOT_FOUND", "Question not found in quiz session.", 404);
    }

    const recorded =
      quizSession.recordedAnswers &&
      typeof quizSession.recordedAnswers === "object" &&
      !Array.isArray(quizSession.recordedAnswers)
        ? { ...(quizSession.recordedAnswers as Record<string, number>) }
        : {};

    // First submitted selection per questionId locks server-side so practice reveal cannot be gamed
    const lockedSelection =
      typeof recorded[question.id] === "number"
        ? recorded[question.id]
        : input.selectedIndex;

    if (recorded[question.id] === undefined) {
      recorded[question.id] = lockedSelection;
      await prisma.quizSession.update({
        where: { id: quizSession.id },
        data: { recordedAnswers: recorded as Prisma.InputJsonValue },
      });
    }

    const isCorrect = lockedSelection === question.correctIndex;

    return NextResponse.json({
      questionId: question.id,
      lockedSelectedIndex: lockedSelection,
      isCorrect,
      ...(input.practiceMode
        ? {
            correctIndex: question.correctIndex,
            explanation: question.explanation,
          }
        : {}),
    });
  } catch (err) {
    return handleApiError(err);
  }
});
