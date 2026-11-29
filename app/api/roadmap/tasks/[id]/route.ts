import { NextResponse, type NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { syncUserBadges } from "@/lib/badge-service";

const patchTaskSchema = z.object({
  done: z.boolean().optional(),
  hoursSpent: z.coerce.number().min(0).max(100).optional().nullable(),
  skipped: z.boolean().optional(),
  skipReason: z.string().trim().max(240).optional().nullable(),
  moveDirection: z.enum(["up", "down"]).optional(),
});

export async function PATCH(
  request: NextRequest,
  ctx: RouteContext<"/api/roadmap/tasks/[id]">
) {
  try {
    const session = await requireSessionUser();
    const { id } = await ctx.params;
    const body = await request.json();
    const input = patchTaskSchema.parse(body);

    const task = await prisma.roadmapTask.findUnique({
      where: { id },
      include: { roadmap: true },
    });

    if (!task || task.roadmap.userId !== session.userId) {
      return apiError("NOT_FOUND", "Roadmap task not found.", 404);
    }
    if (!task.roadmap.active) {
      return apiError(
        "BAD_REQUEST",
        "Historical roadmap versions are read-only.",
        400
      );
    }

    if (input.moveDirection) {
      const weekTasks = await prisma.roadmapTask.findMany({
        where: { roadmapId: task.roadmapId, weekNumber: task.weekNumber },
        orderBy: { orderIndex: "asc" },
      });
      const idx = weekTasks.findIndex((t) => t.id === task.id);
      const targetIdx = input.moveDirection === "up" ? idx - 1 : idx + 1;
      if (idx >= 0 && targetIdx >= 0 && targetIdx < weekTasks.length) {
        const swap = weekTasks[targetIdx];
        await prisma.$transaction([
          prisma.roadmapTask.update({
            where: { id: task.id },
            data: { orderIndex: swap.orderIndex },
          }),
          prisma.roadmapTask.update({
            where: { id: swap.id },
            data: { orderIndex: task.orderIndex },
          }),
        ]);
      }
      return NextResponse.json({ ok: true, reordered: true });
    }

    const wasDone = task.done;
    const nextDone = input.done !== undefined ? input.done : task.done;

    const updated = await prisma.roadmapTask.update({
      where: { id: task.id },
      data: {
        done: nextDone,
        doneAt:
          input.done === true
            ? new Date()
            : input.done === false
              ? null
              : task.doneAt,
        hoursSpent:
          input.hoursSpent !== undefined
            ? input.hoursSpent
            : input.done === true && task.hoursSpent === null
              ? task.estimatedHours
              : task.hoursSpent,
        skipped: input.skipped !== undefined ? input.skipped : task.skipped,
        skipReason:
          input.skipReason !== undefined ? input.skipReason : task.skipReason,
      },
      include: {
        skill: { select: { id: true, name: true, slug: true } },
      },
    });

    let unlockedBadges: { code: string; name: string }[] = [];
    if (!wasDone && nextDone) {
      await Promise.all([
        prisma.activity.create({
          data: {
            userId: session.userId,
            type: "task_done",
            meta: {
              taskId: updated.id,
              title: updated.title,
              hours: updated.hoursSpent ?? updated.estimatedHours,
            } as Prisma.InputJsonValue,
          },
        }),
        prisma.user.update({
          where: { id: session.userId },
          data: { xp: { increment: 15 } },
        }),
      ]);
      unlockedBadges = await syncUserBadges(session.userId);
    }

    return NextResponse.json({
      task: updated,
      unlockedBadges,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
