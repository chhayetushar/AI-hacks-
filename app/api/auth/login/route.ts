import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { setSessionCookie, verifyPassword } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { checkAuthRateLimit } from "@/lib/rate-limit";
import { withApiContext } from "@/lib/request-context";
import { loginSchema } from "@/lib/validators/auth";

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const rate = await checkAuthRateLimit(request, "login");
    if (!rate.allowed) {
      return apiError(
        "RATE_LIMITED",
        `Too many login attempts. Try again in ${rate.retryAfterSeconds}s.`,
        429,
        undefined,
        { "Retry-After": String(rate.retryAfterSeconds) }
      );
    }

    const body = await request.json();
    const data = loginSchema.parse(body);

    const user = await prisma.user.findUnique({
      where: { email: data.email },
      include: {
        profile: {
          include: { targetRole: true },
        },
      },
    });

    if (!user) {
      return apiError("UNAUTHORIZED", "Invalid email or password.", 401);
    }

    const valid = await verifyPassword(data.password, user.passwordHash);
    if (!valid) {
      return apiError("UNAUTHORIZED", "Invalid email or password.", 401);
    }

    await setSessionCookie({
      userId: user.id,
      email: user.email,
      name: user.name,
    });

    return NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        xp: user.xp,
        isDemo: user.isDemo,
      },
      profile: user.profile,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
