import { prisma } from "@/lib/db";

export type StudentContext = {
  education: { degree: string; branch: string; year: string; college?: string };
  interests: string[];
  skills: { name: string; slug: string; selfLevel: 0 | 1 | 2 | 3; assessedScore?: number; finalScore?: number }[];
  goal: { type: "known" | "unsure"; targetRole?: string; targetRoleId?: string };
  availability: { hoursPerWeek: number; timelineWeeks: number; learningStyle?: string };
  progress?: {
    tasksDone: number;
    tasksTotal: number;
    weeksElapsed: number;
    recentCompletions: string[];
    overdueTasks: string[];
  };
};

/**
 * Strip potential prompt-injection control markers and truncate long user text.
 */
export function sanitizeUserText(raw: string, maxLen = 600): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/<\/?student_input>/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

/**
 * Delimit untrusted user text so the model treats it strictly as data.
 */
export function delimitStudentInput(label: string, text: string, maxLen = 600): string {
  const safe = sanitizeUserText(text, maxLen);
  return `<student_input label="${label}">${safe}</student_input>`;
}

export async function buildStudentContext(userId: string): Promise<{
  context: StudentContext;
  contextVersion: string;
}> {
  const [user, userSkills, activeRoadmap, latestAssessment] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      include: {
        profile: {
          include: { targetRole: true },
        },
      },
    }),
    prisma.userSkill.findMany({
      where: { userId },
      include: { skill: true },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.roadmap.findFirst({
      where: { userId, active: true },
      include: {
        tasks: {
          orderBy: [{ weekNumber: "asc" }, { orderIndex: "asc" }],
        },
      },
    }),
    prisma.assessmentAttempt.findFirst({
      where: { userId },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
  ]);

  const profile = user?.profile;
  const interests = Array.isArray(profile?.interests)
    ? (profile.interests as unknown[]).map((x) => sanitizeUserText(String(x), 80))
    : [];

  let progress: StudentContext["progress"] | undefined;
  if (activeRoadmap && activeRoadmap.tasks.length > 0) {
    const tasks = activeRoadmap.tasks;
    const tasksDone = tasks.filter((t) => t.done).length;
    const tasksTotal = tasks.length;
    const msSinceStart = Date.now() - activeRoadmap.createdAt.getTime();
    const weeksElapsed = Math.max(
      1,
      Math.min(activeRoadmap.weeks, Math.ceil(msSinceStart / (7 * 24 * 60 * 60 * 1000)))
    );
    const recentCompletions = tasks
      .filter((t) => t.done)
      .slice(-5)
      .map((t) => t.title);
    const overdueTasks = tasks
      .filter((t) => !t.done && !t.skipped && t.weekNumber < weeksElapsed)
      .slice(0, 5)
      .map((t) => `Week ${t.weekNumber}: ${t.title}`);

    progress = {
      tasksDone,
      tasksTotal,
      weeksElapsed,
      recentCompletions,
      overdueTasks,
    };
  }

  const context: StudentContext = {
    education: {
      degree: sanitizeUserText(profile?.degree || "Undergraduate", 60),
      branch: sanitizeUserText(profile?.branch || "Computer Science", 80),
      year: sanitizeUserText(profile?.year || "Student", 40),
      ...(profile?.college ? { college: sanitizeUserText(profile.college, 100) } : {}),
    },
    interests,
    skills: userSkills.map((us) => ({
      name: us.skill.name,
      slug: us.skill.slug,
      selfLevel: Math.max(0, Math.min(3, us.selfLevel)) as 0 | 1 | 2 | 3,
      ...(typeof us.assessedScore === "number" ? { assessedScore: us.assessedScore } : {}),
      finalScore: us.finalScore,
    })),
    goal: {
      type: profile?.goalType === "known" ? "known" : "unsure",
      ...(profile?.targetRole ? { targetRole: profile.targetRole.name } : {}),
      ...(profile?.targetRoleId ? { targetRoleId: profile.targetRoleId } : {}),
    },
    availability: {
      hoursPerWeek: profile?.hoursPerWeek ?? 10,
      timelineWeeks: profile?.timelineWeeks ?? 12,
      ...(profile?.learningStyle ? { learningStyle: profile.learningStyle } : {}),
    },
    ...(progress ? { progress } : {}),
  };

  const maxSkillUpdate = userSkills[0]?.updatedAt.getTime() ?? 0;
  const contextVersion = [
    profile?.updatedAt.getTime() ?? 0,
    maxSkillUpdate,
    latestAssessment?.createdAt.getTime() ?? 0,
    progress?.tasksDone ?? 0,
  ].join(":");

  return { context, contextVersion };
}
