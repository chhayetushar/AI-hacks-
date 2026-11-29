import { describe, expect, it } from "vitest";
import {
  classifyConfidenceDelta,
  computeAssessedSkillScore,
  computeBlendedSkillScore,
  getInitialDifficulty,
  getNextDifficulty,
  scoreAssessmentSubmission,
  selectNextAdaptiveQuestion,
  type QuizQuestionItem,
} from "@/lib/core/quiz";

describe("adaptive quiz engine and scoring", () => {
  it("starts at easy for selfLevel 0 and medium for selfLevel >= 1", () => {
    expect(getInitialDifficulty(0)).toBe("easy");
    expect(getInitialDifficulty(1)).toBe("medium");
    expect(getInitialDifficulty(3)).toBe("medium");
  });

  it("steps difficulty up on correct and down on wrong answers", () => {
    expect(getNextDifficulty("easy", true)).toBe("medium");
    expect(getNextDifficulty("medium", true)).toBe("hard");
    expect(getNextDifficulty("hard", true)).toBe("hard");
    expect(getNextDifficulty("hard", false)).toBe("medium");
    expect(getNextDifficulty("medium", false)).toBe("easy");
    expect(getNextDifficulty("easy", false)).toBe("easy");
  });

  it("weights easy=1, medium=2, hard=3 in assessedScore", () => {
    // 1 easy right (+1), 1 hard wrong (0/3), 1 medium right (+2) -> 3/6 = 50%
    const score = computeAssessedSkillScore([
      { difficulty: "easy", selectedIndex: 0, correctIndex: 0 },
      { difficulty: "hard", selectedIndex: 1, correctIndex: 0 },
      { difficulty: "medium", selectedIndex: 2, correctIndex: 2 },
    ]);
    expect(score).toBe(50);
  });

  it("blends 60% assessed + 40% mapped self-rating", () => {
    // selfLevel 2 -> 60; assessed 80 -> 0.6*80 + 0.4*60 = 48 + 24 = 72
    expect(computeBlendedSkillScore(2, 80)).toBe(72);
    // selfLevel 3 -> 85; assessed 20 -> 12 + 34 = 46
    expect(computeBlendedSkillScore(3, 20)).toBe(46);
    // Quick mode (null assessed) falls back to mapped selfLevel
    expect(computeBlendedSkillScore(1, null)).toBe(30);
  });

  it("detects overconfidence and underconfidence accurately", () => {
    expect(classifyConfidenceDelta(3, 35)).toBe("overconfident"); // 85 - 35 = 50
    expect(classifyConfidenceDelta(0, 50)).toBe("underconfident"); // 0 - 50 = -50
    expect(classifyConfidenceDelta(2, 65)).toBe("calibrated"); // 60 - 65 = -5
  });

  it("selects unseen adaptive questions with graceful fallback", () => {
    const pool: QuizQuestionItem[] = [
      { id: "q1", skillSlug: "python", skillName: "Python", difficulty: "easy", question: "E1", options: ["a", "b", "c", "d"], correctIndex: 0, explanation: "" },
      { id: "q2", skillSlug: "python", skillName: "Python", difficulty: "hard", question: "H1", options: ["a", "b", "c", "d"], correctIndex: 1, explanation: "" },
    ];
    const picked = selectNextAdaptiveQuestion({
      skillSlug: "python",
      targetDifficulty: "medium",
      askedIds: new Set(["q1"]),
      pool,
    });
    expect(picked?.id).toBe("q2");
  });

  it("scores a full submission across skills", () => {
    const result = scoreAssessmentSubmission(
      [
        { questionId: "1", skillSlug: "python", skillName: "Python", difficulty: "medium", selectedIndex: 0, correctIndex: 0 },
        { questionId: "2", skillSlug: "python", skillName: "Python", difficulty: "hard", selectedIndex: 1, correctIndex: 1 },
        { questionId: "3", skillSlug: "sql", skillName: "SQL", difficulty: "easy", selectedIndex: 2, correctIndex: 0 },
      ],
      { python: 2, sql: 1 }
    );

    expect(result.overallScore).toBe(50);
    const py = result.bySkill.find((s) => s.skillSlug === "python");
    const sql = result.bySkill.find((s) => s.skillSlug === "sql");
    expect(py?.assessedScore).toBe(100);
    expect(py?.finalScore).toBe(84); // 0.6*100 + 0.4*60
    expect(py?.levelLabel).toBe("Advanced");
    expect(sql?.assessedScore).toBe(0);
    expect(sql?.finalScore).toBe(12); // 0.6*0 + 0.4*30
    expect(sql?.levelLabel).toBe("None");
  });
});
