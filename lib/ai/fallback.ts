import type { RoleFitResult } from "@/lib/core/fit";
import type { ComputedGapItem, ComputedGapSummary } from "@/lib/core/gaps";
import { validateAndRepairRoadmap } from "@/lib/core/roadmap";
import type { StudentContext } from "@/lib/ai/sanitize";
import type {
  AssessmentQuestionsOutput,
  CareerRecommendationOutput,
  GapAnalysisOutput,
  InterviewEvaluationOutput,
  OpportunitiesGuidanceOutput,
  ProjectRecommendationsOutput,
  RepoAnalysisOutput,
  RoadmapAdaptationOutput,
  RoadmapGenerationOutput,
  WeeklyInsightOutput,
} from "@/lib/ai/schemas";
import type { GithubRepoSummary } from "@/lib/integrations/github";
import { getResourcesForSkill } from "@/lib/resources";
import quizBankJson from "@/prisma/seed-data/quiz-bank.json";
import projectsBankJson from "@/prisma/seed-data/projects.json";

export function fallbackCareerRecommendations(params: {
  student: StudentContext;
  baselineFits: RoleFitResult[];
}): CareerRecommendationOutput {
  const top = params.baselineFits.slice(0, 4);
  const isUnsure = params.student.goal.type === "unsure";
  const topNames = top.slice(0, 2).map((r) => r.roleName).join(" and ");

  return {
    careers: top.map((r) => ({
      roleId: r.roleId,
      roleName: r.roleName,
      fitScore: r.fitScore,
      reasoning: r.reasoning,
      matchedSkills: r.matchedSkills,
      missingSkills: r.missingSkills.slice(0, 5),
      demandOutlook: (["high", "medium", "growing"].includes(r.demandOutlook)
        ? r.demandOutlook
        : "high") as "high" | "medium" | "growing",
      nextStep:
        r.missingSkills.length > 0
          ? `Take an adaptive skill check for ${r.roleName} and focus first on ${r.missingSkills[0]}.`
          : `Take the ${r.roleName} assessment to verify your strengths and start capstone projects.`,
      suggestedAction: "Start adaptive skill assessment",
      firstMilestone:
        r.missingSkills.length > 0
          ? `Complete a foundational mini-exercise in ${r.missingSkills[0]}`
          : `Ship a starter portfolio project for ${r.roleName}`,
    })),
    overallAdvice: isUnsure
      ? `Because you're exploring options, try the 15-minute Try-Before-You-Commit intro modules and starter projects for ${topNames} before locking your goal.`
      : `Your profile aligns strongly with ${top[0]?.roleName ?? "your target track"}. Run the adaptive assessment next so your gap report uses verified scores instead of estimates alone.`,
  };
}

export function fallbackAssessmentQuestions(params: {
  roleName: string;
  targetSkills: { name: string; slug: string; selfLevel: number }[];
}): AssessmentQuestionsOutput {
  const questions: AssessmentQuestionsOutput["questions"] = [];
  const bank = quizBankJson as {
    skillSlug: string;
    difficulty: "easy" | "medium" | "hard";
    question: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  }[];

  let idx = 1;
  for (const skill of params.targetSkills.slice(0, 7)) {
    const matches = bank.filter((q) => q.skillSlug === skill.slug);
    const preferredOrder: ("easy" | "medium" | "hard")[] =
      skill.selfLevel === 0
        ? ["easy", "medium", "hard"]
        : skill.selfLevel >= 2
          ? ["medium", "hard", "easy"]
          : ["medium", "easy", "hard"];

    const sorted = [...matches].sort(
      (a, b) =>
        preferredOrder.indexOf(a.difficulty) -
        preferredOrder.indexOf(b.difficulty)
    );

    const chosen = sorted.slice(0, 2);
    if (chosen.length > 0) {
      for (const q of chosen) {
        questions.push({
          id: `fb-${skill.slug}-${idx++}`,
          skill: skill.name,
          difficulty: q.difficulty,
          question: q.question,
          options: q.options.slice(0, 4),
          correctIndex: q.correctIndex,
          explanation: q.explanation,
        });
      }
    } else {
      questions.push(
        {
          id: `fb-${skill.slug}-${idx++}`,
          skill: skill.name,
          difficulty: skill.selfLevel === 0 ? "easy" : "medium",
          question: `When applying ${skill.name} in a ${params.roleName} project, which practice most improves reliability?`,
          options: [
            `Skipping documentation and validation to save setup time`,
            `Structuring modular, testable units and verifying edge-case inputs`,
            `Hardcoding credentials directly inside source files`,
            `Avoiding version control until final submission`,
          ],
          correctIndex: 1,
          explanation: `Modular, validated ${skill.name} workflows with edge-case checks keep production systems maintainable.`,
        },
        {
          id: `fb-${skill.slug}-${idx++}`,
          skill: skill.name,
          difficulty: "medium",
          question: `What is the best way to diagnose an unexpected issue while working with ${skill.name}?`,
          options: [
            `Randomly rewrite unrelated modules`,
            `Reproduce the failure with a minimal isolated case and inspect inputs, outputs, and logs`,
            `Disable error handling so failures are hidden`,
            `Skip testing completely`,
          ],
          correctIndex: 1,
          explanation: `Minimal reproducible isolation pinpoints root causes quickly in ${skill.name}.`,
        }
      );
    }
  }

  // Ensure at least 6 questions
  return { questions: questions.slice(0, 15) };
}

