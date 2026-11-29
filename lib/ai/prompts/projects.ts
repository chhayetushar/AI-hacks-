import { delimitStudentInput, type StudentContext } from "@/lib/ai/sanitize";

export function buildProjectsPrompt(params: {
  student: StudentContext;
  roleName: string;
  topGaps: string[];
  seedCatalogTitles: string[];
}) {
  const systemInstruction = `You are PathFinder AI, recommending 4 to 6 portfolio projects ordered from easiest to hardest.
Rules:
- Match the student's current skill level and target role (${params.roleName}).
- At least one project MUST directly close the top skill gap (${params.topGaps[0] ?? "core role skill"}).
- Include specific "whyForYou" citing the student's existing skills and gaps.
- Keep estimatedHours realistic for a student (6–24 hours).`;

  const userPrompt = `Target Role: ${params.roleName}
Top Skill Gaps: ${params.topGaps.join(", ")}
Reference Project Ideas in Seed Catalog: ${params.seedCatalogTitles.join(" | ")}
Student Context:
${delimitStudentInput("student_context", JSON.stringify(params.student), 1800)}

Return JSON matching ProjectRecommendationsSchema (4 to 6 projects ordered beginner -> intermediate -> advanced).`;

  return { systemInstruction, userPrompt };
}
