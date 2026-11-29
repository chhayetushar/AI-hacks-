import { delimitStudentInput, type StudentContext } from "@/lib/ai/sanitize";

export function buildAssessmentPrompt(params: {
  student: StudentContext;
  roleName: string;
  targetSkills: { name: string; slug: string; selfLevel: number; requiredLevel: number }[];
}) {
  const systemInstruction = `You are PathFinder AI, creating an adaptive technical skill assessment for a student.
Generate 12 to 15 multiple-choice questions covering the target role's top skills (around 2 questions per skill).
Rules:
- Use exact canonical skill names from targetSkills.
- Adapt starting difficulty to the student's selfLevel (0 -> mostly easy/medium, 1-2 -> medium/hard, 3 -> medium/hard).
- Each question must have 4 plausible options, a valid 0..3 correctIndex, and a concise 1-2 sentence explanation.
- Test practical understanding and common edge cases rather than trivia.`;

  const userPrompt = `Target Role: ${params.roleName}
Target Skills & Student Self Levels (0=None, 1=Beginner, 2=Intermediate, 3=Advanced):
${JSON.stringify(params.targetSkills)}

Student Context:
${delimitStudentInput("student_context", JSON.stringify(params.student), 1800)}

Return JSON matching AssessmentQuestionsSchema.`;

  return { systemInstruction, userPrompt };
}
