import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { syncUserBadges } from "@/lib/badge-service";
import { toLocalDateKey } from "@/lib/core/streaks";
import {
  calculateStudySessionXp,
  computeElapsedStudySeconds,
  DAILY_STUDY_XP_CAP,
  MAX_STUDY_SESSION_SECONDS,
} from "@/lib/core/study-session";
import { AuthError } from "@/lib/api-response";
import { scheduleLazyCleanup } from "@/lib/cleanup";

export interface SerializedStudySession {
  id: string;
  roadmapTaskId: string | null;
  roadmapTaskTitle: string | null;
  skillId: string | null;
  skillName: string | null;
  startedAt: string;
  lastResumedAt: string | null;
  endedAt: string | null;
  durationSeconds: number;
  elapsedSeconds: number;
  status: string;
}

const SESSION_INCLUDE = {
  roadmapTask: { select: { id: true, title: true } },
  skill: { select: { id: true, name: true } },
} satisfies Prisma.StudySessionInclude;

type StudySessionWithMeta = Prisma.StudySessionGetPayload<{
  include: typeof SESSION_INCLUDE;
}>;

export function serializeStudySession(
  s: StudySessionWithMeta,
  now: Date = new Date()
): SerializedStudySession {
  const elapsedSeconds =
    s.status === "running" || s.status === "paused"
      ? computeElapsedStudySeconds(s, now)
      : s.durationSeconds;

  return {
    id: s.id,
    roadmapTaskId: s.roadmapTaskId,
    roadmapTaskTitle: s.roadmapTask?.title ?? null,
    skillId: s.skillId,
    skillName: s.skill?.name ?? null,
    startedAt: s.startedAt.toISOString(),
    lastResumedAt: s.lastResumedAt ? s.lastResumedAt.toISOString() : null,
    endedAt: s.endedAt ? s.endedAt.toISOString() : null,
    durationSeconds: s.durationSeconds,
    elapsedSeconds,
    status: s.status,
  };
}

function startOfLocalWeekUtc(reference: Date, tzOffsetMinutes: number): Date {
  const localKey = toLocalDateKey(reference, tzOffsetMinutes);
  const dt = new Date(`${localKey}T00:00:00.000Z`);
  const day = dt.getUTCDay(); // 0=Sun..6=Sat -> Monday start
  const diffToMonday = (day + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - diffToMonday);
  return new Date(dt.getTime() + tzOffsetMinutes * 60_000);
}

/**
 * Atomically stop/finalize a running or paused StudySession inside prisma.$transaction.
 * - Enforces 60s minimum (discards shorter sessions with 0 XP / no Activity)
 * - Caps single sessions at 4 hours (14,400s)
 * - Adds logged hours to linked RoadmapTask.hoursSpent
 * - Writes Activity(type="study_session") + increments daily-capped User.xp
 * - Idempotent: repeated stop calls on already finalized sessions award 0 XP cleanly
 */
