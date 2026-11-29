import { delimitStudentInput, type StudentContext } from "@/lib/ai/sanitize";

export function buildWeeklyInsightPrompt(params: {
  student: StudentContext;
  tasksDoneThisWeek: number;
  tasksPlannedThisWeek: number;
  hoursLogged: number;
  strongestSkill: string;
  topGap: string;
  streakDays: number;
}) {
  const systemInstruction = `You are PathFinder AI generating a crisp weekly progress insight card for a student's dashboard.
Keep headline <= 8 words, summary <= 2 sentences citing real counts/skills, and focusNext <= 15 words.`;

  const userPrompt = `Weekly Metrics:
- Tasks completed this week: ${params.tasksDoneThisWeek}/${params.tasksPlannedThisWeek}
- Hours logged: ${params.hoursLogged}h
- Streak: ${params.streakDays} days
- Strongest recent skill: ${params.strongestSkill}
- Biggest remaining gap: ${params.topGap}
- Student: ${delimitStudentInput("student_context", JSON.stringify(params.student), 1000)}

Return JSON matching WeeklyInsightSchema.`;

  return { systemInstruction, userPrompt };
}
