import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import { awardBadgeByCode } from "@/lib/profile-service";

const goalSchema = z.object({
  roleId: z.string().min(1),
});

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const body = await request.json();
    const { roleId } = goalSchema.parse(body);

    const role = await prisma.role.findFirst({
      where: { OR: [{ id: roleId }, { slug: roleId }] },
    });
    if (!role) {
      return apiError("NOT_FOUND", "Selected career role not found.", 404);
    }

    await prisma.profile.upsert({
      where: { userId: session.userId },
      update: {
        goalType: "known",
        targetRoleId: role.id,
        completed: true,
        staleFlags: {
          gaps: true,
          roadmap: true,
          updatedAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
      create: {
        userId: session.userId,
        interests: [] as Prisma.InputJsonValue,
        goalType: "known",
        targetRoleId: role.id,
        completed: true,
        onboardingStep: 6,
      },
    });

    await awardBadgeByCode(session.userId, "GOAL_SETTER");

    return NextResponse.json({
      ok: true,
      targetRole: {
        id: role.id,
        name: role.name,
        slug: role.slug,
        category: role.category,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
});