export async function finalizeStudySession(params: {
  userId: string;
  sessionId: string;
  now?: Date;
  tzOffsetMinutes?: number;
}) {
  const now = params.now ?? new Date();
  const tzOffsetMinutes = params.tzOffsetMinutes ?? 0;

  const txOutcome = await prisma.$transaction(async (tx) => {
    const existing = await tx.studySession.findUnique({
      where: { id: params.sessionId },
      include: SESSION_INCLUDE,
    });

    if (!existing || existing.userId !== params.userId) {
      return { found: false as const };
    }

    if (existing.status === "completed" || existing.status === "discarded") {
      return {
        found: true as const,
        idempotent: true,
        discarded: existing.status === "discarded",
        xpAwarded: 0,
        hoursLogged: 0,
        session: existing,
      };
    }

    // Claim row atomically so concurrent stop requests never award duplicate XP
    const claim = await tx.studySession.updateMany({
      where: {
        id: existing.id,
        userId: params.userId,
        status: { in: ["running", "paused"] },
      },
      data: {
        status: "finalizing",
      },
    });

    if (claim.count === 0) {
      const settled = await tx.studySession.findUniqueOrThrow({
        where: { id: existing.id },
        include: SESSION_INCLUDE,
      });
      return {
        found: true as const,
        idempotent: true,
        discarded: settled.status === "discarded",
        xpAwarded: 0,
        hoursLogged: 0,
        session: settled,
      };
    }

    const totalSeconds = computeElapsedStudySeconds(existing, now);
    const todayKey = toLocalDateKey(now, tzOffsetMinutes);
    const lookback = new Date(now.getTime() - 48 * 60 * 60 * 1000);

    const recentStudyActivities = await tx.activity.findMany({
      where: {
        userId: params.userId,
        type: "study_session",
        createdAt: { gte: lookback },
      },
      select: { createdAt: true, meta: true },
    });

    const xpEarnedToday = recentStudyActivities
      .filter((a) => toLocalDateKey(a.createdAt, tzOffsetMinutes) === todayKey)
      .reduce((sum, a) => {
        const meta = a.meta as { xpAwarded?: number } | null;
        return sum + (typeof meta?.xpAwarded === "number" ? meta.xpAwarded : 0);
      }, 0);

    const evalResult = calculateStudySessionXp({
      durationSeconds: totalSeconds,
      xpEarnedToday,
    });

    if (!evalResult.qualifies) {
      const discarded = await tx.studySession.update({
        where: { id: existing.id },
        data: {
          status: "discarded",
          endedAt: now,
          lastResumedAt: null,
          durationSeconds: evalResult.cappedDurationSeconds,
        },
        include: SESSION_INCLUDE,
      });

      return {
        found: true as const,
        idempotent: false,
        discarded: true,
        xpAwarded: 0,
        hoursLogged: 0,
        session: discarded,
      };
    }

    // Clamp endedAt if session hit 4h running overnight
    let endedAt = now;
    if (existing.status === "running") {
      const remainingSeconds = Math.max(
        0,
        MAX_STUDY_SESSION_SECONDS - existing.durationSeconds
      );
      const resumeAnchor = existing.lastResumedAt ?? existing.startedAt;
      const capTimestamp = new Date(
        resumeAnchor.getTime() + remainingSeconds * 1000
      );
      if (capTimestamp.getTime() < now.getTime()) {
        endedAt = capTimestamp;
      }
    }

    const completed = await tx.studySession.update({
      where: { id: existing.id },
      data: {
        status: "completed",
        endedAt,
        lastResumedAt: null,
        durationSeconds: evalResult.cappedDurationSeconds,
      },
      include: SESSION_INCLUDE,
    });

    await tx.activity.create({
      data: {
        userId: params.userId,
        type: "study_session",
        meta: {
          studySessionId: completed.id,
          durationSeconds: evalResult.cappedDurationSeconds,
          hours: evalResult.hoursLogged,
          xpAwarded: evalResult.xpAwarded,
          roadmapTaskId: completed.roadmapTaskId,
          skillId: completed.skillId,
        } as Prisma.InputJsonValue,
      },
    });

    if (evalResult.xpAwarded > 0) {
      await tx.user.update({
        where: { id: params.userId },
        data: { xp: { increment: evalResult.xpAwarded } },
      });
    }

    if (completed.roadmapTaskId) {
      const task = await tx.roadmapTask.findFirst({
        where: {
          id: completed.roadmapTaskId,
          roadmap: { userId: params.userId },
        },
        select: { id: true, hoursSpent: true },
      });
      if (task) {
        const nextHours =
          Math.round(((task.hoursSpent ?? 0) + evalResult.hoursLogged) * 100) /
          100;
        await tx.roadmapTask.update({
          where: { id: task.id },
          data: { hoursSpent: nextHours },
        });
      }
    }

    return {
      found: true as const,
      idempotent: false,
      discarded: false,
      xpAwarded: evalResult.xpAwarded,
      hoursLogged: evalResult.hoursLogged,
      session: completed,
    };
  });

  if (!txOutcome.found) {
    return null;
  }

  const unlockedBadges =
    !txOutcome.idempotent && !txOutcome.discarded
      ? await syncUserBadges(params.userId, tzOffsetMinutes)
      : [];

  return {
    session: serializeStudySession(txOutcome.session, now),
    discarded: txOutcome.discarded,
    xpAwarded: txOutcome.xpAwarded,
    hoursLogged: txOutcome.hoursLogged,
    idempotent: txOutcome.idempotent,
    unlockedBadges,
  };
}