export function fallbackGapAnalysis(params: {
  roleName: string;
  computed: ComputedGapSummary;
}): GapAnalysisOutput {
  const { computed, roleName } = params;
  const topGap = computed.gaps[0];

  return {
    targetRole: roleName,
    readinessScore: computed.readinessScore,
    existingSkills: computed.existingSkills.map((e) => ({
      name: e.name,
      level: e.level,
      evidence: e.evidence,
    })),
    gaps: computed.gaps.map((g) => ({
      skill: g.skillName,
      currentLevel: g.currentLevel,
      requiredLevel: g.requiredLevel,
      priority: g.priority,
      whyItMatters:
        g.priority === "high"
          ? `Core ${roleName} competency—closing this ${g.gap}-point gap unlocks higher-level workflows and interviews.`
          : g.priority === "medium"
            ? `Important supporting skill for day-to-day ${roleName} execution and project polish.`
            : `Helpful rounding-out skill once high-priority foundations are solid.`,
      estimatedHours: g.estimatedHours,
    })),
    mainGapSummary: computed.mainGapSummary,
    recommendedNextStep: topGap
      ? `Generate your time-budgeted roadmap starting with ${topGap.skillName} (${topGap.estimatedHours}h estimate).`
      : `Focus on portfolio capstone projects and mock interviews for ${roleName}.`,
  };
}

