import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { setSessionCookie } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { isDemoLoginEnabled } from "@/lib/env";
import { checkAuthRateLimit } from "@/lib/rate-limit";
import { withApiContext } from "@/lib/request-context";

export const GET = withApiContext(async function GET() {
  return NextResponse.json({ enabled: isDemoLoginEnabled() });
});

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const rate = await checkAuthRateLimit(request, "demo");
    if (!rate.allowed) {
      return apiError(
        "RATE_LIMITED",
        `Too many demo login attempts. Try again in ${rate.retryAfterSeconds}s.`,
        429,
        undefined,
        { "Retry-After": String(rate.retryAfterSeconds) }
      );
    }

    if (!isDemoLoginEnabled()) {
      return apiError(
        "FORBIDDEN",
        "Demo student login is disabled in this environment.",
        403
      );
    }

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
});
