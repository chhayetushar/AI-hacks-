import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import { computeSkillGaps } from "@/lib/core/gaps";
import { evaluateAdaptationTriggers } from "@/lib/core/roadmap";
import {
  buildStudyHeatmap,
  calculateStreakDays,
  toLocalDateKey,
} from "@/lib/core/streaks";
import { loadUserRoleGapInputs } from "@/lib/gap-service";
import { selfLevelToScore } from "@/lib/utils";

export const GET = withApiContext(async function GET(request: Request) {
  try {
    const session = await requireSessionUser();
    const userId = session.userId;
    const { searchParams } = new URL(request.url);
    const rawOffset = Number(searchParams.get("tzOffset") ?? 0);
    const tzOffsetMinutes = Number.isFinite(rawOffset)
      ? Math.max(-840, Math.min(840, Math.trunc(rawOffset)))
      : 0;
    const now = new Date();
    const heatmapWindowStart = new Date(
      now.getTime() - 366 * 24 * 60 * 60 * 1000
    );

    const [
      user,
      activeRoadmap,
      gapReports,
      userProjects,
      allBadges,
      userBadges,
      activities,
      studySessions,
      userSkills,
      inputs,
    ] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, email: true, xp: true, isDemo: true },
      }),
      prisma.roadmap.findFirst({
        where: { userId, active: true },
        include: {
          role: { select: { id: true, name: true, slug: true } },
          tasks: {
            include: { skill: { select: { name: true, slug: true } } },
            orderBy: [{ weekNumber: "asc" }, { orderIndex: "asc" }],
          },
        },
      }),
      prisma.gapReport.findMany({
        where: { userId },
        orderBy: { createdAt: "asc" },
        take: 10,
      }),
      prisma.userProject.findMany({
        where: { userId },
        include: { project: true },
      }),
      prisma.badge.findMany({ orderBy: { code: "asc" } }),
      prisma.userBadge.findMany({
        where: { userId },
        include: { badge: true },
      }),
      prisma.activity.findMany({
        where: {
          userId,
          createdAt: { gte: heatmapWindowStart },
        },
        select: { createdAt: true },
        orderBy: { createdAt: "asc" },
      }),
      prisma.studySession.findMany({
        where: {
          userId,
          status: "completed",
        },
        select: {
          durationSeconds: true,
          roadmapTaskId: true,
          startedAt: true,
        },
      }),
      prisma.userSkill.findMany({
        where: { userId },
        include: { skill: true },
      }),
      loadUserRoleGapInputs(userId),
    ]);

    const tasks = activeRoadmap?.tasks ?? [];
    const activeTasks = tasks.filter((t) => !t.skipped);
    const doneTasks = activeTasks.filter((t) => t.done);
    const roadmapProgressPct =
      activeTasks.length > 0
        ? Math.round((doneTasks.length / activeTasks.length) * 100)
        : 0;

    // Determine current roadmap week
    let currentWeek = 1;
    if (activeRoadmap) {
      const firstIncomplete = activeTasks.find((t) => !t.done);
      currentWeek = firstIncomplete?.weekNumber ?? activeRoadmap.weeks;
    }

    const thisWeekTasks = activeTasks.filter((t) => t.weekNumber === currentWeek);
    const thisWeekDone = thisWeekTasks.filter((t) => t.done).length;
    const nextTask = activeTasks.find((t) => !t.done) ?? null;

    const hoursPlanned =
      Math.round(
        activeTasks.reduce((sum, t) => sum + t.estimatedHours, 0) * 10
      ) / 10;
    const taskHoursLogged = activeTasks.reduce(
      (sum, t) =>
        sum + (t.done ? (t.hoursSpent ?? t.estimatedHours) : (t.hoursSpent ?? 0)),
      0
    );
    const activeTaskIds = new Set(activeTasks.map((t) => t.id));
    const unlinkedSessionHours = studySessions.reduce(
      (sum, s) =>
        s.roadmapTaskId && activeTaskIds.has(s.roadmapTaskId)
          ? sum
          : sum + s.durationSeconds / 3600,
      0
    );
    const hoursLogged =
      Math.round((taskHoursLogged + unlinkedSessionHours) * 10) / 10;

    const activityDates = activities.map((a) => a.createdAt);
    const streakDays = calculateStreakDays(activityDates, now, tzOffsetMinutes);
    const todayKey = toLocalDateKey(now, tzOffsetMinutes);
    const checkedInToday = activityDates.some(
      (d) => toLocalDateKey(d, tzOffsetMinutes) === todayKey
    );
    const studyHeatmapDays = buildStudyHeatmap(activityDates, {
      referenceDate: now,
      tzOffsetMinutes,
      days: 365,
    });
    const studyHeatmap = {
      days: studyHeatmapDays,
      totalActivities: activityDates.length,
      activeDays: studyHeatmapDays.filter((d) => d.count > 0).length,
    };

    const skillsImproved = userSkills.filter(
      (us) =>
        us.finalScore >= 50 ||
        (typeof us.assessedScore === "number" &&
          us.assessedScore > selfLevelToScore(us.selfLevel))
    ).length;

    const targetRole = inputs.targetRole;
    const liveGapSummary = targetRole
      ? computeSkillGaps(inputs.toRequirements(targetRole), inputs.skillCoverage)
      : null;

    const latestReadiness =
      liveGapSummary?.readinessScore ??
      gapReports[gapReports.length - 1]?.readiness ??
      0;

    // Weekly completion bar chart
    const weeklyCompletionChart = activeRoadmap
      ? Array.from({ length: activeRoadmap.weeks }, (_, idx) => {
          const wk = idx + 1;
          const wkTasks = activeTasks.filter((t) => t.weekNumber === wk);
          return {
            week: `W${wk}`,
            planned: wkTasks.length,
            done: wkTasks.filter((t) => t.done).length,
          };
        })
      : [];

    // Readiness trend line chart
    const readinessTrendChart = gapReports.map((gr, idx) => ({
      label: `${gr.createdAt.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      })} (#${idx + 1})`,
      readiness: Math.round(gr.readiness),
    }));
    if (
      liveGapSummary &&
      (readinessTrendChart.length === 0 ||
        readinessTrendChart[readinessTrendChart.length - 1]?.readiness !==
          liveGapSummary.readinessScore)
    ) {
      readinessTrendChart.push({
        label: "Now",
        readiness: liveGapSummary.readinessScore,
      });
    }

    // Skills radar (baseline vs now vs target)
    const userSkillBySlug = new Map(
      userSkills.map((us) => [us.skill.slug.toLowerCase(), us])
    );
    const skillsRadarChart = (targetRole?.roleSkills ?? [])
      .slice(0, 7)
      .map((rs) => {
        const us = userSkillBySlug.get(rs.skill.slug.toLowerCase());
        return {
          skill:
            rs.skill.name.length > 14
              ? `${rs.skill.name.slice(0, 12)}…`
              : rs.skill.name,
          baseline: us ? selfLevelToScore(us.selfLevel) : 0,
          current: Math.round(us?.finalScore ?? 0),
          target: rs.requiredLevel,
        };
      });

    // Adaptation trigger check
    let adaptationTrigger = {
      shouldAdapt: false,
      reasons: [] as string[],
      mode: "none" as "ahead" | "behind" | "recalibrated" | "none",
    };
    if (activeRoadmap) {
      const msElapsed = Date.now() - activeRoadmap.createdAt.getTime();
      const elapsedWeek = Math.max(
        1,
        Math.min(
          activeRoadmap.weeks,
          Math.ceil(msElapsed / (7 * 24 * 60 * 60 * 1000))
        )
      );
      const staleFlags =
        (inputs.profile?.staleFlags as Record<string, boolean> | null) ?? {};
      adaptationTrigger = evaluateAdaptationTriggers({
        tasks: activeRoadmap.tasks,
        currentWeekNumber: elapsedWeek,
        profileStale: Boolean(staleFlags.roadmap),
      });
    }

    const earnedBadgeMap = new Map(
      userBadges.map((ub) => [ub.badge.code, ub.earnedAt])
    );

    const roadmapPhases =
      (activeRoadmap?.data as {
        phases?: {
          name: string;
          weekStart: number;
          weekEnd: number;
          weeks?: { weekNumber: number; milestone: string }[];
        }[];
      } | null)?.phases ?? [];

    const milestones = roadmapPhases.flatMap((p) =>
      (p.weeks ?? []).map((w) => {
        const wTasks = activeTasks.filter((t) => t.weekNumber === w.weekNumber);
        const completed =
          wTasks.length > 0 && wTasks.every((t) => t.done);
        return {
          weekNumber: w.weekNumber,
          phase: p.name,
          milestone: w.milestone,
          completed,
        };
      })
    );

    return NextResponse.json({
      user,
      targetRole: targetRole
        ? { id: targetRole.id, name: targetRole.name, slug: targetRole.slug }
        : null,
      readinessScore: Math.round(latestReadiness),
      nextStepTask: nextTask,
      stats: {
        roadmapProgressPct,
        tasksDone: doneTasks.length,
        tasksTotal: activeTasks.length,
        thisWeekDone,
        thisWeekPlanned: thisWeekTasks.length,
        currentWeek,
        streakDays,
        checkedInToday,
        hoursLogged,
        hoursPlanned,
        skillsImproved,
        projectsCompleted: userProjects.filter((p) => p.status === "completed")
          .length,
      },
      charts: {
        weeklyCompletion: weeklyCompletionChart,
        readinessTrend: readinessTrendChart,
        skillsRadar: skillsRadarChart,
      },
      milestones: milestones.slice(0, 6),
      studyHeatmap,
      badges: allBadges.map((b) => ({
        ...b,
        earned: earnedBadgeMap.has(b.code),
        earnedAt: earnedBadgeMap.get(b.code) ?? null,
      })),
      adaptationTrigger,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
