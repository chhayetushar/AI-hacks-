import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";

export const GET = withApiContext(async function GET() {
  try {
    const session = await requireSessionUser();
    const attempts = await prisma.assessmentAttempt.findMany({
      where: { userId: session.userId },
      include: {
        role: { select: { id: true, name: true, slug: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 20,
    });

    return NextResponse.json({ attempts });
  } catch (err) {
    return handleApiError(err);
  }
});
