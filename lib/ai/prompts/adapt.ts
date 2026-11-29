import type { ComputedGapItem } from "@/lib/core/gaps";
import type { CuratedResource } from "@/lib/resources";
import { delimitStudentInput, type StudentContext } from "@/lib/ai/sanitize";

export function buildAdaptRoadmapPrompt(params: {
  student: StudentContext;
  roleName: string;
  hoursPerWeek: number;
  timelineWeeks: number;
  paceNote: string;
  completedTasks: { weekNumber: number; title: string; skill: string }[];
  remainingTasks: { weekNumber: number; title: string; skill: string; estimatedHours: number }[];
  orderedGaps: ComputedGapItem[];
  curatedResourcesBySkill: Record<string, CuratedResource[]>;
}) {
  const systemInstruction = `You are PathFinder AI, adapting an active learning roadmap based on the student's real progress.
Rules:
- Keep completed weeks/tasks grounded in reality and adjust remaining weeks cleanly so total weeks = ${params.timelineWeeks} and each week <= ${params.hoursPerWeek} hours.
- Provide a crisp, encouraging changesExplanation citing what the student finished or struggled with (e.g. "You finished Python early, so I pulled Pandas forward and expanded your mini-project").
- Never invent URLs; use curatedResourcesBySkill or type="search" queries only.`;

  const userPrompt = `Target Role: ${params.roleName}
Pace Signal: ${delimitStudentInput("pace_note", params.paceNote, 200)}
Hours/week: ${params.hoursPerWeek} | Timeline Weeks: ${params.timelineWeeks}

Completed Tasks:
${JSON.stringify(params.completedTasks)}

Remaining Pending Tasks:
${JSON.stringify(params.remainingTasks)}

Current Skill Gaps:
${JSON.stringify(params.orderedGaps)}

Curated Resources:
${JSON.stringify(params.curatedResourcesBySkill)}

Student Context:
${delimitStudentInput("student_context", JSON.stringify(params.student), 1500)}

Return JSON matching RoadmapAdaptationSchema.`;

  return { systemInstruction, userPrompt };
}
