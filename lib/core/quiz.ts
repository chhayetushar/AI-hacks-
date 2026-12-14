import { clamp, scoreToLevelLabel, selfLevelToScore } from "@/lib/utils";

export type Difficulty = "easy" | "medium" | "hard";

export interface QuizQuestionItem {
  id: string;
  skillSlug: string;
  skillName: string;
  difficulty: Difficulty;
  question: string;
  options: [string, string, string, string] | string[];
  correctIndex: number;
  explanation: string;
}

export type PublicQuizQuestionItem = Omit<
  QuizQuestionItem,
  "correctIndex" | "explanation"
>;

export function sanitizeQuizQuestionForClient(
  q: QuizQuestionItem
): PublicQuizQuestionItem {
  const { correctIndex: _correctIndex, explanation: _explanation, ...pub } = q;
  void _correctIndex;
  void _explanation;
  return pub;
}

export interface QuizAnswerSubmission {
  questionId: string;
  skillSlug: string;
  skillName: string;
  difficulty: Difficulty;
  selectedIndex: number;
  correctIndex: number;
}

export interface SkillAssessmentOutcome {
  skillSlug: string;
  skillName: string;
  selfLevel: number;
  selfScoreMapped: number;
  assessedScore: number;
  finalScore: number;
  levelLabel: "None" | "Beginner" | "Intermediate" | "Advanced";
  confidenceNote: "overconfident" | "underconfident" | "calibrated";
  correctCount: number;
  totalCount: number;
}

const DIFFICULTY_WEIGHT: Record<Difficulty, number> = {
  easy: 1,
  medium: 2,
  hard: 3,
};

/**
 * Determine initial adaptive difficulty for a skill based on student's self-rating.
 * Self-rating 0 (None) begins at easy; 1-3 begin at medium.
 */
export function getInitialDifficulty(selfLevel: number): Difficulty {
  return selfLevel <= 0 ? "easy" : "medium";
}

/**
 * Advance or step down adaptive difficulty after an answer.
 */
export function getNextDifficulty(
  current: Difficulty,
  isCorrect: boolean
): Difficulty {
  if (isCorrect) {
    if (current === "easy") return "medium";
    return "hard";
  }
  if (current === "hard") return "medium";
  return "easy";
}

/**
 * Pick an unseen question matching target difficulty, falling back to adjacent difficulties.
 */
export function selectNextAdaptiveQuestion<
  T extends Pick<QuizQuestionItem, "id" | "skillSlug" | "difficulty">
>(params: {
  skillSlug: string;
  targetDifficulty: Difficulty;
  askedIds: Set<string>;
  pool: T[];
}): T | null {
  const candidates = params.pool.filter(
    (q) =>
      q.skillSlug.toLowerCase() === params.skillSlug.toLowerCase() &&
      !params.askedIds.has(q.id)
  );
  if (candidates.length === 0) return null;

  const fallbackOrder: Record<Difficulty, Difficulty[]> = {
    easy: ["easy", "medium", "hard"],
    medium: ["medium", "easy", "hard"],
    hard: ["hard", "medium", "easy"],
  };

  for (const diff of fallbackOrder[params.targetDifficulty]) {
    const match = candidates.find((c) => c.difficulty === diff);
    if (match) return match;
  }
  return candidates[0] ?? null;
}

/**
 * Score weighted responses for one skill:
 * assessedScore = round(100 * weightedCorrect / weightedTotal), weights easy=1, medium=2, hard=3
 */
export function computeAssessedSkillScore(
  answers: Pick<QuizAnswerSubmission, "difficulty" | "selectedIndex" | "correctIndex">[]
): number {
  if (answers.length === 0) return 0;
  let weightedCorrect = 0;
  let weightedTotal = 0;

  for (const ans of answers) {
    const weight = DIFFICULTY_WEIGHT[ans.difficulty] ?? 1;
    weightedTotal += weight;
    if (ans.selectedIndex === ans.correctIndex) {
      weightedCorrect += weight;
    }
  }

  if (weightedTotal === 0) return 0;
  return clamp(Math.round((100 * weightedCorrect) / weightedTotal), 0, 100);
}

