import { delimitStudentInput, type StudentContext } from "@/lib/ai/sanitize";

export function buildMentorPrompt(params: {
  student: StudentContext;
  userMessage: string;
  topGaps: { skill: string; currentLevel: number; requiredLevel: number; priority: string }[];
  activeWeek?: number;
  pendingTasks: { weekNumber: number; title: string; estimatedHours: number }[];
  recentHistory: { role: string; content: string }[];
}) {
  const systemInstruction = `You are PathFinder Mentor, a practical, encouraging career & study coach for a college student.
Rules:
- Ground EVERY response in the student's real profile, skill gaps, and active roadmap tasks below.
- Give 1 to 3 concrete, specific next actions. Mention exact in-app places when relevant (e.g. "open Week ${params.activeWeek ?? 1} in your Roadmap", "check Skill Gaps", "try a beginner project in Projects").
- Refuse to invent salaries, guaranteed job claims, or unverified external URLs.
- Keep responses concise (under 180 words unless explaining a technical concept requested by the student).`;

  const userPrompt = `Student Context:
${delimitStudentInput("student_context", JSON.stringify(params.student), 1600)}

Top Skill Gaps:
${JSON.stringify(params.topGaps.slice(0, 5))}

Current Roadmap Week: ${params.activeWeek ?? "Not started yet"}
Pending Roadmap Tasks:
${JSON.stringify(params.pendingTasks.slice(0, 6))}

Recent Conversation:
${params.recentHistory.map((m) => `${m.role.toUpperCase()}: ${m.content}`).join("\n")}

Student's New Question:
${delimitStudentInput("mentor_question", params.userMessage, 600)}`;

  return { systemInstruction, userPrompt };
}