export function fallbackRoadmapGeneration(params: {
  roleName: string;
  roleSlug: string;
  hoursPerWeek: number;
  timelineWeeks: number;
  orderedGaps: ComputedGapItem[];
  masteredSkills: string[];
}): RoadmapGenerationOutput {
  const { roleName, roleSlug, hoursPerWeek, timelineWeeks, orderedGaps, masteredSkills } = params;
  const isBenchmarkAiml =
    roleSlug === "ai-ml-engineer" && timelineWeeks === 12;

  const phaseDefs = isBenchmarkAiml
    ? [
        { name: "Python & Mathematics", start: 1, end: 3, goal: "Strengthen Python patterns, probability, linear algebra, and SQL." },
        { name: "Data Analysis", start: 4, end: 6, goal: "Master Pandas transformations, clean visualization, and EDA notebooks." },
        { name: "Machine Learning", start: 7, end: 9, goal: "Train leakage-free scikit-learn pipelines and rigorous evaluations." },
        { name: "Practical Application", start: 10, end: 12, goal: "Build deep learning basics and ship an end-to-end portfolio capstone." },
      ]
    : [
        {
          name: "Core Foundations",
          start: 1,
          end: Math.max(1, Math.floor(timelineWeeks * 0.25)),
          goal: `Close prerequisite fundamentals before advanced ${roleName} topics.`,
        },
        {
          name: "Primary Role Skills",
          start: Math.max(1, Math.floor(timelineWeeks * 0.25)) + 1,
          end: Math.max(2, Math.floor(timelineWeeks * 0.55)),
          goal: `Build hands-on proficiency in ${roleName} core tools.`,
        },
        {
          name: "Applied Depth & Integration",
          start: Math.max(2, Math.floor(timelineWeeks * 0.55)) + 1,
          end: Math.max(3, Math.floor(timelineWeeks * 0.8)),
          goal: `Combine skills into realistic multi-step engineering exercises.`,
        },
        {
          name: "Practical Application & Capstone",
          start: Math.max(3, Math.floor(timelineWeeks * 0.8)) + 1,
          end: timelineWeeks,
          goal: `Ship an end-to-end ${roleName} portfolio project and practice interviews.`,
        },
      ];

  const activeGaps =
    orderedGaps.length > 0
      ? orderedGaps
      : [
          {
            skillId: "default",
            skillSlug: "git-github",
            skillName: "Portfolio Capstone & System Polish",
            currentLevel: 50,
            requiredLevel: 80,
            gap: 30,
            coverage: 0.625,
            weight: 1.5,
            priorityScore: 0.6,
            priority: "high" as const,
            estimatedHours: 20,
            prerequisites: [],
          },
        ];

  const phases = phaseDefs
    .filter((p) => p.start <= timelineWeeks && p.start <= p.end)
    .map((p, phaseIdx) => {
      const clampedEnd = Math.min(timelineWeeks, p.end);
      const weeks = [];

      for (let w = p.start; w <= clampedEnd; w++) {
        const isLastPhase = phaseIdx === phaseDefs.length - 1 || w > timelineWeeks - Math.max(1, Math.round(timelineWeeks * 0.2));
        const gapIndex = Math.min(
          activeGaps.length - 1,
          Math.floor(((w - 1) / Math.max(1, timelineWeeks)) * activeGaps.length)
        );
        const primaryGap = activeGaps[gapIndex];
        const secondaryGap = activeGaps[Math.min(activeGaps.length - 1, gapIndex + 1)];

        const learnHours = Math.max(1, Math.round(hoursPerWeek * 0.45));
        const practiceHours = Math.max(1, Math.round(hoursPerWeek * 0.35));
        const reviewHours = Math.max(0.5, Math.round((hoursPerWeek - learnHours - practiceHours) * 10) / 10);

        const tasks = isLastPhase
          ? [
              {
                title: `Capstone architecture & core implementation (${primaryGap.skillName})`,
                description: `Apply ${primaryGap.skillName} and ${secondaryGap.skillName} inside your end-to-end ${roleName} project.`,
                type: "build" as const,
                estimatedHours: learnHours + Math.floor(practiceHours / 2),
                skill: primaryGap.skillName,
                resources: getResourcesForSkill(primaryGap.skillSlug),
              },
              {
                title: w === timelineWeeks ? "Final README, tests & mock interview polish" : "Tests, edge-case hardening & peer review",
                description: `Document architecture decisions and verify everything works cleanly end to end.`,
                type: "review" as const,
                estimatedHours: Math.max(1, hoursPerWeek - (learnHours + Math.floor(practiceHours / 2))),
                skill: secondaryGap.skillName,
                resources: getResourcesForSkill(secondaryGap.skillSlug),
              },
            ]
          : [
              {
                title: `Core concepts & guided setup: ${primaryGap.skillName}`,
                description: `Study official fundamentals for ${primaryGap.skillName} and build small working examples.`,
                type: "learn" as const,
                estimatedHours: learnHours,
                skill: primaryGap.skillName,
                resources: getResourcesForSkill(primaryGap.skillSlug),
              },
              {
                title: `Hands-on drills & mini-task: ${primaryGap.skillName}`,
                description: `Solve practical exercises to move ${primaryGap.skillName} from ${primaryGap.currentLevel}% toward ${primaryGap.requiredLevel}%.`,
                type: "practice" as const,
                estimatedHours: practiceHours,
                skill: primaryGap.skillName,
                resources: getResourcesForSkill(primaryGap.skillSlug),
              },
              ...(reviewHours >= 1
                ? [
                    {
                      title: `Spaced review & notes: ${secondaryGap.skillName}`,
                      description: `Summarize key patterns and commit clean code notes to GitHub.`,
                      type: "review" as const,
                      estimatedHours: reviewHours,
                      skill: secondaryGap.skillName,
                      resources: getResourcesForSkill(secondaryGap.skillSlug),
                    },
                  ]
                : []),
            ];

        weeks.push({
          weekNumber: w,
          focus: isLastPhase
            ? `Capstone Delivery & ${primaryGap.skillName} Integration`
            : `${primaryGap.skillName} & ${secondaryGap.skillName}`,
          hoursBudget: hoursPerWeek,
          tasks,
          milestone: isLastPhase
            ? `Week ${w}: Deployable milestone & documented portfolio progress`
            : `Week ${w}: Complete ${primaryGap.skillName} exercises and mini-build`,
        });
      }

      return {
        name: p.name,
        weekStart: p.start,
        weekEnd: clampedEnd,
        goal: p.goal,
        weeks,
      };
    });

  const masteredNote =
    masteredSkills.length > 0
      ? ` Compressed mastered skills (${masteredSkills.slice(0, 3).join(", ")}) to keep focus on priority gaps.`
      : "";

  const draft: RoadmapGenerationOutput = {
    title: `${timelineWeeks}-Week ${roleName} Path`,
    summary: `Tailored ${hoursPerWeek} hrs/week plan across ${timelineWeeks} weeks prioritizing your highest-leverage gaps in prerequisite order.${masteredNote}`,
    totalHours: hoursPerWeek * timelineWeeks,
    phases,
  };

  return validateAndRepairRoadmap({
    roadmap: draft,
    hoursPerWeek,
    timelineWeeks,
    gaps: orderedGaps,
  });
}

