import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";

export const GET = withApiContext(async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") ?? "").trim().toLowerCase();
    const category = (searchParams.get("category") ?? "").trim().toLowerCase();

    const roles = await prisma.role.findMany({
      include: {
        roleSkills: {
          include: { skill: true },
          orderBy: { weight: "desc" },
        },
      },
      orderBy: { name: "asc" },
    });

    const filtered = roles.filter((role) => {
      if (category && category !== "all" && role.category.toLowerCase() !== category) {
        return false;
      }
      if (!q) return true;
      return (
        role.name.toLowerCase().includes(q) ||
        role.category.toLowerCase().includes(q) ||
        role.description.toLowerCase().includes(q) ||
        role.roleSkills.some((rs) => rs.skill.name.toLowerCase().includes(q))
      );
    });

    return NextResponse.json({ roles: filtered });
  } catch (err) {
    return handleApiError(err);
  }
});
