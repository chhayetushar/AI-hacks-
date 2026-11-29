import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { setSessionCookie } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";

export async function POST() {
  try {
    const demoUser = await prisma.user.findFirst({
      where: {
        OR: [{ isDemo: true }, { email: "demo@pathfinder.ai" }],
      },
      include: {
        profile: {
          include: { targetRole: true },
        },
      },
    });

    if (!demoUser) {
      return apiError(
        "NOT_FOUND",
        "Demo student is not seeded yet. Run npm run db:seed first.",
        404
      );
    }

    await setSessionCookie({
      userId: demoUser.id,
      email: demoUser.email,
      name: demoUser.name,
    });

    return NextResponse.json({
      user: {
        id: demoUser.id,
        name: demoUser.name,
        email: demoUser.email,
        xp: demoUser.xp,
        isDemo: demoUser.isDemo,
      },
      profile: demoUser.profile,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