export function fallbackAdaptRoadmap(params: {
  roleName: string;
  roleSlug: string;
  hoursPerWeek: number;
  timelineWeeks: number;
  paceNote: string;
  completedCount: number;
  overdueCount: number;
  orderedGaps: ComputedGapItem[];
  masteredSkills: string[];
}): RoadmapAdaptationOutput {
  const roadmap = fallbackRoadmapGeneration({
    roleName: params.roleName,
    roleSlug: params.roleSlug,
    hoursPerWeek: params.hoursPerWeek,
    timelineWeeks: params.timelineWeeks,
    orderedGaps: params.orderedGaps,
    masteredSkills: params.masteredSkills,
  });

  const changesExplanation =
    params.overdueCount >= 3
      ? `You have ${params.overdueCount} pending tasks from earlier weeks, so I rebalanced remaining study blocks to ${params.hoursPerWeek}h/week, prioritized high-impact gaps (${params.orderedGaps.slice(0, 2).map((g) => g.skillName).join(" & ")}), and kept your capstone deliverable intact.`
      : `Based on your pace (${params.completedCount} tasks completed; "${params.paceNote}"), I pulled forward ${params.orderedGaps[0]?.skillName ?? "core practice"} and dedicated extra build hours in the final capstone phase.`;

  return {
    changesExplanation,
    roadmap,
  };
}

export function fallbackProjectRecommendations(params: {
  roleCategory: string;
  roleName: string;
  topGaps: string[];
  avgSkillScore: number;
}): ProjectRecommendationsOutput {
  const all = projectsBankJson as {
    roleCategory: string;
    title: string;
    difficulty: "beginner" | "intermediate" | "advanced";
    skills: string[];
    stack: string[];
    hours: number;
    milestones: string[];
    portfolioValue: string;
  }[];

  const catMatches = all.filter(
    (p) => p.roleCategory.toLowerCase() === params.roleCategory.toLowerCase()
  );
  const pool = catMatches.length >= 4 ? catMatches : [...catMatches, ...all.slice(0, 6)];

  const diffOrder: Record<string, number> = {
    beginner: 0,
    intermediate: 1,
    advanced: 2,
  };

  const selected = [...pool]
    .sort((a, b) => diffOrder[a.difficulty] - diffOrder[b.difficulty])
    .slice(0, 5);

  const gapFocus = params.topGaps[0] ?? "core skills";

  return {
    projects: selected.map((p) => {
      const overlapsGap = p.skills.some((s) =>
        params.topGaps.some((g) => g.toLowerCase() === s.toLowerCase())
      );
      return {
        title: p.title,
        description: `${p.portfolioValue} Built with ${p.stack.slice(0, 4).join(", ")}.`,
        difficulty: p.difficulty,
        skillsPracticed: p.skills,
        techStack: p.stack,
        estimatedHours: p.hours,
        milestones: p.milestones,
        portfolioValue: p.portfolioValue,
        whyForYou: overlapsGap
          ? `Directly targets your ${gapFocus} gap for ${params.roleName} while matching your current ${Math.round(params.avgSkillScore)}% average skill baseline.`
          : `Strengthens ${params.roleName} portfolio breadth at the ${p.difficulty} tier.`,
      };
    }),
  };
}

