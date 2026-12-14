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

  it("matches weeks by weekNumber instead of array index and keeps final build/review task on overflow", () => {
    const outOfOrderWithOverflow: GeneratedRoadmapSpec = {
      title: "Gapped Week Plan",
      summary: "Test",
      totalHours: 40,
      phases: [
        {
          name: "Foundations",
          weekStart: 1,
          weekEnd: 3,
          goal: "Learn & Build",
          weeks: [
            {
              weekNumber: 1,
              focus: "Week 1 Overpacked",
              hoursBudget: 2,
              milestone: "Build mini CLI",
              tasks: [
                {
                  title: "Intro reading",
                  description: "Read",
                  type: "learn",
                  estimatedHours: 2,
                  skill: "Python",
                  resources: [],
                },
                {
                  title: "Syntax drills",
                  description: "Practice",
                  type: "practice",
                  estimatedHours: 2,
                  skill: "Python",
                  resources: [],
                },
                {
                  title: "Final capstone mini-build",
                  description: "Ship CLI",
                  type: "build",
                  estimatedHours: 2,
                  skill: "Python",
                  resources: [],
                },
              ],
            },
            // Week 2 intentionally omitted by LLM; Week 3 returned directly
            {
              weekNumber: 3,
              focus: "Week 3 Explicit Focus",
              hoursBudget: 2,
              milestone: "Review ML",
              tasks: [
                {
                  title: "ML evaluation review",
                  description: "Review",
                  type: "review",
                  estimatedHours: 2,
                  skill: "Machine Learning Fundamentals",
                  resources: [],
                },
              ],
            },
          ],
        },
      ],
    };

    const repaired = validateAndRepairRoadmap({
      roadmap: outOfOrderWithOverflow,
      hoursPerWeek: 1, // Forces trimming tasks in Week 1 where 3 tasks x 0.5h = 1.5h > 1h
      timelineWeeks: 3,
      gaps: sampleGaps,
    });

    const weeks = repaired.phases.flatMap((p) => p.weeks);
    expect(weeks).toHaveLength(3);

    const w1 = weeks.find((w) => w.weekNumber === 1)!;
    const w2 = weeks.find((w) => w.weekNumber === 2)!;
    const w3 = weeks.find((w) => w.weekNumber === 3)!;

    // Final build task in Week 1 MUST be preserved despite overflow trim
    expect(w1.tasks.some((t) => t.title === "Final capstone mini-build")).toBe(true);
    expect(w1.tasks.reduce((s, t) => s + t.estimatedHours, 0)).toBeLessThanOrEqual(1);

    // Week 2 got a synthesized fallback week instead of shifting Week 3 into Week 2
    expect(w2.focus).not.toBe("Week 3 Explicit Focus");
    expect(w3.focus).toBe("Week 3 Explicit Focus");
  });
});
