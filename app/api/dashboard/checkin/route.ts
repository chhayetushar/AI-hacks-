import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { calculateStreakDays } from "@/lib/core/streaks";
import { syncUserBadges } from "@/lib/badge-service";

const checkinSchema = z
  .object({
    hours: z.coerce.number().min(0.25).max(16).default(1),
    note: z.string().trim().max(200).optional(),
  })
  .optional();

export async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const raw = await request.json().catch(() => ({}));
    const body = checkinSchema.parse(raw) ?? { hours: 1 };

    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);

    const existingToday = await prisma.activity.findFirst({
      where: {
        userId: session.userId,
        type: "checkin",
        createdAt: { gte: todayStart },
      },
    });

    if (!existingToday) {
      await Promise.all([
        prisma.activity.create({
          data: {
            userId: session.userId,
            type: "checkin",
            meta: { hours: body.hours, note: body.note ?? "" } as Prisma.InputJsonValue,
          },
        }),
        prisma.user.update({
          where: { id: session.userId },
          data: { xp: { increment: 10 } },
        }),
      ]);
    }

    const activities = await prisma.activity.findMany({
      where: { userId: session.userId },
      select: { createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 60,
    });
    const streakDays = calculateStreakDays(activities.map((a) => a.createdAt));
    const unlockedBadges = await syncUserBadges(session.userId);

    return NextResponse.json({
      ok: true,
      alreadyCheckedIn: Boolean(existingToday),
      streakDays,
      unlockedBadges,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