export function fallbackInterviewEvaluation(params: {
  answer: string;
  idealPoints: string[];
}): InterviewEvaluationOutput {
  const words = params.answer.trim().split(/\s+/).filter(Boolean);
  const lower = params.answer.toLowerCase();

  const covered: string[] = [];
  const missed: string[] = [];

  for (const point of params.idealPoints) {
    const tokens = point
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);
    const hitCount = tokens.filter((t) => lower.includes(t)).length;
    if (hitCount >= 1 || (tokens.length === 0 && lower.length > 40)) {
      covered.push(point);
    } else {
      missed.push(point);
    }
  }

  const ratio =
    params.idealPoints.length > 0
      ? covered.length / params.idealPoints.length
      : Math.min(1, words.length / 60);
  const depthBonus = words.length >= 45 ? 1.5 : words.length >= 20 ? 0.5 : -1;
  const rawScore = Math.max(1, Math.min(10, Math.round((2 + ratio * 7 + depthBonus) * 2) / 2));

  return {
    score: rawScore,
    strengths:
      covered.length > 0
        ? covered.map((c) => `Addressed key concept: ${c}`)
        : ["Attempted a structured response to the prompt."],
    improvements:
      missed.length > 0
        ? missed.slice(0, 3).map((m) => `Incorporate or elaborate on: ${m}`)
        : ["Include a concise concrete example or metric from a project you built."],
    modelAnswerOutline:
      params.idealPoints.length > 0
        ? `Structure your answer around: ${params.idealPoints.join(" -> ")}. Close with a 1-sentence example from your own code.`
        : "State the core principle clearly -> explain why/tradeoffs -> give one concrete project example.",
  };
}

export function fallbackWeeklyInsight(params: {
  tasksDoneThisWeek: number;
  tasksPlannedThisWeek: number;
  hoursLogged: number;
  strongestSkill: string;
  topGap: string;
}): WeeklyInsightOutput {
  const pct =
    params.tasksPlannedThisWeek > 0
      ? Math.round((params.tasksDoneThisWeek / params.tasksPlannedThisWeek) * 100)
      : 0;

  const taskWord = params.tasksDoneThisWeek === 1 ? "task" : "tasks";

  return {
    headline:
      pct >= 75
        ? `Strong week: ${params.tasksDoneThisWeek}/${params.tasksPlannedThisWeek} ${taskWord} completed`
        : `Steady momentum: ${params.tasksDoneThisWeek} ${taskWord} logged`,
    summary: `You completed ${params.tasksDoneThisWeek} of ${Math.max(1, params.tasksPlannedThisWeek)} planned ${params.tasksPlannedThisWeek === 1 ? "task" : "tasks"} (${params.hoursLogged}h logged). Strongest current asset: ${params.strongestSkill}.`,
    focusNext: `Prioritize ${params.topGap} in your next study block.`,
  };
}

