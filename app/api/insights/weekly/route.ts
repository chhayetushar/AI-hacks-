import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import { computeSkillGaps } from "@/lib/core/gaps";
import { calculateStreakDays } from "@/lib/core/streaks";
import { callGeminiStructured } from "@/lib/ai/client";
import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { buildStudentContext } from "@/lib/ai/sanitize";
import { WeeklyInsightSchema } from "@/lib/ai/schemas";
import { buildWeeklyInsightPrompt } from "@/lib/ai/prompts/insights";
import { fallbackWeeklyInsight } from "@/lib/ai/fallback";
import { loadUserRoleGapInputs } from "@/lib/gap-service";

function getIsoWeekKey(date: Date): string {
  const temp = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = temp.getUTCDay() || 7;
  temp.setUTCDate(temp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((temp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${temp.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

const bodySchema = z.object({ refresh: z.boolean().optional() }).optional();

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const raw = await request.json().catch(() => ({}));
    const body = bodySchema.parse(raw) ?? {};

    const rate = await checkAiRateLimit(session.userId);
    if (!rate.allowed) {
      return apiError("RATE_LIMITED", `Rate limit reached. Retry in ${rate.retryAfterSeconds}s.`, 429);
    }

    const [{ context }, activeRoadmap, activities, inputs] = await Promise.all([
      buildStudentContext(session.userId),
      prisma.roadmap.findFirst({
        where: { userId: session.userId, active: true },
        include: { tasks: true },
      }),
      prisma.activity.findMany({
        where: { userId: session.userId },
        select: { createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
      loadUserRoleGapInputs(session.userId),
    ]);

    const tasks = activeRoadmap?.tasks.filter((t) => !t.skipped) ?? [];
    const firstIncomplete = tasks.find((t) => !t.done);
    const activeWeek = firstIncomplete?.weekNumber ?? 1;
    const weekTasks = tasks.filter((t) => t.weekNumber === activeWeek);
    const tasksDoneThisWeek = weekTasks.filter((t) => t.done).length;
    const hoursLogged = Math.round(
      tasks
        .filter((t) => t.done)
        .reduce((sum, t) => sum + (t.hoursSpent ?? t.estimatedHours), 0) * 10
    ) / 10;

    const sortedSkills = [...context.skills].sort(
      (a, b) => (b.finalScore ?? 0) - (a.finalScore ?? 0)
    );
    const strongestSkill = sortedSkills[0]?.name ?? "Foundational Programming";

    const computedGaps = inputs.targetRole
      ? computeSkillGaps(inputs.toRequirements(inputs.targetRole), inputs.skillCoverage)
      : null;
    const topGap = computedGaps?.gaps[0]?.skillName ?? "Core Role Practice";
    const streakDays = calculateStreakDays(activities.map((a) => a.createdAt));

    const prompt = buildWeeklyInsightPrompt({
      student: context,
      tasksDoneThisWeek,
      tasksPlannedThisWeek: weekTasks.length,
      hoursLogged,
      strongestSkill,
      topGap,
      streakDays,
    });

    const weekKey = getIsoWeekKey(new Date());
    const result = await callGeminiStructured({
      feature: "weekly_insight",
      cacheInput: {
        userId: session.userId,
        weekKey,
        tasksDoneThisWeek,
        hoursLogged,
        topGap,
      },
      systemInstruction: prompt.systemInstruction,
      userPrompt: prompt.userPrompt,
      schema: WeeklyInsightSchema,
      bypassCache: Boolean(body.refresh),
      fallback: () =>
        fallbackWeeklyInsight({
          tasksDoneThisWeek,
          tasksPlannedThisWeek: weekTasks.length,
          hoursLogged,
          strongestSkill,
          topGap,
        }),
    });

    return NextResponse.json({
      insight: result.data,
      weekKey,
      source: result.source,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
