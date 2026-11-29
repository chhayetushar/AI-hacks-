import { describe, expect, it } from "vitest";
import {
  calculateStreakDays,
  evaluateNewlyEarnedBadges,
} from "@/lib/core/streaks";

describe("streaks and badge rules", () => {
  it("counts consecutive activity days up to today or yesterday", () => {
    const ref = new Date("2026-11-29T12:00:00Z");
    const dates = [
      new Date("2026-11-29T08:00:00Z"),
      new Date("2026-11-28T20:00:00Z"),
      new Date("2026-11-27T10:00:00Z"),
      new Date("2026-11-25T10:00:00Z"), // gap on 26th
    ];
    expect(calculateStreakDays(dates, ref)).toBe(3);

    // Still active streak if last activity was yesterday
    const yesterdayOnly = [
      new Date("2026-11-28T10:00:00Z"),
      new Date("2026-11-27T10:00:00Z"),
    ];
    expect(calculateStreakDays(yesterdayOnly, ref)).toBe(2);

    // Broken streak if last activity was 2 days ago
    expect(calculateStreakDays([new Date("2026-11-27T10:00:00Z")], ref)).toBe(0);
  });

  it("unlocks only newly achieved badges without duplicates", () => {
    const earned = evaluateNewlyEarnedBadges({
      tasksDone: 5,
      roadmapProgressPct: 55,
      projectsCompleted: 1,
      assessmentsCompleted: 1,
      maxSkillScore: 68,
      maxInterviewScore: 8,
      streakDays: 7,
      hasTargetGoal: true,
      existingBadgeCodes: ["GOAL_SETTER", "FIRST_TASK"],
    });

    expect(earned).not.toContain("GOAL_SETTER");
    expect(earned).not.toContain("FIRST_TASK");
    expect(earned).toContain("STREAK_7");
    expect(earned).toContain("FIRST_PROJECT");
    expect(earned).toContain("SKILL_LEVEL_UP");
    expect(earned).toContain("ROADMAP_HALFWAY");
    expect(earned).toContain("ASSESSMENT_PRO");
    expect(earned).toContain("INTERVIEW_READY");
  });
});