/**
 * Load active session state (auto-closing any stale overnight running session at the 4h cap)
 * along with today's and this week's total studied seconds against profile weekly hours.
 */
export async function getActiveStudyState(
  userId: string,
  tzOffsetMinutes = 0,
  now: Date = new Date()
) {
  let autoClosedSession: SerializedStudySession | null = null;

  const activeCandidates = await prisma.studySession.findMany({
    where: {
      userId,
      status: { in: ["running", "paused"] },
    },
    include: SESSION_INCLUDE,
    orderBy: { startedAt: "desc" },
  });

  let activeRecord: StudySessionWithMeta | null =
    activeCandidates.length > 0 ? activeCandidates[0] : null;
  if (
    activeRecord &&
    activeRecord.status === "running" &&
    computeElapsedStudySeconds(activeRecord, now) >= MAX_STUDY_SESSION_SECONDS
  ) {
    const finalized = await finalizeStudySession({
      userId,
      sessionId: activeRecord.id,
      now,
      tzOffsetMinutes,
    });
    if (finalized) {
      autoClosedSession = finalized.session;
    }
    activeRecord = null;
  }

  const todayKey = toLocalDateKey(now, tzOffsetMinutes);
  const weekStart = startOfLocalWeekUtc(now, tzOffsetMinutes);
  const querySince = new Date(
    Math.min(weekStart.getTime(), now.getTime() - 48 * 60 * 60 * 1000)
  );

  const [completedSessions, studyActivities, profile] = await Promise.all([
    prisma.studySession.findMany({
      where: {
        userId,
        status: "completed",
        startedAt: { gte: querySince },
      },
      select: { startedAt: true, durationSeconds: true },
    }),
    prisma.activity.findMany({
      where: {
        userId,
        type: "study_session",
        createdAt: { gte: new Date(now.getTime() - 48 * 60 * 60 * 1000) },
      },
      select: { createdAt: true, meta: true },
    }),
    prisma.profile.findUnique({
      where: { userId },
      select: { hoursPerWeek: true },
    }),
  ]);

  let todayCompletedSeconds = 0;
  let weekCompletedSeconds = 0;
  for (const s of completedSessions) {
    if (toLocalDateKey(s.startedAt, tzOffsetMinutes) === todayKey) {
      todayCompletedSeconds += s.durationSeconds;
    }
    if (s.startedAt >= weekStart) {
      weekCompletedSeconds += s.durationSeconds;
    }
  }

  const activeElapsed = activeRecord
    ? computeElapsedStudySeconds(activeRecord, now)
    : 0;
  const todayXpEarned = studyActivities
    .filter((a) => toLocalDateKey(a.createdAt, tzOffsetMinutes) === todayKey)
    .reduce((sum, a) => {
      const meta = a.meta as { xpAwarded?: number } | null;
      return sum + (typeof meta?.xpAwarded === "number" ? meta.xpAwarded : 0);
    }, 0);

  return {
    activeSession: activeRecord ? serializeStudySession(activeRecord, now) : null,
    autoClosedSession,
    todayStudiedSeconds: todayCompletedSeconds + activeElapsed,
    weekStudiedSeconds: weekCompletedSeconds + activeElapsed,
    weeklyHoursGoal: profile?.hoursPerWeek ?? 10,
    todayXpEarned,
    dailyXpCap: DAILY_STUDY_XP_CAP,
  };
}

/**
 * Start a study session or return the already-active session (single active session invariant).
 */
