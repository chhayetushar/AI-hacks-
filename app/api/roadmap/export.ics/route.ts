import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import { buildRoadmapIcs } from "@/lib/ics";

export const GET = withApiContext(async function GET() {
  try {
    const session = await requireSessionUser();
    const roadmap = await prisma.roadmap.findFirst({
      where: { userId: session.userId, active: true },
      include: {
        tasks: {
          orderBy: [{ weekNumber: "asc" }, { orderIndex: "asc" }],
        },
      },
    });

    if (!roadmap) {
      return apiError("NOT_FOUND", "No active roadmap found to export.", 404);
    }

    const meta = roadmap.data as {
      phases?: {
        weeks?: { weekNumber: number; focus: string; milestone: string; hoursBudget: number }[];
      }[];
    };
    const weekMetaMap = new Map<
      number,
      { focus: string; milestone: string; hoursBudget: number }
    >();
    for (const p of meta.phases ?? []) {
      for (const w of p.weeks ?? []) {
        weekMetaMap.set(w.weekNumber, {
          focus: w.focus,
          milestone: w.milestone,
          hoursBudget: w.hoursBudget,
        });
      }
    }

    const weeks = [];
    for (let w = 1; w <= roadmap.weeks; w++) {
      const wTasks = roadmap.tasks.filter((t) => t.weekNumber === w && !t.skipped);
      const info = weekMetaMap.get(w);
      weeks.push({
        weekNumber: w,
        focus: info?.focus ?? `Week ${w} Study Block`,
        milestone: info?.milestone ?? `Complete Week ${w} tasks`,
        hoursBudget: info?.hoursBudget ?? roadmap.hoursPerWeek,
        tasks: wTasks.map((t) => ({
          title: t.title,
          estimatedHours: t.estimatedHours,
        })),
      });
    }

    const ics = buildRoadmapIcs({
      roadmapId: roadmap.id,
      roadmapTitle: roadmap.title,
      weeks,
    });

    return new NextResponse(ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'attachment; filename="pathfinder-roadmap.ics"',
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
});
