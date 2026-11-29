import { describe, expect, it } from "vitest";
import {
  estimatePeerBenchmark,
  evaluateAdaptationTriggers,
  evaluateStudyRealityCheck,
  validateAndRepairRoadmap,
  type GeneratedRoadmapSpec,
} from "@/lib/core/roadmap";
import type { ComputedGapItem } from "@/lib/core/gaps";

const sampleGaps: ComputedGapItem[] = [
  {
    skillId: "s1",
    skillSlug: "python",
    skillName: "Python",
    currentLevel: 30,
    requiredLevel: 80,
    gap: 50,
    coverage: 0.375,
    weight: 2,
    priorityScore: 1.25,
    priority: "high",
    estimatedHours: 26,
    prerequisites: [],
  },
  {
    skillId: "s2",
    skillSlug: "machine-learning-fundamentals",
    skillName: "Machine Learning Fundamentals",
    currentLevel: 10,
    requiredLevel: 80,
    gap: 70,
    coverage: 0.125,
    weight: 2,
    priorityScore: 1.75,
    priority: "high",
    estimatedHours: 36,
    prerequisites: ["python"],
  },
  {
    skillId: "s3",
    skillSlug: "mlops-basics",
    skillName: "MLOps Basics",
    currentLevel: 0,
    requiredLevel: 55,
    gap: 55,
    coverage: 0,
    weight: 1,
    priorityScore: 1,
    priority: "low",
    estimatedHours: 19,
    prerequisites: [],
  },
];

describe("roadmap budgeting, repair, reality check & adaptation", () => {
  it("repairs over-budget weeks and mismatched week counts", () => {
    const oversized: GeneratedRoadmapSpec = {
      title: "Test Plan",
      summary: "Test",
      totalHours: 200,
      phases: [
        {
          name: "Phase 1",
          weekStart: 1,
          weekEnd: 2,
          goal: "Learn",
          weeks: [
            {
              weekNumber: 1,
              focus: "Python",
              hoursBudget: 10,
              milestone: "Done",
              tasks: [
                {
                  title: "Big task",
                  description: "Desc",
                  type: "learn",
                  estimatedHours: 18,
                  skill: "Python",
                  resources: [],
                },
                {
                  title: "Second task",
                  description: "Desc",
                  type: "practice",
                  estimatedHours: 6,
                  skill: "Python",
                  resources: [],
                },
              ],
            },
          ],
        },
      ],
    };

    const repaired = validateAndRepairRoadmap({
      roadmap: oversized,
      hoursPerWeek: 10,
      timelineWeeks: 4,
      gaps: sampleGaps,
    });

    const allWeeks = repaired.phases.flatMap((p) => p.weeks);
    expect(allWeeks).toHaveLength(4);
    for (const w of allWeeks) {
      const sum = w.tasks.reduce((acc, t) => acc + t.estimatedHours, 0);
      expect(sum).toBeLessThanOrEqual(10);
      expect(w.tasks.every((t) => t.resources.length > 0)).toBe(true);
    }
  });

  it("flags tight study budgets in reality check and gives peer benchmarks", () => {
    const check = evaluateStudyRealityCheck({
      gaps: sampleGaps,
      hoursPerWeek: 4,
      timelineWeeks: 6, // 24h budget vs ~101h needed
    });
    expect(check.feasible).toBe(false);
    expect(check.recommendedWeeks).toBeGreaterThan(6);
    expect(check.warningMessage).toBeTruthy();

    const bench = estimatePeerBenchmark({ readinessScore: 45, hoursPerWeek: 10 });
    expect(bench.typicalWeeks).toBeGreaterThanOrEqual(4);
  });

  it("triggers adaptation on >=3 overdue tasks or >120% pace", () => {
    const behind = evaluateAdaptationTriggers({
      currentWeekNumber: 4,
      tasks: [
        { weekNumber: 1, done: false, skipped: false },
        { weekNumber: 2, done: false, skipped: false },
        { weekNumber: 3, done: false, skipped: false },
        { weekNumber: 4, done: false, skipped: false },
      ],
    });
    expect(behind.shouldAdapt).toBe(true);
    expect(behind.mode).toBe("behind");

    const ahead = evaluateAdaptationTriggers({
      currentWeekNumber: 2,
      tasks: [
        { weekNumber: 1, done: true, skipped: false },
        { weekNumber: 2, done: true, skipped: false },
        { weekNumber: 3, done: true, skipped: false },
        { weekNumber: 4, done: false, skipped: false },
      ],
    });
    expect(ahead.shouldAdapt).toBe(true);
    expect(ahead.mode).toBe("ahead");
  });
});
