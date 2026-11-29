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

function toUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Calculate consecutive day study streak from Activity timestamps.
 * Counts today if active today, or starts from yesterday if today has no activity yet.
 */
export function calculateStreakDays(
  activityDates: Date[],
  referenceDate: Date = new Date()
): number {
  if (activityDates.length === 0) return 0;

  const daySet = new Set(activityDates.map(toUtcDateKey));
  const cursor = new Date(
    Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate()
    )
  );

  if (!daySet.has(toUtcDateKey(cursor))) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    if (!daySet.has(toUtcDateKey(cursor))) {
      return 0;
    }
  }

  let streak = 0;
  while (daySet.has(toUtcDateKey(cursor))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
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
