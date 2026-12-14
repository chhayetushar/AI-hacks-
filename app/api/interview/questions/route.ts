import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";

export const GET = withApiContext(async function GET(request: Request) {
  try {
    const session = await requireSessionUser();
    const { searchParams } = new URL(request.url);
    const requestedRoleId = searchParams.get("roleId");
    const category = searchParams.get("category");

    const profile = await prisma.profile.findUnique({
      where: { userId: session.userId },
      select: { targetRoleId: true },
    });
    const roles = await prisma.role.findMany({
      select: { id: true, name: true, slug: true },
      orderBy: { name: "asc" },
    });

    const roleId = requestedRoleId || profile?.targetRoleId || roles[0]?.id;

    const [questions, attempts] = await Promise.all([
      prisma.interviewQuestion.findMany({
        where: {
          ...(roleId ? { roleId } : {}),
          ...(category && category !== "all" ? { category } : {}),
        },
        include: {
          role: { select: { id: true, name: true } },
        },
      }),
      prisma.interviewAttempt.findMany({
        where: { userId: session.userId },
        include: {
          question: { select: { question: true, category: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
    ]);

    return NextResponse.json({
      roleId,
      roles,
      questions,
      attempts,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
