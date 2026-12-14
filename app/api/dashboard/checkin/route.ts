import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import {
  calculateStreakDays,
  toLocalDateKey,
} from "@/lib/core/streaks";
import { syncUserBadges } from "@/lib/badge-service";
import { scheduleLazyCleanup } from "@/lib/cleanup";

const checkinSchema = z
  .object({
    hours: z.coerce.number().min(0.25).max(16).default(1),
    note: z.string().trim().max(200).optional(),
    tzOffset: z.coerce.number().int().min(-840).max(840).optional(),
  })
  .optional();

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const raw = await request.json().catch(() => ({}));
    const body = checkinSchema.parse(raw) ?? { hours: 1 };
    const queryOffset = Number(new URL(request.url).searchParams.get("tzOffset"));
    const tzOffsetMinutes =
      typeof body.tzOffset === "number"
        ? body.tzOffset
        : Number.isFinite(queryOffset)
          ? Math.max(-840, Math.min(840, Math.trunc(queryOffset)))
          : 0;

    scheduleLazyCleanup();
    const now = new Date();
    const todayKey = toLocalDateKey(now, tzOffsetMinutes);
    const windowStart = new Date(now.getTime() - 366 * 24 * 60 * 60 * 1000);
    const recentLookback = new Date(now.getTime() - 48 * 60 * 60 * 1000);

    const recentCheckins = await prisma.activity.findMany({
      where: {
        userId: session.userId,
        type: "checkin",
        createdAt: { gte: recentLookback },
      },
      select: { id: true, createdAt: true },
    });

    const existingToday = recentCheckins.some(
      (a) => toLocalDateKey(a.createdAt, tzOffsetMinutes) === todayKey
    );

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
      where: {
        userId: session.userId,
        createdAt: { gte: windowStart },
      },
      select: { createdAt: true },
      orderBy: { createdAt: "asc" },
    });
    const streakDays = calculateStreakDays(
      activities.map((a) => a.createdAt),
      now,
      tzOffsetMinutes
    );
    const unlockedBadges = await syncUserBadges(session.userId, tzOffsetMinutes);

    return NextResponse.json({
      ok: true,
      alreadyCheckedIn: Boolean(existingToday),
      streakDays,
      unlockedBadges,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
