import { prisma } from "@/lib/db";
import {
  calculateStreakDays,
  evaluateNewlyEarnedBadges,
} from "@/lib/core/streaks";

/**
 * Evaluate and persist any newly earned badges for a user from current DB state.
 * Returns the list of newly unlocked badge objects.
 */
export async function syncUserBadges(userId: string, tzOffsetMinutes = 0) {
  const now = new Date();
  const windowStart = new Date(now.getTime() - 366 * 24 * 60 * 60 * 1000);
  const [
    profile,
    activeRoadmap,
    projectsCompleted,
    assessmentsCompleted,
    userSkills,
    maxInterview,
    activities,
    existingBadges,
    allBadges,
  ] = await Promise.all([
    prisma.profile.findUnique({ where: { userId }, select: { targetRoleId: true } }),
    prisma.roadmap.findFirst({
      where: { userId, active: true },
      include: { tasks: { select: { done: true } } },
    }),
    prisma.userProject.count({ where: { userId, status: "completed" } }),
    prisma.assessmentAttempt.count({ where: { userId } }),
    prisma.userSkill.findMany({ where: { userId }, select: { finalScore: true } }),
    prisma.interviewAttempt.aggregate({
      where: { userId },
      _max: { score: true },
    }),
    prisma.activity.findMany({
      where: {
        userId,
        createdAt: { gte: windowStart },
      },
      select: { createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.userBadge.findMany({
      where: { userId },
      include: { badge: true },
    }),
    prisma.badge.findMany(),
  ]);

  const tasks = activeRoadmap?.tasks ?? [];
  const tasksDone = tasks.filter((t) => t.done).length;
  const roadmapProgressPct =
    tasks.length > 0 ? Math.round((tasksDone / tasks.length) * 100) : 0;

  const maxSkillScore = userSkills.reduce(
    (max, s) => Math.max(max, s.finalScore),
    0
  );
  const streakDays = calculateStreakDays(
    activities.map((a) => a.createdAt),
    now,
    tzOffsetMinutes
  );

  const newCodes = evaluateNewlyEarnedBadges({
    tasksDone,
    roadmapProgressPct,
    projectsCompleted,
    assessmentsCompleted,
    maxSkillScore,
    maxInterviewScore: maxInterview._max.score ?? 0,
    streakDays,
    hasTargetGoal: Boolean(profile?.targetRoleId),
    existingBadgeCodes: existingBadges.map((ub) => ub.badge.code),
  });

  if (newCodes.length === 0) return [];

  const badgeByCode = new Map(allBadges.map((b) => [b.code, b]));
  const unlocked = [];

  for (const code of newCodes) {
    const badge = badgeByCode.get(code);
    if (!badge) continue;
    await prisma.userBadge.upsert({
      where: { userId_badgeId: { userId, badgeId: badge.id } },
      update: {},
      create: { userId, badgeId: badge.id },
    });
    unlocked.push(badge);
  }

  return unlocked;
}
