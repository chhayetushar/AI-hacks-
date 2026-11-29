import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { setSessionCookie, verifyPassword } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { loginSchema } from "@/lib/validators/auth";

export async function POST(request: Request) {
  try {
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
}
