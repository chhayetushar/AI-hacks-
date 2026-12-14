import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import { computeSkillGaps } from "@/lib/core/gaps";
import { streamGeminiMentor } from "@/lib/ai/client";
import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { buildStudentContext, sanitizeUserText } from "@/lib/ai/sanitize";
import { buildMentorPrompt } from "@/lib/ai/prompts/mentor";
import { fallbackMentorResponse } from "@/lib/ai/fallback";
import { loadUserRoleGapInputs } from "@/lib/gap-service";

const chatSchema = z.object({
  message: z.string().trim().min(1, "Enter a message").max(800),
});

function extractMetaLinks(text: string): { label: string; href: string }[] {
  const lower = text.toLowerCase();
  const links: { label: string; href: string }[] = [];
  if (/week\s+\d+|roadmap/.test(lower)) links.push({ label: "Open Roadmap", href: "/roadmap" });
  if (/gap|readiness/.test(lower)) links.push({ label: "View Skill Gaps", href: "/gaps" });
  if (/project|portfolio/.test(lower)) links.push({ label: "Explore Projects", href: "/projects" });
  if (/assess|quiz/.test(lower)) links.push({ label: "Take Assessment", href: "/assessment" });
  if (/interview|resume/.test(lower)) links.push({ label: "Interview Prep", href: "/opportunities" });
  return links.slice(0, 3);
}

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const body = await request.json();
    const { message } = chatSchema.parse(body);

    const rate = await checkAiRateLimit(session.userId);
    if (!rate.allowed) {
      return apiError("RATE_LIMITED", `Rate limit reached. Retry in ${rate.retryAfterSeconds}s.`, 429);
    }

    const cleanMessage = sanitizeUserText(message, 800);

    await prisma.chatMessage.create({
      data: {
        userId: session.userId,
        role: "user",
        content: cleanMessage,
      },
    });

    const [{ context }, activeRoadmap, recentHistory, inputs] = await Promise.all([
      buildStudentContext(session.userId),
      prisma.roadmap.findFirst({
        where: { userId: session.userId, active: true },
        include: {
          tasks: {
            orderBy: [{ weekNumber: "asc" }, { orderIndex: "asc" }],
          },
        },
      }),
      prisma.chatMessage.findMany({
        where: { userId: session.userId },
        orderBy: { createdAt: "desc" },
        take: 8,
      }),
      loadUserRoleGapInputs(session.userId),
    ]);

    const computedGaps = inputs.targetRole
      ? computeSkillGaps(inputs.toRequirements(inputs.targetRole), inputs.skillCoverage)
      : { gaps: [] };

    const pendingTasks = (activeRoadmap?.tasks ?? [])
      .filter((t) => !t.done && !t.skipped)
      .map((t) => ({
        weekNumber: t.weekNumber,
        title: t.title,
        estimatedHours: t.estimatedHours,
      }));

    const activeWeek = pendingTasks[0]?.weekNumber ?? 1;
    const topGaps = computedGaps.gaps.slice(0, 5).map((g) => ({
      skill: g.skillName,
      currentLevel: g.currentLevel,
      requiredLevel: g.requiredLevel,
      priority: g.priority,
    }));

    const prompt = buildMentorPrompt({
      student: context,
      userMessage: cleanMessage,
      topGaps,
      activeWeek,
      pendingTasks,
      recentHistory: recentHistory.reverse().slice(0, -1),
    });

    const stream = await streamGeminiMentor({
      systemInstruction: prompt.systemInstruction,
      userPrompt: prompt.userPrompt,
      fallbackText: () =>
        fallbackMentorResponse({
          student: context,
          userMessage: cleanMessage,
          topGaps,
          activeWeek,
          pendingTasks,
        }),
      onComplete: async (fullText, source) => {
        const links = extractMetaLinks(fullText);
        await prisma.chatMessage.create({
          data: {
            userId: session.userId,
            role: "assistant",
            content: fullText,
            meta: { links, source } as Prisma.InputJsonValue,
          },
        });
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
});
