import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { hashPassword, setSessionCookie } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { checkAuthRateLimit } from "@/lib/rate-limit";
import { withApiContext } from "@/lib/request-context";
import { signupSchema } from "@/lib/validators/auth";

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const rate = await checkAuthRateLimit(request, "signup");
    if (!rate.allowed) {
      return apiError(
        "RATE_LIMITED",
        `Too many signup attempts. Try again in ${rate.retryAfterSeconds}s.`,
        429,
        undefined,
        { "Retry-After": String(rate.retryAfterSeconds) }
      );
    }

    const body = await request.json();
    const data = signupSchema.parse(body);

    const existing = await prisma.user.findUnique({
      where: { email: data.email },
      select: { id: true },
    });
    if (existing) {
      return apiError("CONFLICT", "An account with this email already exists.", 409);
    }

    const passwordHash = await hashPassword(data.password);
    const user = await prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        passwordHash,
        profile: {
          create: {
            onboardingStep: 1,
            completed: false,
            interests: [],
            goalType: "unsure",
            hoursPerWeek: 10,
            timelineWeeks: 12,
            staleFlags: {},
          },
        },
      },
      include: {
        profile: true,
      },
    });

    await setSessionCookie({
      userId: user.id,
      email: user.email,
      name: user.name,
    });

    return NextResponse.json(
      {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          xp: user.xp,
          isDemo: user.isDemo,
        },
        profile: user.profile,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
});
