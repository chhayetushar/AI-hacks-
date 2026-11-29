import { describe, expect, it } from "vitest";
import {
  computeSkillGaps,
  simulateProjectedReadiness,
  type RoleSkillRequirement,
} from "@/lib/core/gaps";

const requirements: RoleSkillRequirement[] = [
  {
    skillId: "s1",
    skillSlug: "python",
    skillName: "Python",
    requiredLevel: 80,
    weight: 2.0,
    prerequisites: [],
  },
  {
    skillId: "s2",
    skillSlug: "pandas-numpy",
    skillName: "Pandas & NumPy",
    requiredLevel: 75,
    weight: 1.5,
    prerequisites: ["python"],
  },
  {
    skillId: "s3",
    skillSlug: "machine-learning-fundamentals",
    skillName: "Machine Learning Fundamentals",
    requiredLevel: 80,
    weight: 2.0,
    prerequisites: ["python", "pandas-numpy"],
  },
];

describe("skill-gap analysis and simulator", () => {
  it("computes weighted readiness and orders prerequisite skills before dependents", () => {
    const summary = computeSkillGaps(requirements, [
      { skillSlug: "python", skillName: "Python", finalScore: 40 },
      { skillSlug: "pandas-numpy", skillName: "Pandas & NumPy", finalScore: 20 },
      { skillSlug: "machine-learning-fundamentals", skillName: "Machine Learning Fundamentals", finalScore: 0 },
    ]);

    // python coverage = 0.5 (w=2 -> 1.0)
    // pandas coverage = 20/75 = 0.2667 (w=1.5 -> 0.4)
    // ml coverage = 0 (w=2 -> 0)
    // total = 1.4 / 5.5 = 25.45% -> 25
    expect(summary.readinessScore).toBe(25);
    const orderedSlugs = summary.gaps.map((g) => g.skillSlug);
    expect(orderedSlugs.indexOf("python")).toBeLessThan(
      orderedSlugs.indexOf("pandas-numpy")
    );
    expect(orderedSlugs.indexOf("pandas-numpy")).toBeLessThan(
      orderedSlugs.indexOf("machine-learning-fundamentals")
    );
  });

  it("simulates projected readiness increase when roadmap hours are planned", () => {
    const sim = simulateProjectedReadiness({
      requirements,
      userSkills: [
        { skillSlug: "python", skillName: "Python", finalScore: 60 },
        { skillSlug: "pandas-numpy", skillName: "Pandas & NumPy", finalScore: 20 },
        { skillSlug: "machine-learning-fundamentals", skillName: "Machine Learning Fundamentals", finalScore: 0 },
      ],
      plannedHoursBySkillSlug: {
        python: 10,
        "pandas-numpy": 15,
        "machine-learning-fundamentals": 25,
      },
    });

    expect(sim.projectedReadiness).toBeGreaterThan(sim.currentReadiness);
    expect(sim.delta).toBe(sim.projectedReadiness - sim.currentReadiness);
  });
});
