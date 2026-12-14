import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";

export const GET = withApiContext(async function GET() {
  try {
    const session = await requireSessionUser();
    const recentMessages = await prisma.chatMessage.findMany({
      where: { userId: session.userId },
      orderBy: { createdAt: "desc" },
      take: 40,
    });

    return NextResponse.json({ messages: recentMessages.reverse() });
  } catch (err) {
    return handleApiError(err);
  }
});
