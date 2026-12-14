import { describe, expect, it } from "vitest";
import {
  buildStudyHeatmap,
  calculateStreakDays,
  evaluateNewlyEarnedBadges,
  toLocalDateKey,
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

  it("groups heatmap and streak counts by caller timezone over 365 days", () => {
    // 2026-11-29T20:00:00Z is already 2026-11-30 01:30 AM in IST (UTC+5:30 => tzOffset = -330)
    const ref = new Date("2026-11-29T20:00:00Z");
    expect(toLocalDateKey(ref, -330)).toBe("2026-11-30");
    expect(toLocalDateKey(ref, 0)).toBe("2026-11-29");

    const activities = [
      new Date("2026-11-29T20:00:00Z"), // 2026-11-30 IST
      new Date("2026-11-29T10:00:00Z"), // 2026-11-29 IST
      new Date("2026-11-29T12:00:00Z"), // 2026-11-29 IST (second activity same local day)
      new Date("2026-11-28T10:00:00Z"), // 2026-11-28 IST
    ];

    expect(calculateStreakDays(activities, ref, -330)).toBe(3);

    const heatmap = buildStudyHeatmap(activities, {
      referenceDate: ref,
      tzOffsetMinutes: -330,
      days: 365,
    });
    expect(heatmap).toHaveLength(365);
    expect(heatmap[heatmap.length - 1]).toEqual({ date: "2026-11-30", count: 1 });
    expect(heatmap.find((d) => d.date === "2026-11-29")?.count).toBe(2);
    expect(heatmap.find((d) => d.date === "2026-11-28")?.count).toBe(1);
  });

  it("does not truncate streaks when >60 activity events occur across consecutive local days", () => {
    const ref = new Date("2026-11-30T10:00:00Z"); // Nov 30 15:30 IST
    const manyDates: Date[] = [];

    // 70 events on Nov 30 & Nov 29 alone + events on Nov 28 & Nov 27
    for (let i = 0; i < 40; i++) {
      manyDates.push(new Date("2026-11-30T08:00:00Z"));
      manyDates.push(new Date("2026-11-29T08:00:00Z"));
    }
    manyDates.push(new Date("2026-11-28T08:00:00Z"));
    manyDates.push(new Date("2026-11-27T08:00:00Z"));

    expect(manyDates.length).toBe(82);
    expect(calculateStreakDays(manyDates, ref, -330)).toBe(4);
  });
});
