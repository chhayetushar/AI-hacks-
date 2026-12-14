import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";

export const GET = withApiContext(async function GET() {
  try {
    const session = await getSessionUser();
    if (!session) {
      return apiError("UNAUTHORIZED", "Not authenticated.", 401);
    }

    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      include: {
        profile: {
          include: {
            targetRole: {
              select: { id: true, name: true, slug: true, category: true },
            },
          },
        },
      },
    });

    if (!user) {
      return apiError("UNAUTHORIZED", "Session expired. Please sign in again.", 401);
    }

    const [assessmentCount, gapCount, roadmapCount, projectCount] = await Promise.all([
      prisma.assessmentAttempt.count({ where: { userId: user.id } }),
      prisma.gapReport.count({ where: { userId: user.id } }),
      prisma.roadmap.count({ where: { userId: user.id, active: true } }),
      prisma.userProject.count({ where: { userId: user.id } }),
    ]);

    return NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        xp: user.xp,
        isDemo: user.isDemo,
      },
      profile: user.profile,
      journey: {
        hasProfile: Boolean(user.profile?.completed),
        hasCareerGoal: Boolean(user.profile?.targetRoleId),
        hasAssessment: assessmentCount > 0,
        hasGapReport: gapCount > 0,
        hasRoadmap: roadmapCount > 0,
        hasProjects: projectCount > 0,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
});
