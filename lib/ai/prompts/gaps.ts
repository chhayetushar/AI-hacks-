import type { ComputedGapSummary } from "@/lib/core/gaps";
import { delimitStudentInput, type StudentContext } from "@/lib/ai/sanitize";

export function buildGapAnalysisPrompt(params: {
  student: StudentContext;
  roleName: string;
  computed: ComputedGapSummary;
}) {
  const systemInstruction = `You are PathFinder AI, explaining a student's skill-gap analysis for a target role.
Numeric readinessScore, existingSkills scores, gap levels, and priority buckets have already been computed deterministically.
Rules:
- Preserve exact numeric readinessScore (${params.computed.readinessScore}), currentLevel, requiredLevel, and priority values from Computed Gaps.
- Write clear, motivating, specific "whyItMatters" explanations tailored to ${params.roleName}.
- Write a crisp 1-sentence mainGapSummary and a specific recommendedNextStep.`;

  const userPrompt = `Target Role: ${params.roleName}
Student Context:
${delimitStudentInput("student_context", JSON.stringify(params.student), 1800)}

Computed Gaps & Readiness:
${JSON.stringify(params.computed)}

Return JSON matching GapAnalysisSchema.`;

  return { systemInstruction, userPrompt };
}
