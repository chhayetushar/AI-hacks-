import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import {
  classifyConfidenceDelta,
  computeBlendedSkillScore,
  gradeQuizSessionAnswers,
  type QuizQuestionItem,
  type SkillAssessmentOutcome,
} from "@/lib/core/quiz";
import { syncUserBadges } from "@/lib/badge-service";
import { scoreToLevelLabel, selfLevelToScore } from "@/lib/utils";

const submitSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("adaptive"),
    quizSessionId: z.string().min(1, "Quiz session ID is required"),
    roleId: z.string().min(1).optional(),
    answers: z
      .array(
        z.object({
          questionId: z.string().min(1),
          selectedIndex: z.number().int().min(0).max(3),
        })
      )
      .min(1, "Submit at least one answer"),
  }),
  z.object({
    mode: z.literal("quick"),
    roleId: z.string().min(1),
    idempotencyKey: z.string().trim().min(1).max(120).optional(),
  }),
]);

async function markAssessmentStaleFlags(
  tx: Prisma.TransactionClient,
  userId: string
) {
  const profile = await tx.profile.findUnique({
    where: { userId },
    select: { staleFlags: true },
  });
  if (!profile) return;
  const prevFlags =
    profile.staleFlags &&
    typeof profile.staleFlags === "object" &&
    !Array.isArray(profile.staleFlags)
      ? (profile.staleFlags as Record<string, unknown>)
      : {};
  await tx.profile.update({
    where: { userId },
    data: {
      staleFlags: {
        ...prevFlags,
        gaps: true,
        roadmap: true,
        updatedAt: new Date().toISOString(),
      } as Prisma.InputJsonValue,
    },
  });
}