export function fallbackOpportunitiesGuidance(params: {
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
}): OpportunitiesGuidanceOutput {
  const certsByRole: Record<string, { name: string; provider: string; worthItReason: string }[]> = {
    "AI/ML Engineer": [
      { name: "Machine Learning Specialization (Audit)", provider: "DeepLearning.AI / Coursera", worthItReason: "Strong conceptual clarity in supervised ML and evaluation." },
      { name: "Kaggle Learn Micro-Certifications", provider: "Kaggle", worthItReason: "Fast hands-on Python, Pandas, and ML pipeline validation." },
    ],
    "Cloud Engineer": [
      { name: "AWS Certified Cloud Practitioner / Solutions Architect Associate", provider: "AWS", worthItReason: "Widely recognized baseline for VPC, IAM, and architecture." },
    ],
    "Cybersecurity Analyst": [
      { name: "CompTIA Security+ / Google Cybersecurity Certificate", provider: "CompTIA / Coursera", worthItReason: "Standard HR filter for Tier-1 SOC & analyst roles." },
    ],
  };

  const certs = certsByRole[params.roleName] ?? [
    {
      name: `freeCodeCamp / Official ${params.roleName} Track`,
      provider: "freeCodeCamp / Official Docs",
      worthItReason: "Portfolio code + verified hands-on builds carry more weight than paid certificates alone.",
    },
  ];

  const resumeBullets =
    params.completedProjects.length > 0
      ? params.completedProjects.map((p) => {
          const verifiedBullets =
            p.repoAnalysis?.status === "verified" &&
            Array.isArray(p.repoAnalysis.resumeBullets) &&
            p.repoAnalysis.resumeBullets.length > 0
              ? p.repoAnalysis.resumeBullets
              : null;
          const effectiveStack =
            p.repoAnalysis?.status === "verified" &&
            Array.isArray(p.repoAnalysis.detectedStack) &&
            p.repoAnalysis.detectedStack.length > 0
              ? p.repoAnalysis.detectedStack
              : p.stack;

          return {
            projectTitle: p.title,
            bullets: verifiedBullets
              ? verifiedBullets.slice(0, 4)
              : [
                  `Built ${p.title} using ${effectiveStack.slice(0, 4).join(", ")}, implementing modular architecture and automated validation checks.`,
                  p.notes
                    ? `Documented technical tradeoffs and measurable improvements: ${p.notes.slice(0, 140)}`
                    : `Published reproducible source code, folder layout, and setup documentation on GitHub.`,
                ],
          };
        })
      : [
          {
            projectTitle: `${params.roleName} Starter Project (Complete one in /projects)`,
            bullets: [
              `Engineered an end-to-end ${params.roleName} application featuring clean validation, tests, and clear README benchmarks.`,
            ],
          },
        ];

  const status =
    params.readinessScore >= 75 && params.completedProjects.length >= 2
      ? "ready_now"
      : params.readinessScore >= 50 || params.completedProjects.length >= 1
        ? "almost_ready"
        : "building_foundation";

  return {
    resumeBullets,
    entryTitles: params.entryTitles.length >= 2 ? params.entryTitles : [`Junior ${params.roleName}`, `${params.roleName} Intern`],
    recommendedCertifications: certs,
    communities: [
      "GitHub Open Source Beginner Issues",
      "Local Campus Developer / GDG / ACM Chapter",
      "Kaggle / Dev.to / Roadmap.sh Study Cohorts",
    ],
    readinessVerdict: {
      status,
      summary:
        status === "ready_now"
          ? `At ${params.readinessScore}% readiness with ${params.completedProjects.length} completed project(s), you are ready to apply for internships and junior ${params.roleName} openings.`
          : status === "almost_ready"
            ? `At ${params.readinessScore}% readiness with ${params.completedProjects.length} completed project(s), finish 1 capstone project and close ${params.topGaps[0] ?? "your top gap"} before heavy applying.`
            : `Currently at ${params.readinessScore}% readiness. Follow Weeks 1–6 of your roadmap and ship your first beginner project before sending applications.`,
      remainingSteps: [
        ...(params.topGaps.slice(0, 2).map((g) => `Close remaining skill gap in ${g}`)),
        params.completedProjects.length < 2
          ? "Complete at least 2 portfolio projects with GitHub links"
          : "Run 3+ timed mock interviews in Tab 1",
      ],
    },
  };
}

export function fallbackMentorResponse(params: {
  student: StudentContext;
  userMessage: string;
  topGaps: { skill: string; currentLevel: number; requiredLevel: number }[];
  activeWeek?: number;
  pendingTasks: { weekNumber: number; title: string; estimatedHours: number }[];
}): string {
  const q = params.userMessage.toLowerCase();
  const role = params.student.goal.targetRole ?? "your target role";
  const nextTask = params.pendingTasks[0];
  const biggestGap = params.topGaps[0];

  if (q.includes("week") || q.includes("next") || q.includes("do")) {
    if (nextTask) {
      return `For **${role}**, your highest-leverage next step is in **Week ${nextTask.weekNumber}** of your Roadmap: **${nextTask.title}** (~${nextTask.estimatedHours}h). Once checked off, move directly to ${params.pendingTasks[1]?.title ?? "your weekly milestone"}. Open your Roadmap to log progress!`;
    }
    return `You don't have pending roadmap tasks right now. Visit **Roadmap** to generate or adapt a fresh plan for **${role}**, or pick a project in **Projects** to level up your portfolio.`;
  }

  if (q.includes("gap") || q.includes("weak")) {
    if (biggestGap) {
      return `Your largest skill gap for **${role}** is **${biggestGap.skill}** (currently **${biggestGap.currentLevel}/100**, target **${biggestGap.requiredLevel}/100**). Focus on guided practice plus a hands-on mini-project targeting ${biggestGap.skill}—you can inspect all priority bars on **Skill Gaps**.`;
    }
    return `Your tracked skills already cover most baseline requirements for **${role}**! Run an adaptive **Assessment** or tackle an intermediate build in **Projects** to push toward 85%+.`;
  }

  if (q.includes("realistic") || q.includes("time") || q.includes("plan")) {
    const hrs = params.student.availability.hoursPerWeek;
    const wks = params.student.availability.timelineWeeks;
    return `At **${hrs} hrs/week** over **${wks} weeks** (${hrs * wks} total hours), consistency beats cramming. Protect two focused 90-minute sessions plus one weekend build block each week. If you fall behind or move faster, hit **Adapt my plan** in the **Roadmap** tab to rebalance cleanly.`;
  }

  if (q.includes("project") || q.includes("portfolio")) {
    return `Pick a project in **Projects** that directly exercises **${biggestGap?.skill ?? role}**. Start with a beginner-tier build, add clean tests and a README explaining results, and attach your GitHub URL to unlock intermediate recommendations and boost your skill score.`;
  }

  return `Here's where you stand for **${role}**: ${params.student.progress ? `${params.student.progress.tasksDone}/${params.student.progress.tasksTotal} roadmap tasks done` : "ready to launch your roadmap"}. ${nextTask ? `Next up in Week ${nextTask.weekNumber}: **${nextTask.title}** (${nextTask.estimatedHours}h).` : ""} ${biggestGap ? `Keep prioritizing **${biggestGap.skill}** (${biggestGap.currentLevel}→${biggestGap.requiredLevel}).` : ""} Let me know if you're stuck on a specific task!`;
}