/**
 * Blend assessed score (60%) and mapped self-rating (40%).
 * Self map: 0->0, 1->30, 2->60, 3->85.
 */
export function computeBlendedSkillScore(
  selfLevel: number,
  assessedScore: number | null
): number {
  const selfMapped = selfLevelToScore(selfLevel);
  if (assessedScore === null || Number.isNaN(assessedScore)) {
    return selfMapped;
  }
  return clamp(Math.round(0.6 * assessedScore + 0.4 * selfMapped), 0, 100);
}

/**
 * Compare self-rating against assessed score to detect over/underconfidence.
 */
export function classifyConfidenceDelta(
  selfLevel: number,
  assessedScore: number
): "overconfident" | "underconfident" | "calibrated" {
  const selfMapped = selfLevelToScore(selfLevel);
  const diff = selfMapped - assessedScore;
  if (diff >= 20) return "overconfident";
  if (diff <= -20) return "underconfident";
  return "calibrated";
}

/**
 * Score a full assessment submission across skills.
 */
export function scoreAssessmentSubmission(
  submissions: QuizAnswerSubmission[],
  selfLevelBySlug: Record<string, number>
): {
  overallScore: number;
  bySkill: SkillAssessmentOutcome[];
} {
  const grouped = new Map<string, QuizAnswerSubmission[]>();
  for (const sub of submissions) {
    const key = sub.skillSlug.toLowerCase();
    const arr = grouped.get(key) ?? [];
    arr.push(sub);
    grouped.set(key, arr);
  }

  const bySkill: SkillAssessmentOutcome[] = [];
  for (const [slug, list] of grouped.entries()) {
    const selfLevel = selfLevelBySlug[slug] ?? 0;
    const assessedScore = computeAssessedSkillScore(list);
    const finalScore = computeBlendedSkillScore(selfLevel, assessedScore);
    const correctCount = list.filter((a) => a.selectedIndex === a.correctIndex).length;

    bySkill.push({
      skillSlug: slug,
      skillName: list[0]?.skillName ?? slug,
      selfLevel,
      selfScoreMapped: selfLevelToScore(selfLevel),
      assessedScore,
      finalScore,
      levelLabel: scoreToLevelLabel(finalScore),
      confidenceNote: classifyConfidenceDelta(selfLevel, assessedScore),
      correctCount,
      totalCount: list.length,
    });
  }

  const overallScore =
    bySkill.length > 0
      ? Math.round(bySkill.reduce((acc, s) => acc + s.assessedScore, 0) / bySkill.length)
      : 0;

  return { overallScore, bySkill };
}

/**
 * Grade quiz submissions strictly against server-stored session questions by questionId.
 * Deduplicates duplicate questionIds and ignores client-provided metadata or answer keys.
 */
export function gradeQuizSessionAnswers(params: {
  sessionQuestions: QuizQuestionItem[];
  submissions: { questionId: string; selectedIndex: number }[];
  selfLevelBySlug: Record<string, number>;
}): {
  overallScore: number;
  bySkill: SkillAssessmentOutcome[];
  verifiedAnswers: QuizAnswerSubmission[];
} {
  const questionById = new Map(params.sessionQuestions.map((q) => [q.id, q]));
  const seen = new Set<string>();
  const verifiedAnswers: QuizAnswerSubmission[] = [];

  for (const sub of params.submissions) {
    if (seen.has(sub.questionId)) continue;
    const q = questionById.get(sub.questionId);
    if (!q) continue;
    seen.add(sub.questionId);
    verifiedAnswers.push({
      questionId: q.id,
      skillSlug: q.skillSlug,
      skillName: q.skillName,
      difficulty: q.difficulty,
      selectedIndex: sub.selectedIndex,
      correctIndex: q.correctIndex,
    });
  }

  const scored = scoreAssessmentSubmission(verifiedAnswers, params.selfLevelBySlug);
  return {
    ...scored,
    verifiedAnswers,
  };
}
