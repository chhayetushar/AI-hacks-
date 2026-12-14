export interface BadgeEvaluationInput {
  tasksDone: number;
  roadmapProgressPct: number;
  projectsCompleted: number;
  assessmentsCompleted: number;
  maxSkillScore: number;
  maxInterviewScore: number;
  streakDays: number;
  hasTargetGoal: boolean;
  existingBadgeCodes: string[];
}

export interface StudyHeatmapDay {
  date: string;
  count: number;
}

/**
 * Clamp JS Date#getTimezoneOffset() minutes (-14h..+14h) and convert a UTC timestamp
 * into the caller's local YYYY-MM-DD calendar date key.
 */
export function toLocalDateKey(date: Date, tzOffsetMinutes = 0): string {
  const safeOffset = Number.isFinite(tzOffsetMinutes)
    ? Math.max(-840, Math.min(840, Math.trunc(tzOffsetMinutes)))
    : 0;
  const shifted = new Date(date.getTime() - safeOffset * 60_000);
  return shifted.toISOString().slice(0, 10);
}

/**
 * Calculate consecutive day study streak from Activity timestamps in the caller's timezone.
 * Counts today if active today, or starts from yesterday if today has no activity yet.
 */
export function calculateStreakDays(
  activityDates: Date[],
  referenceDate: Date = new Date(),
  tzOffsetMinutes = 0
): number {
  if (activityDates.length === 0) return 0;

  const daySet = new Set(
    activityDates.map((d) => toLocalDateKey(d, tzOffsetMinutes))
  );
  const todayKey = toLocalDateKey(referenceDate, tzOffsetMinutes);
  const cursor = new Date(`${todayKey}T00:00:00.000Z`);

  if (!daySet.has(cursor.toISOString().slice(0, 10))) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    if (!daySet.has(cursor.toISOString().slice(0, 10))) {
      return 0;
    }
  }

  let streak = 0;
  while (daySet.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

/**
 * Build an ordered daily activity heatmap series covering the trailing `days` (default 365)
 * local calendar days up to `referenceDate`.
 */
export function buildStudyHeatmap(
  activityDates: Date[],
  options?: {
    referenceDate?: Date;
    tzOffsetMinutes?: number;
    days?: number;
  }
): StudyHeatmapDay[] {
  const referenceDate = options?.referenceDate ?? new Date();
  const tzOffsetMinutes = options?.tzOffsetMinutes ?? 0;
  const totalDays = Math.max(1, Math.min(371, options?.days ?? 365));

  const counts = new Map<string, number>();
  for (const d of activityDates) {
    const key = toLocalDateKey(d, tzOffsetMinutes);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const endKey = toLocalDateKey(referenceDate, tzOffsetMinutes);
  const endCursor = new Date(`${endKey}T00:00:00.000Z`);
  const startCursor = new Date(endCursor.getTime());
  startCursor.setUTCDate(startCursor.getUTCDate() - (totalDays - 1));

  const series: StudyHeatmapDay[] = [];
  const cursor = new Date(startCursor.getTime());
  for (let i = 0; i < totalDays; i++) {
    const key = cursor.toISOString().slice(0, 10);
    series.push({
      date: key,
      count: counts.get(key) ?? 0,
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return series;
}

/**
 * Deterministically decide which new badges a student earned.
 */
export function evaluateNewlyEarnedBadges(input: BadgeEvaluationInput): string[] {
  const owned = new Set(input.existingBadgeCodes);
  const newlyEarned: string[] = [];

  const check = (code: string, condition: boolean) => {
    if (condition && !owned.has(code)) {
      newlyEarned.push(code);
    }
  };

  check("GOAL_SETTER", input.hasTargetGoal);
  check("FIRST_TASK", input.tasksDone >= 1);
  check("STREAK_7", input.streakDays >= 7);
  check("FIRST_PROJECT", input.projectsCompleted >= 1);
  check("SKILL_LEVEL_UP", input.maxSkillScore >= 50);
  check("ROADMAP_HALFWAY", input.roadmapProgressPct >= 50);
  check("ASSESSMENT_PRO", input.assessmentsCompleted >= 1);
  check("INTERVIEW_READY", input.maxInterviewScore >= 7);

  return newlyEarned;
}
