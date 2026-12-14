import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import { fullProfileUpdateSchema } from "@/lib/validators/profile";
import {
  awardBadgeByCode,
  getFullUserProfile,
  syncUserSkills,
} from "@/lib/profile-service";

export const GET = withApiContext(async function GET() {
  try {
    const session = await requireSessionUser();
    const data = await getFullUserProfile(session.userId);
    if (!data.user) {
      return apiError("NOT_FOUND", "User profile not found.", 404);
    }
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
});

export const PUT = withApiContext(async function PUT(request: Request) {
  try {
    const session = await requireSessionUser();
    const body = await request.json();
    const input = fullProfileUpdateSchema.parse(body);

    if (input.goalType === "known" && input.targetRoleId) {
      const roleExists = await prisma.role.findUnique({
        where: { id: input.targetRoleId },
        select: { id: true },
      });
      if (!roleExists) {
        return apiError("BAD_REQUEST", "Selected target role does not exist.", 400);
      }
    }

    if (input.name) {
      await prisma.user.update({
        where: { id: session.userId },
        data: { name: input.name },
      });
    }

    await prisma.profile.upsert({
      where: { userId: session.userId },
      update: {
        degree: input.degree,
        branch: input.branch,
        year: input.year,
        college: input.college || null,
        graduationYear: input.graduationYear ?? null,
        interests: input.interests as Prisma.InputJsonValue,
        goalType: input.goalType,
        targetRoleId: input.goalType === "known" ? input.targetRoleId ?? null : null,
        hoursPerWeek: input.hoursPerWeek,
        timelineWeeks: input.timelineWeeks,
        learningStyle: input.learningStyle ?? null,
        completed: true,
        staleFlags: {
          careers: true,
          gaps: true,
          roadmap: true,
          updatedAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
      create: {
        userId: session.userId,
        degree: input.degree,
        branch: input.branch,
        year: input.year,
        college: input.college || null,
        graduationYear: input.graduationYear ?? null,
        interests: input.interests as Prisma.InputJsonValue,
        goalType: input.goalType,
        targetRoleId: input.goalType === "known" ? input.targetRoleId ?? null : null,
        hoursPerWeek: input.hoursPerWeek,
        timelineWeeks: input.timelineWeeks,
        learningStyle: input.learningStyle ?? null,
        onboardingStep: 6,
        completed: true,
        staleFlags: {} as Prisma.InputJsonValue,
      },
    });

    if (input.skills) {
      await syncUserSkills(session.userId, input.skills);
    }

    if (input.goalType === "known" && input.targetRoleId) {
      await awardBadgeByCode(session.userId, "GOAL_SETTER");
    }

    const updated = await getFullUserProfile(session.userId);
    return NextResponse.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
});
