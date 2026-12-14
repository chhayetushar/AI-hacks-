import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  calculateStudySessionXp,
  computeElapsedStudySeconds,
  DAILY_STUDY_XP_CAP,
  MAX_STUDY_SESSION_SECONDS,
  MIN_STUDY_SESSION_SECONDS,
} from "@/lib/core/study-session";

const { mockPrisma, mockSyncUserBadges } = vi.hoisted(() => {
  const tx = {
    studySession: {
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    activity: {
      findMany: vi.fn(),
      create: vi.fn(),
    },
    user: {
      update: vi.fn(),
    },
    roadmapTask: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
  };

  const prisma = {
    studySession: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    activity: {
      findMany: vi.fn(),
    },
    profile: {
      findUnique: vi.fn(),
    },
    roadmapTask: {
      findFirst: vi.fn(),
    },
    skill: {
      findUnique: vi.fn(),
    },
    $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    __tx: tx,
  };

  return {
    mockPrisma: prisma,
    mockSyncUserBadges: vi.fn(async () => [] as string[]),
  };
});

vi.mock("@/lib/db", () => ({
  prisma: mockPrisma,
}));

vi.mock("@/lib/badge-service", () => ({
  syncUserBadges: mockSyncUserBadges,
}));

import {
  finalizeStudySession,
  getActiveStudyState,
  startStudySession,
} from "@/lib/study-session-service";

function makeDbSession(overrides: Partial<{
  id: string;
  userId: string;
  roadmapTaskId: string | null;
  skillId: string | null;
  startedAt: Date;
  lastResumedAt: Date | null;
  endedAt: Date | null;
  durationSeconds: number;
  status: string;
  createdAt: Date;
  roadmapTask: { id: string; title: string } | null;
  skill: { id: string; name: string } | null;
}> = {}) {
  const startedAt = overrides.startedAt ?? new Date("2026-12-10T10:00:00.000Z");
  return {
    id: overrides.id ?? "sess_1",
    userId: overrides.userId ?? "user_1",
    roadmapTaskId: overrides.roadmapTaskId ?? null,
    skillId: overrides.skillId ?? null,
    startedAt,
    lastResumedAt:
      overrides.lastResumedAt !== undefined ? overrides.lastResumedAt : startedAt,
    endedAt: overrides.endedAt ?? null,
    durationSeconds: overrides.durationSeconds ?? 0,
    status: overrides.status ?? "running",
    createdAt: overrides.createdAt ?? startedAt,
    roadmapTask: overrides.roadmapTask ?? null,
    skill: overrides.skill ?? null,
  };
}

describe("study session pure timer math", () => {
  it("computes duration from server timestamps across pause/resume cycles", () => {
    const startedAt = new Date("2026-12-10T10:00:00.000Z");

    // 15 minutes running after 900s previously accumulated while paused
    const elapsedRunning = computeElapsedStudySeconds(
      {
        status: "running",
        durationSeconds: 900,
        startedAt,
        lastResumedAt: new Date("2026-12-10T10:30:00.000Z"),
      },
      new Date("2026-12-10T10:45:00.000Z")
    );
    expect(elapsedRunning).toBe(1800);

    // Paused session ignores wall-clock passage
    const elapsedPaused = computeElapsedStudySeconds(
      {
        status: "paused",
        durationSeconds: 1234,
        startedAt,
        lastResumedAt: null,
      },
      new Date("2026-12-10T18:00:00.000Z")
    );
    expect(elapsedPaused).toBe(1234);

    // Clock skew guard: never negative
    const skewed = computeElapsedStudySeconds(
      {
        status: "running",
        durationSeconds: 100,
        startedAt,
        lastResumedAt: new Date("2026-12-10T12:00:00.000Z"),
      },
      new Date("2026-12-10T11:59:00.000Z")
    );
    expect(skewed).toBe(100);
  });

  it("enforces the 60-second minimum threshold", () => {
    expect(MIN_STUDY_SESSION_SECONDS).toBe(60);

    const underMin = calculateStudySessionXp({
      durationSeconds: 59,
      xpEarnedToday: 0,
    });
    expect(underMin).toEqual({
      qualifies: false,
      cappedDurationSeconds: 59,
      xpAwarded: 0,
      hoursLogged: 0,
    });

    const atMin = calculateStudySessionXp({
      durationSeconds: 60,
      xpEarnedToday: 0,
    });
    expect(atMin.qualifies).toBe(true);
    expect(atMin.xpAwarded).toBe(5);
    expect(atMin.hoursLogged).toBe(0.02);
  });

  it("caps a single session at 4 hours (14,400 seconds)", () => {
    expect(MAX_STUDY_SESSION_SECONDS).toBe(14400);

    const startedAt = new Date("2026-12-10T01:00:00.000Z");
    const elapsed = computeElapsedStudySeconds(
      {
        status: "running",
        durationSeconds: 0,
        startedAt,
        lastResumedAt: startedAt,
      },
      new Date("2026-12-10T11:00:00.000Z") // 10 hours later
    );
    expect(elapsed).toBe(14400);

    const cappedXp = calculateStudySessionXp({
      durationSeconds: 36000,
      xpEarnedToday: 0,
    });
    expect(cappedXp.qualifies).toBe(true);
    expect(cappedXp.cappedDurationSeconds).toBe(14400);
    expect(cappedXp.hoursLogged).toBe(4);
    expect(cappedXp.xpAwarded).toBe(40);
  });

  it("caps study XP at DAILY_STUDY_XP_CAP per day", () => {
    expect(DAILY_STUDY_XP_CAP).toBe(60);

    const partial = calculateStudySessionXp({
      durationSeconds: 7200, // 2h -> 40 raw XP
      xpEarnedToday: 50,
    });
    expect(partial.xpAwarded).toBe(10);

    const exhausted = calculateStudySessionXp({
      durationSeconds: 3600, // 1h -> 20 raw XP
      xpEarnedToday: 60,
    });
    expect(exhausted.qualifies).toBe(true);
    expect(exhausted.xpAwarded).toBe(0);
    expect(exhausted.hoursLogged).toBe(1);
  });
});

describe("study session service transactions and invariants", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("enforces single-active-session by returning existing active session", async () => {
    const existing = makeDbSession({
      id: "sess_existing",
      status: "paused",
      durationSeconds: 420,
      lastResumedAt: null,
    });
    mockPrisma.studySession.findFirst.mockResolvedValueOnce(existing);

    const now = new Date("2026-12-10T10:20:00.000Z");
    const result = await startStudySession({
      userId: "user_1",
      roadmapTaskId: "task_99",
      now,
    });

    expect(result.alreadyActive).toBe(true);
    expect(result.session.id).toBe("sess_existing");
    expect(result.session.elapsedSeconds).toBe(420);
    expect(mockPrisma.studySession.create).not.toHaveBeenCalled();
  });

  it("auto-closes an overnight stale running session at the 4h cap before starting a new one", async () => {
    const overnightStart = new Date("2026-12-09T22:00:00.000Z");
    const overnightSession = makeDbSession({
      id: "sess_overnight",
      startedAt: overnightStart,
      lastResumedAt: overnightStart,
      status: "running",
      durationSeconds: 0,
    });
    const now = new Date("2026-12-10T08:00:00.000Z"); // 10h elapsed

    mockPrisma.studySession.findFirst.mockResolvedValueOnce(overnightSession);
    mockPrisma.__tx.studySession.findUnique.mockResolvedValueOnce(overnightSession);
    mockPrisma.__tx.studySession.updateMany.mockResolvedValueOnce({ count: 1 });
    mockPrisma.__tx.activity.findMany.mockResolvedValueOnce([]);
    mockPrisma.__tx.studySession.update.mockResolvedValueOnce({
      ...overnightSession,
      status: "completed",
      endedAt: new Date("2026-12-10T02:00:00.000Z"),
      lastResumedAt: null,
      durationSeconds: 14400,
    });

    const freshSession = makeDbSession({
      id: "sess_fresh",
      startedAt: now,
      lastResumedAt: now,
      status: "running",
    });
    mockPrisma.studySession.create.mockResolvedValueOnce(freshSession);

    const started = await startStudySession({
      userId: "user_1",
      now,
    });

    expect(started.alreadyActive).toBe(false);
    expect(started.session.id).toBe("sess_fresh");
    expect(mockPrisma.__tx.studySession.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "sess_overnight" },
        data: expect.objectContaining({
          status: "completed",
          durationSeconds: 14400,
          endedAt: new Date("2026-12-10T02:00:00.000Z"),
        }),
      })
    );
  });

  it("auto-closes stale overnight session when reading active state", async () => {
    const overnightStart = new Date("2026-12-09T20:00:00.000Z");
    const overnightSession = makeDbSession({
      id: "sess_stale",
      startedAt: overnightStart,
      lastResumedAt: overnightStart,
      status: "running",
    });
    const now = new Date("2026-12-10T07:00:00.000Z");

    mockPrisma.studySession.findMany
      .mockResolvedValueOnce([overnightSession]) // activeCandidates
      .mockResolvedValueOnce([
        {
          startedAt: overnightStart,
          durationSeconds: 14400,
        },
      ]); // completedSessions
    mockPrisma.__tx.studySession.findUnique.mockResolvedValueOnce(overnightSession);
    mockPrisma.__tx.studySession.updateMany.mockResolvedValueOnce({ count: 1 });
    mockPrisma.__tx.activity.findMany.mockResolvedValueOnce([]);
    mockPrisma.__tx.studySession.update.mockResolvedValueOnce({
      ...overnightSession,
      status: "completed",
      endedAt: new Date("2026-12-10T00:00:00.000Z"),
      lastResumedAt: null,
      durationSeconds: 14400,
    });
    mockPrisma.activity.findMany.mockResolvedValueOnce([]);
    mockPrisma.profile.findUnique.mockResolvedValueOnce({ hoursPerWeek: 12 });

    const state = await getActiveStudyState("user_1", 0, now);

    expect(state.activeSession).toBeNull();
    expect(state.autoClosedSession?.id).toBe("sess_stale");
    expect(state.autoClosedSession?.durationSeconds).toBe(14400);
    expect(state.weeklyHoursGoal).toBe(12);
  });

  it("discards sessions under 60s without XP, Activity, or task hours", async () => {
    const start = new Date("2026-12-10T10:00:00.000Z");
    const stop = new Date("2026-12-10T10:00:45.000Z");
    const running = makeDbSession({
      id: "sess_short",
      startedAt: start,
      lastResumedAt: start,
      roadmapTaskId: "task_1",
      status: "running",
    });

    mockPrisma.__tx.studySession.findUnique.mockResolvedValueOnce(running);
    mockPrisma.__tx.studySession.updateMany.mockResolvedValueOnce({ count: 1 });
    mockPrisma.__tx.activity.findMany.mockResolvedValueOnce([]);
    mockPrisma.__tx.studySession.update.mockResolvedValueOnce({
      ...running,
      status: "discarded",
      endedAt: stop,
      lastResumedAt: null,
      durationSeconds: 45,
    });

    const res = await finalizeStudySession({
      userId: "user_1",
      sessionId: "sess_short",
      now: stop,
    });

    expect(res?.discarded).toBe(true);
    expect(res?.xpAwarded).toBe(0);
    expect(res?.hoursLogged).toBe(0);
    expect(res?.idempotent).toBe(false);
    expect(mockPrisma.__tx.activity.create).not.toHaveBeenCalled();
    expect(mockPrisma.__tx.user.update).not.toHaveBeenCalled();
    expect(mockPrisma.__tx.roadmapTask.update).not.toHaveBeenCalled();
    expect(mockSyncUserBadges).not.toHaveBeenCalled();
  });

  it("logs Activity, task hours, and daily-capped XP on valid stop", async () => {
    const start = new Date("2026-12-10T09:00:00.000Z");
    const stop = new Date("2026-12-10T10:30:00.000Z"); // 90m -> raw XP = 30
    const running = makeDbSession({
      id: "sess_valid",
      startedAt: start,
      lastResumedAt: start,
      roadmapTaskId: "task_1",
      skillId: "skill_1",
      status: "running",
    });

    mockPrisma.__tx.studySession.findUnique.mockResolvedValueOnce(running);
    mockPrisma.__tx.studySession.updateMany.mockResolvedValueOnce({ count: 1 });
    // User already earned 52 study XP today -> cap leaves 8 XP
    mockPrisma.__tx.activity.findMany.mockResolvedValueOnce([
      { createdAt: new Date("2026-12-10T07:00:00.000Z"), meta: { xpAwarded: 40 } },
      { createdAt: new Date("2026-12-10T08:00:00.000Z"), meta: { xpAwarded: 12 } },
    ]);
    mockPrisma.__tx.studySession.update.mockResolvedValueOnce({
      ...running,
      status: "completed",
      endedAt: stop,
      lastResumedAt: null,
      durationSeconds: 5400,
    });
    mockPrisma.__tx.roadmapTask.findFirst.mockResolvedValueOnce({
      id: "task_1",
      hoursSpent: 1.25,
    });
    mockSyncUserBadges.mockResolvedValueOnce(["STREAK_3"]);

    const res = await finalizeStudySession({
      userId: "user_1",
      sessionId: "sess_valid",
      now: stop,
      tzOffsetMinutes: 0,
    });

    expect(res?.discarded).toBe(false);
    expect(res?.idempotent).toBe(false);
    expect(res?.xpAwarded).toBe(8);
    expect(res?.hoursLogged).toBe(1.5);
    expect(res?.unlockedBadges).toEqual(["STREAK_3"]);
    expect(mockPrisma.__tx.activity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "user_1",
          type: "study_session",
          meta: expect.objectContaining({
            studySessionId: "sess_valid",
            durationSeconds: 5400,
            hours: 1.5,
            xpAwarded: 8,
          }),
        }),
      })
    );
    expect(mockPrisma.__tx.user.update).toHaveBeenCalledWith({
      where: { id: "user_1" },
      data: { xp: { increment: 8 } },
    });
    expect(mockPrisma.__tx.roadmapTask.update).toHaveBeenCalledWith({
      where: { id: "task_1" },
      data: { hoursSpent: 2.75 },
    });
  });

  it("is idempotent when stop is called twice or loses atomic claim", async () => {
    const completed = makeDbSession({
      id: "sess_done",
      status: "completed",
      durationSeconds: 1800,
      lastResumedAt: null,
      endedAt: new Date("2026-12-10T10:30:00.000Z"),
    });

    // Case 1: Already completed before second stop call
    mockPrisma.__tx.studySession.findUnique.mockResolvedValueOnce(completed);
    const replay = await finalizeStudySession({
      userId: "user_1",
      sessionId: "sess_done",
    });

    expect(replay?.idempotent).toBe(true);
    expect(replay?.xpAwarded).toBe(0);
    expect(replay?.hoursLogged).toBe(0);
    expect(replay?.unlockedBadges).toEqual([]);
    expect(mockPrisma.__tx.studySession.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.__tx.activity.create).not.toHaveBeenCalled();
    expect(mockPrisma.__tx.user.update).not.toHaveBeenCalled();

    // Case 2: Concurrent call loses atomic claim (count: 0)
    const racing = makeDbSession({
      id: "sess_race",
      status: "running",
      durationSeconds: 1800,
    });
    mockPrisma.__tx.studySession.findUnique.mockResolvedValueOnce(racing);
    mockPrisma.__tx.studySession.updateMany.mockResolvedValueOnce({ count: 0 });
    mockPrisma.__tx.studySession.findUniqueOrThrow.mockResolvedValueOnce({
      ...racing,
      status: "completed",
      lastResumedAt: null,
    });

    const concurrent = await finalizeStudySession({
      userId: "user_1",
      sessionId: "sess_race",
    });

    expect(concurrent?.idempotent).toBe(true);
    expect(concurrent?.xpAwarded).toBe(0);
    expect(mockPrisma.__tx.activity.create).not.toHaveBeenCalled();
    expect(mockPrisma.__tx.user.update).not.toHaveBeenCalled();
  });
});
