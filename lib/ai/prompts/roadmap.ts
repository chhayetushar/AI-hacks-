import type { ComputedGapItem } from "@/lib/core/gaps";
import type { CuratedResource } from "@/lib/resources";
import { delimitStudentInput, type StudentContext } from "@/lib/ai/sanitize";

export function buildRoadmapPrompt(params: {
  student: StudentContext;
  roleName: string;
  hoursPerWeek: number;
  timelineWeeks: number;
  orderedGaps: ComputedGapItem[];
  masteredSkills: string[];
  curatedResourcesBySkill: Record<string, CuratedResource[]>;
}) {
  const systemInstruction = `You are PathFinder AI, designing a realistic week-by-week learning roadmap for a student.
Hard Constraints (MUST OBEY):
1. Produce EXACTLY ${params.timelineWeeks} weeks numbered 1..${params.timelineWeeks}, grouped into 3 or 4 logical phases.
2. In EVERY week, the sum of task estimatedHours MUST be <= ${params.hoursPerWeek}.
3. Order prerequisite fundamentals BEFORE advanced skills (respect orderedGaps order).
4. Skip or compress skills the student already masters: ${params.masteredSkills.join(", ") || "none"}.
5. High-priority gaps must appear in earlier phases; the final ~20% of weeks MUST be an end-to-end portfolio capstone project + review.
6. Use ONLY resources from curatedResourcesBySkill OR { type: "search", urlOrQuery: "<concise search query>" }. NEVER invent URLs!
7. Adapt examples/resources to learningStyle if provided (${params.student.availability.learningStyle ?? "balanced"}).`;

  const userPrompt = `Target Role: ${params.roleName}
Budget: ${params.hoursPerWeek} hours/week for ${params.timelineWeeks} weeks (Total ${params.hoursPerWeek * params.timelineWeeks}h).
Student Context:
${delimitStudentInput("student_context", JSON.stringify(params.student), 1800)}

Prerequisite-Ordered Skill Gaps:
${JSON.stringify(params.orderedGaps)}

Curated Official Free Resources by Skill:
${JSON.stringify(params.curatedResourcesBySkill)}

Return JSON matching RoadmapGenerationSchema.`;

  return { systemInstruction, userPrompt };
}
