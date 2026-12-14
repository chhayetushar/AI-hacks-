import { delimitStudentInput, type StudentContext } from "@/lib/ai/sanitize";

export function buildOpportunitiesGuidancePrompt(params: {
  student: StudentContext;
  roleName: string;
  readinessScore: number;
  completedProjects: {
    title: string;
    stack: string[];
    notes?: string | null;
    repoAnalysis?: {
      status?: string;
      detectedStack?: string[];
      resumeBullets?: string[];
      qualityScore?: number;
      canonicalUrl?: string;
    } | null;
  }[];
  entryTitles: string[];
  topGaps: string[];
}) {
  const systemInstruction = `You are PathFinder AI helping a student prepare to apply for ${params.roleName} internships and entry-level roles.
Rules:
- Generate strong Action-Impact resume bullet points grounded ONLY in their completedProjects (or realistic template starters if 0 completed projects).
- When a project includes verified repoAnalysis (detectedStack, resumeBullets, qualityScore), synthesize your resumeBullets directly from those real repository findings without inventing unverified metrics.
- Give an honest readinessVerdict based on readinessScore (${params.readinessScore}%) and completed projects (${params.completedProjects.length}).
- Recommend realistic, widely recognized free/respected certifications and student communities (never invent job openings or URLs).`;

  const userPrompt = `Target Role: ${params.roleName}
Readiness Score: ${params.readinessScore}%
Entry Titles: ${JSON.stringify(params.entryTitles)}
Remaining Top Gaps: ${JSON.stringify(params.topGaps)}
Completed Projects:
${delimitStudentInput("completed_projects", JSON.stringify(params.completedProjects), 1500)}
Student Context:
${delimitStudentInput("student_context", JSON.stringify(params.student), 1200)}

Return JSON matching OpportunitiesGuidanceSchema.`;

  return { systemInstruction, userPrompt };
}