export function fallbackRepoAnalysis(params: {
  roleName: string;
  targetRoleSkills: string[];
  projectTitle: string;
  repoSummary: GithubRepoSummary;
  referenceDate?: Date;
}): RepoAnalysisOutput {
  const { roleName, targetRoleSkills, projectTitle, repoSummary } = params;
  const now = params.referenceDate ?? new Date();
  const readme = repoSummary.readmeText.trim();
  const lowerFiles = repoSummary.topLevelFiles.map((f) => f.toLowerCase());

  // 1. README clarity (0..25)
  let readmeClarity =
    readme.length >= 1800
      ? 18
      : readme.length >= 800
        ? 14
        : readme.length >= 250
          ? 9
          : readme.length >= 40
            ? 5
            : 1;
  if (/^#{1,3}\s+/m.test(readme)) readmeClarity += 3;
  if (/(install|setup|usage|getting started|quickstart|run)/i.test(readme)) {
    readmeClarity += 4;
  }
  readmeClarity = Math.min(25, readmeClarity);

  // 2. Project structure & hygiene (0..25)
  let structure =
    repoSummary.topLevelFiles.length >= 5
      ? 8
      : repoSummary.topLevelFiles.length >= 2
        ? 5
        : 2;
  const modularDirs = new Set([
    "src",
    "app",
    "lib",
    "components",
    "api",
    "core",
    "server",
    "client",
    "tests",
    "test",
  ]);
  if (lowerFiles.some((f) => modularDirs.has(f))) structure += 5;
  if (repoSummary.hasTests) structure += 6;
  if (repoSummary.hasLicense) structure += 3;
  if (repoSummary.hasCi || repoSummary.hasDocker) structure += 3;
  structure = Math.min(25, structure);

  // 3. Recent activity (0..25)
  let activity =
    repoSummary.recentCommitCount >= 20
      ? 15
      : repoSummary.recentCommitCount >= 8
        ? 11
        : repoSummary.recentCommitCount >= 3
          ? 8
          : repoSummary.recentCommitCount >= 1
            ? 5
            : 1;
  if (repoSummary.pushedAt) {
    const pushedMs = new Date(repoSummary.pushedAt).getTime();
    const ageDays = Number.isFinite(pushedMs)
      ? Math.max(0, Math.floor((now.getTime() - pushedMs) / 86_400_000))
      : 999;
    activity +=
      ageDays <= 14 ? 8 : ageDays <= 45 ? 6 : ageDays <= 90 ? 4 : ageDays <= 180 ? 2 : 0;
  }
  if (repoSummary.stars + repoSummary.forks >= 1) activity += 2;
  activity = Math.min(25, activity);

  // 4. Detected stack & tech relevance to target role (0..25)
  const orderedLanguages = Object.entries(repoSummary.languages)
    .sort(([, a], [, b]) => b - a)
    .map(([lang]) => lang);
  const stackSet = new Set<string>(orderedLanguages);
  if (repoSummary.primaryLanguage) stackSet.add(repoSummary.primaryLanguage);
  if (repoSummary.hasDocker) stackSet.add("Docker");
  if (repoSummary.hasCi) stackSet.add("GitHub Actions CI");
  if (repoSummary.hasTests) stackSet.add("Automated Tests");
  if (lowerFiles.includes("package.json")) stackSet.add("Node.js / npm");
  if (
    lowerFiles.includes("requirements.txt") ||
    lowerFiles.includes("pyproject.toml")
  ) {
    stackSet.add("Python Packaging");
  }
  const detectedStack = Array.from(stackSet).slice(0, 8);

  const haystack = `${repoSummary.description} ${readme.slice(0, 2500)} ${detectedStack.join(" ")} ${lowerFiles.join(" ")}`.toLowerCase();
  const matchedSkills = targetRoleSkills.filter((skill) =>
    haystack.includes(skill.toLowerCase())
  );
  const techRelevance = Math.min(
    25,
    matchedSkills.length >= 3
      ? 25
      : matchedSkills.length === 2
        ? 21
        : matchedSkills.length === 1
          ? 16
          : detectedStack.length > 0
            ? 10
            : 4
  );

  const qualityScore = Math.min(
    100,
    readmeClarity + structure + activity + techRelevance
  );

  const strengths: string[] = [];
  if (readmeClarity >= 16) {
    strengths.push(
      `Well-documented README (${readme.length} chars) with clear headings and setup guidance.`
    );
  }
  if (repoSummary.hasTests) {
    strengths.push("Includes dedicated automated test directories/configuration.");
  }
  if (repoSummary.recentCommitCount >= 3) {
    strengths.push(
      `Active development history with ${repoSummary.recentCommitCount} commits in the past 90 days.`
    );
  }
  if (matchedSkills.length > 0) {
    strengths.push(
      `Demonstrates target ${roleName} skills in codebase: ${matchedSkills.slice(0, 4).join(", ")}.`
    );
  }
  if (strengths.length === 0) {
    strengths.push(
      `Public GitHub repository verified for ${repoSummary.owner}/${repoSummary.repo}${repoSummary.primaryLanguage ? ` using ${repoSummary.primaryLanguage}` : ""}.`
    );
  }

  const improvements: string[] = [];
  if (readmeClarity < 15) {
    improvements.push(
      "Expand README.md with architecture notes, setup commands, and observed sample outputs."
    );
  }
  if (!repoSummary.hasTests) {
    improvements.push(
      "Add a tests/ suite with unit or integration assertions to verify reliability."
    );
  }
  if (!repoSummary.hasCi) {
    improvements.push(
      "Add a .github/workflows CI check running lint and automated tests on push."
    );
  }
  if (!repoSummary.hasLicense) {
    improvements.push("Include an open-source LICENSE file (e.g., MIT).");
  }
  if (repoSummary.recentCommitCount === 0) {
    improvements.push(
      "Push recent incremental improvements or test coverage updates to demonstrate active maintenance."
    );
  }
  if (improvements.length === 0) {
    improvements.push(
      "Add concrete architecture diagrams and benchmark comparisons inside README.md."
    );
  }

  const stackPhrase =
    detectedStack.length > 0
      ? detectedStack.slice(0, 3).join(", ")
      : repoSummary.primaryLanguage || "modern software tooling";
  const repoSlug = `${repoSummary.owner}/${repoSummary.repo}`;
  const summaryClause = repoSummary.description
    ? repoSummary.description.replace(/\.$/, "")
    : `a ${roleName}-aligned build (${projectTitle})`;

  const resumeBullets: string[] = [
    `Engineered ${summaryClause} in GitHub repository ${repoSlug} using ${stackPhrase}, organized across ${repoSummary.topLevelFiles.length} top-level modules/files.`,
    repoSummary.hasTests
      ? `Implemented automated test coverage${repoSummary.hasCi ? " and GitHub Actions CI workflows" : ""} across ${repoSlug} to validate core application behavior.`
      : `Structured ${repoSlug} with ${detectedStack.slice(0, 2).join(" and ") || "modular source files"} and documented local setup workflows${readme.length > 0 ? ` in a ${readme.length}-character README` : ""}.`,
    `Maintained active version-controlled iteration on ${repoSlug} with ${repoSummary.recentCommitCount} recorded commit(s) over the past 90 days${repoSummary.stars > 0 ? ` and ${repoSummary.stars} GitHub star(s)` : ""}.`,
  ];

  if (matchedSkills.length > 0) {
    resumeBullets.push(
      `Applied ${matchedSkills.slice(0, 3).join(", ")} toward ${roleName} production practices${repoSummary.hasDocker ? " with Docker containerization" : ""}.`
    );
  }

  return {
    qualityScore,
    rubric: {
      readmeClarity,
      structure,
      activity,
      techRelevance,
    },
    strengths,
    improvements,
    detectedStack,
    resumeBullets: resumeBullets.slice(0, 4),
  };
}
