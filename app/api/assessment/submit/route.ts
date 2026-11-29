import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import {
  computeBlendedSkillScore,
  scoreAssessmentSubmission,
} from "@/lib/core/quiz";
import { syncUserBadges } from "@/lib/badge-service";
import { scoreToLevelLabel, selfLevelToScore } from "@/lib/utils";

const submitSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("adaptive"),
    roleId: z.string().min(1),
    answers: z
      .array(
        z.object({
          questionId: z.string(),
          skillSlug: z.string(),
          skillName: z.string(),
          difficulty: z.enum(["easy", "medium", "hard"]),
          selectedIndex: z.number().int().min(0).max(3),
          correctIndex: z.number().int().min(0).max(3),
        })
      )
      .min(1, "Submit at least one answer"),
  }),
  z.object({
    mode: z.literal("quick"),
    roleId: z.string().min(1),
  }),
]);

export async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const body = await request.json();
    const input = submitSchema.parse(body);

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

    const userSkills = await prisma.userSkill.findMany({
      where: { userId: session.userId },
      include: { skill: true },
    });
    const selfBySlug: Record<string, number> = {};
    for (const us of userSkills) {
      selfBySlug[us.skill.slug.toLowerCase()] = us.selfLevel;
    }

    const skillBySlug = new Map(
      role.roleSkills.map((rs) => [rs.skill.slug.toLowerCase(), rs.skill])
    );

    if (input.mode === "quick") {
      const scoresBySkill: Record<string, number> = {};
      const bySkill = role.roleSkills.map((rs) => {
        const selfLevel = selfBySlug[rs.skill.slug.toLowerCase()] ?? 0;
        const score = computeBlendedSkillScore(selfLevel, null);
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

      for (const rs of role.roleSkills) {
        const selfLevel = selfBySlug[rs.skill.slug.toLowerCase()] ?? 0;
        const finalScore = selfLevelToScore(selfLevel);
        await prisma.userSkill.upsert({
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

      const overallScore =
        bySkill.length > 0
          ? Math.round(
              bySkill.reduce((sum, s) => sum + s.finalScore, 0) / bySkill.length
            )
          : 0;

      const attempt = await prisma.assessmentAttempt.create({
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

      await prisma.activity.create({
        data: {
          userId: session.userId,
          type: "assessment",
          meta: { mode: "quick", roleName: role.name, overallScore } as Prisma.InputJsonValue,
        },
      });
      await prisma.user.update({
        where: { id: session.userId },
        data: { xp: { increment: 15 } },
      });

      const unlockedBadges = await syncUserBadges(session.userId);

      return NextResponse.json({
        attemptId: attempt.id,
        mode: "quick",
        overallScore,
        bySkill,
        unlockedBadges,
        lessAccurateWarning: true,
      });
    }

    // Adaptive quiz submission
    const scored = scoreAssessmentSubmission(input.answers, selfBySlug);
    const scoresBySkill: Record<string, number> = {};

    for (const outcome of scored.bySkill) {
      scoresBySkill[outcome.skillName] = outcome.assessedScore;
      const skill =
        skillBySlug.get(outcome.skillSlug) ??
        (await prisma.skill.findUnique({ where: { slug: outcome.skillSlug } }));
      if (!skill) continue;

      await prisma.userSkill.upsert({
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

    const attempt = await prisma.assessmentAttempt.create({
      data: {
        userId: session.userId,
        roleId: role.id,
        mode: "adaptive",
        questions: input.answers.map((a) => ({
          id: a.questionId,
          skill: a.skillName,
          difficulty: a.difficulty,
        })) as Prisma.InputJsonValue,
        answers: input.answers as Prisma.InputJsonValue,
        scoresBySkill: scoresBySkill as Prisma.InputJsonValue,
        overallScore: scored.overallScore,
      },
    });

    await prisma.activity.create({
      data: {
        userId: session.userId,
        type: "assessment",
        meta: {
          mode: "adaptive",
          roleName: role.name,
          overallScore: scored.overallScore,
        } as Prisma.InputJsonValue,
      },
    });
    await prisma.user.update({
      where: { id: session.userId },
      data: { xp: { increment: 50 } },
    });

    // Clear stale gaps/roadmap flags gently or mark gaps ready to refresh
    const unlockedBadges = await syncUserBadges(session.userId);

    return NextResponse.json({
      attemptId: attempt.id,
      mode: "adaptive",
      overallScore: scored.overallScore,
      bySkill: scored.bySkill,
      unlockedBadges,
      lessAccurateWarning: false,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
