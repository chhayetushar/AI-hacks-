import { describe, expect, it } from "vitest";
import { computeRoleFits, type RoleForFit } from "@/lib/core/fit";

const sampleRoles: RoleForFit[] = [
  {
    id: "role-aiml",
    name: "AI/ML Engineer",
    slug: "ai-ml-engineer",
    category: "AI/ML",
    demandOutlook: "high",
    skills: [
      { skillId: "s1", skillName: "Python", skillSlug: "python", requiredLevel: 80, weight: 2 },
      { skillId: "s2", skillName: "Statistics", skillSlug: "statistics", requiredLevel: 70, weight: 1.5 },
      { skillId: "s3", skillName: "Machine Learning Fundamentals", skillSlug: "machine-learning-fundamentals", requiredLevel: 80, weight: 2 },
    ],
  },
  {
    id: "role-frontend",
    name: "Frontend Developer",
    slug: "frontend-developer",
    category: "Web",
    demandOutlook: "high",
    skills: [
      { skillId: "s4", skillName: "HTML", skillSlug: "html", requiredLevel: 85, weight: 1.5 },
      { skillId: "s5", skillName: "React", skillSlug: "react", requiredLevel: 85, weight: 2 },
      { skillId: "s6", skillName: "JavaScript", skillSlug: "javascript", requiredLevel: 85, weight: 2 },
    ],
  },
];

describe("computeRoleFits", () => {
  it("ranks AI/ML Engineer higher for a Python + AI/ML interested CSE student", () => {
    const results = computeRoleFits(sampleRoles, {
      degree: "B.Tech",
      branch: "Computer Science",
      interests: ["AI/ML"],
      goalType: "unsure",
      skills: [
        { skillSlug: "python", skillName: "Python", selfLevel: 3, finalScore: 82 },
        { skillSlug: "statistics", skillName: "Statistics", selfLevel: 2, finalScore: 60 },
      ],
    });

    expect(results[0].roleSlug).toBe("ai-ml-engineer");
    expect(results[0].fitScore).toBeGreaterThan(results[1].fitScore);
    expect(results[0].matchedSkills).toContain("Python");
    expect(results[0].missingSkills).toContain("Machine Learning Fundamentals");
    expect(results[0].reasoning).toContain("AI/ML");
  });

  it("bounds fit scores between 0 and 100 and rewards explicit target goal alignment", () => {
    const results = computeRoleFits(sampleRoles, {
      degree: "BCA",
      branch: "Computer Applications",
      interests: ["Web"],
      goalType: "known",
      targetRoleId: "role-frontend",
      skills: [
        { skillSlug: "html", skillName: "HTML", selfLevel: 3, finalScore: 95 },
        { skillSlug: "react", skillName: "React", selfLevel: 3, finalScore: 90 },
        { skillSlug: "javascript", skillName: "JavaScript", selfLevel: 3, finalScore: 90 },
      ],
    });

    expect(results[0].roleSlug).toBe("frontend-developer");
    expect(results[0].fitScore).toBeLessThanOrEqual(100);
    expect(results[0].fitScore).toBeGreaterThanOrEqual(85);
    expect(results[0].goalAlignment).toBe(100);
  });
});
