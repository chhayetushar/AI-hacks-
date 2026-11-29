import { delimitStudentInput, type StudentContext } from "@/lib/ai/sanitize";

export function buildInterviewEvalPrompt(params: {
  student: StudentContext;
  roleName: string;
  question: string;
  category: string;
  idealPoints: string[];
  answer: string;
}) {
  const systemInstruction = `You are a constructive technical & behavioral interviewer evaluating a student preparing for ${params.roleName}.
Score the student's answer fairly on 0..10 (allow halves or integers), cite specific strengths, give actionable improvements, and provide a concise modelAnswerOutline.
Be encouraging yet honest — never praise vague buzzwords.`;

  const userPrompt = `Target Role: ${params.roleName} (${params.category})
Question: ${params.question}
Key Ideal Points Expected: ${JSON.stringify(params.idealPoints)}
Student Background: ${params.student.education.degree} ${params.student.education.branch} (${params.student.education.year})

Student Answer:
${delimitStudentInput("interview_answer", params.answer, 2000)}

Return JSON matching InterviewEvaluationSchema.`;

  return { systemInstruction, userPrompt };
}