function buildOutcomesFromAttempt(params: {
  attempt: {
    id: string;
    mode: string;
    overallScore: number;
    scoresBySkill: Prisma.JsonValue;
    answers: Prisma.JsonValue;
  };
  selfBySlug: Record<string, number>;
  roleSkills: {
    skill: { slug: string; name: string };
  }[];
}): SkillAssessmentOutcome[] {
  const scoresBySkill =
    params.attempt.scoresBySkill &&
    typeof params.attempt.scoresBySkill === "object" &&
    !Array.isArray(params.attempt.scoresBySkill)
      ? (params.attempt.scoresBySkill as Record<string, number>)
      : {};
  const rawAnswers = Array.isArray(params.attempt.answers)
    ? (params.attempt.answers as {
        skillSlug?: string;
        skillName?: string;
        selectedIndex?: number;
        correctIndex?: number;
      }[])
    : [];

  if (params.attempt.mode === "quick") {
    return params.roleSkills.map((rs) => {
      const slug = rs.skill.slug.toLowerCase();
      const selfLevel = params.selfBySlug[slug] ?? 0;
      const storedScore =
        typeof scoresBySkill[rs.skill.name] === "number"
          ? scoresBySkill[rs.skill.name]
          : selfLevelToScore(selfLevel);
      return {
        skillSlug: rs.skill.slug,
        skillName: rs.skill.name,
        selfLevel,
        selfScoreMapped: selfLevelToScore(selfLevel),
        assessedScore: storedScore,
        finalScore: storedScore,
        levelLabel: scoreToLevelLabel(storedScore),
        confidenceNote: "calibrated" as const,
        correctCount: 0,
        totalCount: 0,
      };
    });
  }

  const countsBySlug = new Map<string, { correct: number; total: number; name: string }>();
  for (const ans of rawAnswers) {
    if (!ans.skillSlug) continue;
    const key = ans.skillSlug.toLowerCase();
    const cur = countsBySlug.get(key) ?? {
      correct: 0,
      total: 0,
      name: ans.skillName ?? key,
    };
    cur.total += 1;
    if (ans.selectedIndex === ans.correctIndex) cur.correct += 1;
    countsBySlug.set(key, cur);
  }

  return Array.from(countsBySlug.entries()).map(([slug, stat]) => {
    const selfLevel = params.selfBySlug[slug] ?? 0;
    const assessedScore = scoresBySkill[stat.name] ?? 0;
    const finalScore = computeBlendedSkillScore(selfLevel, assessedScore);
    return {
      skillSlug: slug,
      skillName: stat.name,
      selfLevel,
      selfScoreMapped: selfLevelToScore(selfLevel),
      assessedScore,
      finalScore,
      levelLabel: scoreToLevelLabel(finalScore),
      confidenceNote: classifyConfidenceDelta(selfLevel, assessedScore),
      correctCount: stat.correct,
      totalCount: stat.total,
    };
  });
}

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const body = await request.json();
    const input = submitSchema.parse(body);

    const userSkills = await prisma.userSkill.findMany({
      where: { userId: session.userId },
      include: { skill: true },
    });
    const selfBySlug: Record<string, number> = {};
    const existingAssessedBySlug: Record<string, number | null> = {};
    for (const us of userSkills) {
      const slug = us.skill.slug.toLowerCase();
      selfBySlug[slug] = us.selfLevel;
      existingAssessedBySlug[slug] = us.assessedScore;
    }

    if (input.mode === "quick") {
      const role = await prisma.role.findFirst({
        where: { OR: [{ id: input.roleId }, { slug: input.roleId }] },
        include: {
          roleSkills: {
            include: { skill: true },
          },
        },
      });
      if (!role) {
        return apiError("NOT_FOUND", "Role not found.", 404);
      }

      if (input.idempotencyKey) {
        const existingQuickSession = await prisma.quizSession.findFirst({
          where: {
            id: input.idempotencyKey,
            userId: session.userId,
          },
        });
        if (existingQuickSession?.attemptId) {
          const prevAttempt = await prisma.assessmentAttempt.findUnique({
            where: { id: existingQuickSession.attemptId },
          });
          if (prevAttempt) {
            return NextResponse.json({
              attemptId: prevAttempt.id,
              mode: "quick",
              overallScore: prevAttempt.overallScore,
              bySkill: buildOutcomesFromAttempt({
                attempt: prevAttempt,
                selfBySlug,
                roleSkills: role.roleSkills,
              }),
              unlockedBadges: [],
              lessAccurateWarning: true,
              idempotent: true,
            });
          }
        }
      }

      const scoresBySkill: Record<string, number> = {};
      const bySkill = role.roleSkills.map((rs) => {
        const slug = rs.skill.slug.toLowerCase();
        const selfLevel = selfBySlug[slug] ?? 0;
        const score = computeBlendedSkillScore(
          selfLevel,
          existingAssessedBySlug[slug] ?? null
        );
        scoresBySkill[rs.skill.name] = score;
        return {
          skillSlug: rs.skill.slug,
          skillName: rs.skill.name,
          selfLevel,
          selfScoreMapped: selfLevelToScore(selfLevel),
          assessedScore: score,
          finalScore: score,
          levelLabel: scoreToLevelLabel(score),
          confidenceNote: "calibrated" as const,
          correctCount: 0,
          totalCount: 0,
        };
      });

      const overallScore =
        bySkill.length > 0
          ? Math.round(
              bySkill.reduce((sum, s) => sum + s.finalScore, 0) / bySkill.length
            )
          : 0;

      const quickResult = await prisma.$transaction(async (tx) => {
        if (input.idempotencyKey) {
          try {
            await tx.quizSession.create({
              data: {
                id: input.idempotencyKey,
                userId: session.userId,
                roleId: role.id,
                questions: [] as Prisma.InputJsonValue,
                submitted: true,
              },
            });
          } catch (e) {
            if (
              e instanceof Prisma.PrismaClientKnownRequestError &&
              e.code === "P2002"
            ) {
              const raceSession = await tx.quizSession.findFirst({
                where: { id: input.idempotencyKey, userId: session.userId },
              });
              if (raceSession?.attemptId) {
                const prevAttempt = await tx.assessmentAttempt.findUnique({
                  where: { id: raceSession.attemptId },
                });
                if (prevAttempt) {
                  return { attempt: prevAttempt, idempotent: true };
                }
              }
            }
            throw e;
          }
        }

        for (const rs of role.roleSkills) {
          const slug = rs.skill.slug.toLowerCase();
          const selfLevel = selfBySlug[slug] ?? 0;
          const finalScore = computeBlendedSkillScore(
            selfLevel,
            existingAssessedBySlug[slug] ?? null
          );
          await tx.userSkill.upsert({
            where: {
              userId_skillId: { userId: session.userId, skillId: rs.skill.id },
            },
            update: { finalScore },
            create: {
              userId: session.userId,
              skillId: rs.skill.id,
              selfLevel,
              finalScore,
            },
          });
        }

        const attempt = await tx.assessmentAttempt.create({
          data: {
            userId: session.userId,
            roleId: role.id,
            mode: "quick",
            questions: [] as Prisma.InputJsonValue,
            answers: [] as Prisma.InputJsonValue,
            scoresBySkill: scoresBySkill as Prisma.InputJsonValue,
            overallScore,
          },
        });

        if (input.idempotencyKey) {
          await tx.quizSession.update({
            where: { id: input.idempotencyKey },
            data: { attemptId: attempt.id },
          });
        }

        await tx.activity.create({
          data: {
            userId: session.userId,
            type: "assessment",
            meta: {
              mode: "quick",
              roleName: role.name,
              overallScore,
            } as Prisma.InputJsonValue,
          },
        });
        await tx.user.update({
          where: { id: session.userId },
          data: { xp: { increment: 15 } },
        });
        await markAssessmentStaleFlags(tx, session.userId);

        return { attempt, idempotent: false };
      });

      if (quickResult.idempotent) {
        return NextResponse.json({
          attemptId: quickResult.attempt.id,
          mode: "quick",
          overallScore: quickResult.attempt.overallScore,
          bySkill: buildOutcomesFromAttempt({
            attempt: quickResult.attempt,
            selfBySlug,
            roleSkills: role.roleSkills,
          }),
          unlockedBadges: [],
          lessAccurateWarning: true,
          idempotent: true,
        });
      }

      const unlockedBadges = await syncUserBadges(session.userId);

      return NextResponse.json({
        attemptId: quickResult.attempt.id,
        mode: "quick",
        overallScore,
        bySkill,
        unlockedBadges,
        lessAccurateWarning: true,
      });
    }

    // Adaptive quiz submission — load authoritative QuizSession and grade strictly server-side
    const quizSession = await prisma.quizSession.findUnique({
      where: { id: input.quizSessionId },
    });
    if (!quizSession || quizSession.userId !== session.userId) {
      return apiError("NOT_FOUND", "Quiz session not found.", 404);
    }

    const role = await prisma.role.findUnique({
      where: { id: quizSession.roleId },
      include: {
        roleSkills: {
          include: { skill: true },
        },
      },
    });
    if (!role) {
      return apiError("NOT_FOUND", "Role not found.", 404);
    }

    if (quizSession.submitted && quizSession.attemptId) {
      const existingAttempt = await prisma.assessmentAttempt.findUnique({
        where: { id: quizSession.attemptId },
      });
      if (existingAttempt) {
        return NextResponse.json({
          attemptId: existingAttempt.id,
          mode: "adaptive",
          overallScore: existingAttempt.overallScore,
          bySkill: buildOutcomesFromAttempt({
            attempt: existingAttempt,
            selfBySlug,
            roleSkills: role.roleSkills,
          }),
          unlockedBadges: [],
          lessAccurateWarning: false,
          idempotent: true,
        });
      }
    }

    if (quizSession.expiresAt && quizSession.expiresAt.getTime() < Date.now()) {
      return apiError("BAD_REQUEST", "Quiz session has expired.", 400);
    }

    const sessionQuestions = Array.isArray(quizSession.questions)
      ? (quizSession.questions as unknown as QuizQuestionItem[])
      : [];

    const recordedAnswers =
      quizSession.recordedAnswers &&
      typeof quizSession.recordedAnswers === "object" &&
      !Array.isArray(quizSession.recordedAnswers)
        ? (quizSession.recordedAnswers as Record<string, number>)
        : {};

    // Server-locked answers (from /api/assessment/check) override any client-modified selection
    const normalizedSubmissions = input.answers.map((ans) => ({
      questionId: ans.questionId,
      selectedIndex:
        typeof recordedAnswers[ans.questionId] === "number"
          ? recordedAnswers[ans.questionId]
          : ans.selectedIndex,
    }));

    const graded = gradeQuizSessionAnswers({
      sessionQuestions,
      submissions: normalizedSubmissions,
      selfLevelBySlug: selfBySlug,
    });

    if (graded.verifiedAnswers.length === 0) {
      return apiError(
        "VALIDATION_ERROR",
        "No valid question answers matched this quiz session.",
        400
      );
    }

    const skillBySlug = new Map(
      role.roleSkills.map((rs) => [rs.skill.slug.toLowerCase(), rs.skill])
    );

    const txResult = await prisma.$transaction(async (tx) => {
      const claim = await tx.quizSession.updateMany({
        where: { id: quizSession.id, submitted: false },
        data: { submitted: true },
      });

      if (claim.count === 0) {
        const latestSession = await tx.quizSession.findUnique({
          where: { id: quizSession.id },
        });
        if (latestSession?.attemptId) {
          const prevAttempt = await tx.assessmentAttempt.findUnique({
            where: { id: latestSession.attemptId },
          });
          if (prevAttempt) {
            return { idempotent: true as const, attempt: prevAttempt };
          }
        }
        return null;
      }

      const scoresBySkill: Record<string, number> = {};
      for (const outcome of graded.bySkill) {
        scoresBySkill[outcome.skillName] = outcome.assessedScore;
        const skill =
          skillBySlug.get(outcome.skillSlug) ??
          (await tx.skill.findUnique({ where: { slug: outcome.skillSlug } }));
        if (!skill) continue;

        await tx.userSkill.upsert({
          where: {
            userId_skillId: { userId: session.userId, skillId: skill.id },
          },
          update: {
            assessedScore: outcome.assessedScore,
            finalScore: outcome.finalScore,
          },
          create: {
            userId: session.userId,
            skillId: skill.id,
            selfLevel: outcome.selfLevel,
            assessedScore: outcome.assessedScore,
            finalScore: outcome.finalScore,
          },
        });
      }

      const attempt = await tx.assessmentAttempt.create({
        data: {
          userId: session.userId,
          roleId: role.id,
          mode: "adaptive",
          questions: graded.verifiedAnswers.map((a) => ({
            id: a.questionId,
            skill: a.skillName,
            difficulty: a.difficulty,
          })) as Prisma.InputJsonValue,
          answers: graded.verifiedAnswers as unknown as Prisma.InputJsonValue,
          scoresBySkill: scoresBySkill as Prisma.InputJsonValue,
          overallScore: graded.overallScore,
        },
      });

      await tx.quizSession.update({
        where: { id: quizSession.id },
        data: { attemptId: attempt.id },
      });

      await tx.activity.create({
        data: {
          userId: session.userId,
          type: "assessment",
          meta: {
            mode: "adaptive",
            roleName: role.name,
            overallScore: graded.overallScore,
          } as Prisma.InputJsonValue,
        },
      });
      await tx.user.update({
        where: { id: session.userId },
        data: { xp: { increment: 50 } },
      });

      await markAssessmentStaleFlags(tx, session.userId);

      return { idempotent: false as const, attempt };
    });

    if (!txResult) {
      return apiError("CONFLICT", "Quiz submission already in progress.", 409);
    }

    if (txResult.idempotent) {
      return NextResponse.json({
        attemptId: txResult.attempt.id,
        mode: "adaptive",
        overallScore: txResult.attempt.overallScore,
        bySkill: buildOutcomesFromAttempt({
          attempt: txResult.attempt,
          selfBySlug,
          roleSkills: role.roleSkills,
        }),
        unlockedBadges: [],
        lessAccurateWarning: false,
        idempotent: true,
      });
    }

    const unlockedBadges = await syncUserBadges(session.userId);

    return NextResponse.json({
      attemptId: txResult.attempt.id,
      mode: "adaptive",
      overallScore: graded.overallScore,
      bySkill: graded.bySkill,
      unlockedBadges,
      lessAccurateWarning: false,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