export async function startStudySession(params: {
  userId: string;
  roadmapTaskId?: string | null;
  skillId?: string | null;
  tzOffsetMinutes?: number;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const tzOffsetMinutes = params.tzOffsetMinutes ?? 0;

  // Auto-close stale overnight active session if >= 4h cap before checking existing active session
  const existingActive = await prisma.studySession.findFirst({
    where: {
      userId: params.userId,
      status: { in: ["running", "paused"] },
    },
    include: SESSION_INCLUDE,
    orderBy: { startedAt: "desc" },
  });

  if (existingActive) {
    if (
      existingActive.status === "running" &&
      computeElapsedStudySeconds(existingActive, now) >= MAX_STUDY_SESSION_SECONDS
    ) {
      await finalizeStudySession({
        userId: params.userId,
        sessionId: existingActive.id,
        now,
        tzOffsetMinutes,
      });
    } else {
      return {
        session: serializeStudySession(existingActive, now),
        alreadyActive: true,
      };
    }
  }

  let resolvedTaskId: string | null = null;
  let resolvedSkillId: string | null = null;

  if (params.roadmapTaskId) {
    const task = await prisma.roadmapTask.findFirst({
      where: {
        id: params.roadmapTaskId,
        roadmap: { userId: params.userId },
      },
      select: { id: true, skillId: true },
    });
    if (!task) {
      throw new AuthError("Linked roadmap task was not found.");
    }
    resolvedTaskId = task.id;
    resolvedSkillId = task.skillId ?? null;
  }

  if (params.skillId) {
    const skill = await prisma.skill.findUnique({
      where: { id: params.skillId },
      select: { id: true, createdByUserId: true },
    });
    if (skill && (!skill.createdByUserId || skill.createdByUserId === params.userId)) {
      resolvedSkillId = skill.id;
    }
  }

  const created = await prisma.studySession.create({
    data: {
      userId: params.userId,
      roadmapTaskId: resolvedTaskId,
      skillId: resolvedSkillId,
      startedAt: now,
      lastResumedAt: now,
      durationSeconds: 0,
      status: "running",
    },
    include: SESSION_INCLUDE,
  });

  scheduleLazyCleanup();
  return {
    session: serializeStudySession(created, now),
    alreadyActive: false,
  };
}

/**
 * Pause or resume an active StudySession using strictly server timestamps.
 */
export async function pauseOrResumeStudySession(params: {
  userId: string;
  sessionId?: string;
  action: "pause" | "resume";
  tzOffsetMinutes?: number;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const tzOffsetMinutes = params.tzOffsetMinutes ?? 0;

  const target = params.sessionId
    ? await prisma.studySession.findUnique({
        where: { id: params.sessionId },
        include: SESSION_INCLUDE,
      })
    : await prisma.studySession.findFirst({
        where: {
          userId: params.userId,
          status: { in: ["running", "paused"] },
        },
        include: SESSION_INCLUDE,
        orderBy: { startedAt: "desc" },
      });

  if (!target || target.userId !== params.userId) {
    return { error: "NOT_FOUND" as const };
  }

  if (target.status === "completed" || target.status === "discarded") {
    return { error: "ALREADY_FINALIZED" as const, session: serializeStudySession(target, now) };
  }

  // If left running past 4h cap, auto-complete instead of pausing/resuming
  if (
    target.status === "running" &&
    computeElapsedStudySeconds(target, now) >= MAX_STUDY_SESSION_SECONDS
  ) {
    const finalized = await finalizeStudySession({
      userId: params.userId,
      sessionId: target.id,
      now,
      tzOffsetMinutes,
    });
    return {
      error: "AUTO_CLOSED_CAP" as const,
      finalized,
    };
  }

  if (params.action === "pause") {
    if (target.status === "paused") {
      return { session: serializeStudySession(target, now) };
    }
    const accumulated = computeElapsedStudySeconds(target, now);
    const updated = await prisma.studySession.update({
      where: { id: target.id },
      data: {
        status: "paused",
        durationSeconds: accumulated,
        lastResumedAt: null,
      },
      include: SESSION_INCLUDE,
    });
    return { session: serializeStudySession(updated, now) };
  }

  // resume
  if (target.status === "running") {
    return { session: serializeStudySession(target, now) };
  }
  const updated = await prisma.studySession.update({
    where: { id: target.id },
    data: {
      status: "running",
      lastResumedAt: now,
    },
    include: SESSION_INCLUDE,
  });
  return { session: serializeStudySession(updated, now) };
}
