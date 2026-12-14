import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import { onboardingStepSchema } from "@/lib/validators/profile";
import {
  awardBadgeByCode,
  getFullUserProfile,
  syncUserSkills,
} from "@/lib/profile-service";

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const body = await request.json();
    const data = onboardingStepSchema.parse(body);

    const existing = await prisma.profile.findUnique({
      where: { userId: session.userId },
    });
    const nextStep = Math.max(existing?.onboardingStep ?? 1, Math.min(6, data.step + 1));

    if (data.step === 1) {
      await prisma.profile.upsert({
        where: { userId: session.userId },
        update: {
          degree: data.degree,
          branch: data.branch,
          year: data.year,
          college: data.college || null,
          graduationYear: data.graduationYear ?? null,
          onboardingStep: nextStep,
        },
        create: {
          userId: session.userId,
          degree: data.degree,
          branch: data.branch,
          year: data.year,
          college: data.college || null,
          graduationYear: data.graduationYear ?? null,
          interests: [] as Prisma.InputJsonValue,
          onboardingStep: nextStep,
        },
      });
    } else if (data.step === 2) {
      const mergedInterests = [...data.interests];
      if (data.customInterest && data.customInterest.trim()) {
        mergedInterests.push(data.customInterest.trim());
      }
      await prisma.profile.update({
        where: { userId: session.userId },
        data: {
          interests: Array.from(new Set(mergedInterests)) as Prisma.InputJsonValue,
          onboardingStep: nextStep,
        },
      });
    } else if (data.step === 3) {
      await syncUserSkills(session.userId, data.skills);
      await prisma.profile.update({
        where: { userId: session.userId },
        data: { onboardingStep: nextStep },
      });
    } else if (data.step === 4) {
      if (data.goalType === "known") {
        if (!data.targetRoleId) {
          return apiError("VALIDATION_ERROR", "Select a target role or choose 'I'm not sure yet'.", 400);
        }
        const role = await prisma.role.findUnique({
          where: { id: data.targetRoleId },
          select: { id: true },
        });
        if (!role) {
          return apiError("BAD_REQUEST", "Selected role was not found.", 400);
        }
      }
      await prisma.profile.update({
        where: { userId: session.userId },
        data: {
          goalType: data.goalType,
          targetRoleId: data.goalType === "known" ? data.targetRoleId ?? null : null,
          onboardingStep: nextStep,
        },
      });
      if (data.goalType === "known" && data.targetRoleId) {
        await awardBadgeByCode(session.userId, "GOAL_SETTER");
      }
    } else if (data.step === 5) {
      await prisma.profile.update({
        where: { userId: session.userId },
        data: {
          hoursPerWeek: data.hoursPerWeek,
          timelineWeeks: data.timelineWeeks,
          learningStyle: data.learningStyle ?? null,
          onboardingStep: nextStep,
        },
      });
    } else if (data.step === 6) {
      await prisma.profile.update({
        where: { userId: session.userId },
        data: {
          completed: data.completed,
          onboardingStep: 6,
          staleFlags: {} as Prisma.InputJsonValue,
        },
      });
    }

    const updated = await getFullUserProfile(session.userId);
    return NextResponse.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
});
