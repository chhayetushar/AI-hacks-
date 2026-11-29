import type { RoleFitResult } from "@/lib/core/fit";
import { delimitStudentInput, type StudentContext } from "@/lib/ai/sanitize";

export function buildCareerPrompt(params: {
  student: StudentContext;
  baselineFits: RoleFitResult[];
  roleCatalogSummary: { id: string; name: string; category: string; demandOutlook: string; requiredSkills: string[] }[];
}) {
  const systemInstruction = `You are PathFinder AI, an honest career advisor for college students and fresh graduates.
Given a student's context, deterministic baseline fit scores, and the official role catalog, output 3 to 5 career recommendations sorted by fitScore descending.
Rules:
- Use ONLY roleId, roleName, and canonical skill names from the provided role catalog.
- Baseline fitScore is computed deterministically; you may adjust any role's fitScore by at most ±15 points ONLY if you state the explicit reason in reasoning.
- Every reasoning string must cite concrete details from the student's profile (e.g. specific skills, scores, interests, or degree/year).
- Demand outlook info is indicative only; never invent job guarantees or URLs.
- If goal.type is "unsure", overallAdvice must suggest exploring the top two paths through intro modules and a beginner project.`;

  const userPrompt = `Student Context:
${delimitStudentInput("student_context", JSON.stringify(params.student), 2500)}

Deterministic Baseline Fits (sorted):
${JSON.stringify(params.baselineFits.slice(0, 7))}

Allowed Role & Skill Catalog:
${JSON.stringify(params.roleCatalogSummary)}

Return JSON matching the CareerRecommendation schema with 3 to 5 careers.`;

  return { systemInstruction, userPrompt };
}
