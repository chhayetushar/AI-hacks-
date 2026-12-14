import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";

export const GET = withApiContext(async function GET(
  _req: NextRequest,
  ctx: RouteContext<"/api/roles/[id]">
) {
  try {
    const { id } = await ctx.params;
    const role = await prisma.role.findFirst({
      where: {
        OR: [{ id }, { slug: id }],
      },
      include: {
        roleSkills: {
          include: { skill: true },
          orderBy: [{ weight: "desc" }, { requiredLevel: "desc" }],
        },
      },
    });

    if (!role) {
      return apiError("NOT_FOUND", "Career role not found.", 404);
    }

    const projects = await prisma.project.findMany({
      where: { roleCategory: role.category },
      orderBy: { hours: "asc" },
      take: 6,
    });

    return NextResponse.json({ role, projects });
  } catch (err) {
    return handleApiError(err);
  }
});
