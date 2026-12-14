import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";

export const GET = withApiContext(async function GET(request: Request) {
  try {
    const session = await getSessionUser();
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") ?? "").trim().toLowerCase();
    const category = (searchParams.get("category") ?? "").trim().toLowerCase();

    const allSkills = await prisma.skill.findMany({
      where: session?.userId
        ? { OR: [{ createdByUserId: null }, { createdByUserId: session.userId }] }
        : { createdByUserId: null },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    });

    const filtered = allSkills.filter((skill) => {
      if (category && category !== "all" && skill.category.toLowerCase() !== category) {
        return false;
      }
      if (!q) return true;
      const aliases = Array.isArray(skill.aliases)
        ? (skill.aliases as unknown[]).map((a) => String(a).toLowerCase())
        : [];
      return (
        skill.name.toLowerCase().includes(q) ||
        skill.slug.toLowerCase().includes(q) ||
        skill.category.toLowerCase().includes(q) ||
        aliases.some((a) => a.includes(q))
      );
    });

    return NextResponse.json({ skills: filtered });
  } catch (err) {
    return handleApiError(err);
  }
});
