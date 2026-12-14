import { z } from "zod";

export const CareerRecommendationSchema = z.object({
  careers: z
    .array(
      z.object({
        roleId: z.string(),
        roleName: z.string(),
        fitScore: z.number().min(0).max(100),
        reasoning: z.string(),
        matchedSkills: z.array(z.string()),
        missingSkills: z.array(z.string()),
        demandOutlook: z.enum(["high", "medium", "growing"]),
        nextStep: z.string(),
        suggestedAction: z.string(),
        firstMilestone: z.string(),
      })
    )
    .min(3)
    .max(5),
  overallAdvice: z.string(),
});

export type CareerRecommendationOutput = z.infer<typeof CareerRecommendationSchema>;

export const AssessmentQuestionsSchema = z.object({
  questions: z
    .array(
      z.object({
        id: z.string(),
        skill: z.string(),
        difficulty: z.enum(["easy", "medium", "hard"]),
        question: z.string(),
        options: z.array(z.string()).length(4),
        correctIndex: z.number().int().min(0).max(3),
        explanation: z.string(),
      })
    )
    .min(6)
    .max(18),
});

export type AssessmentQuestionsOutput = z.infer<typeof AssessmentQuestionsSchema>;

export const GapAnalysisSchema = z.object({
  targetRole: z.string(),
  readinessScore: z.number().min(0).max(100),
  existingSkills: z.array(
    z.object({
      name: z.string(),
      level: z.string(),
      evidence: z.string(),
    })
  ),
  gaps: z.array(
    z.object({
      skill: z.string(),
      currentLevel: z.number().min(0).max(100),
      requiredLevel: z.number().min(0).max(100),
      priority: z.enum(["high", "medium", "low"]),
      whyItMatters: z.string(),
      estimatedHours: z.number().min(1),
    })
  ),
  mainGapSummary: z.string(),
  recommendedNextStep: z.string(),
});

export type GapAnalysisOutput = z.infer<typeof GapAnalysisSchema>;

export const RoadmapResourceSchema = z.object({
  title: z.string(),
  type: z.enum(["docs", "video", "course", "article", "search"]),
  urlOrQuery: z.string(),
});

export const RoadmapGenerationSchema = z.object({
  title: z.string(),
  summary: z.string(),
  totalHours: z.number().min(1),
  deferredSkills: z.array(z.string()).optional(),
  phases: z
    .array(
      z.object({
        name: z.string(),
        weekStart: z.number().int().min(1),
        weekEnd: z.number().int().min(1),
        goal: z.string(),
        weeks: z
          .array(
            z.object({
              weekNumber: z.number().int().min(1),
              focus: z.string(),
              hoursBudget: z.number().min(1),
              tasks: z
                .array(
                  z.object({
                    title: z.string(),
                    description: z.string(),
                    type: z.enum(["learn", "practice", "build", "review"]),
                    estimatedHours: z.number().min(0.5),
                    skill: z.string(),
                    resources: z.array(RoadmapResourceSchema),
                  })
                )
                .min(1),
              milestone: z.string(),
            })
          )
          .min(1),
      })
    )
    .min(1),
});

export type RoadmapGenerationOutput = z.infer<typeof RoadmapGenerationSchema>;

export const RoadmapAdaptationSchema = z.object({
  changesExplanation: z.string(),
  roadmap: RoadmapGenerationSchema,
});

export type RoadmapAdaptationOutput = z.infer<typeof RoadmapAdaptationSchema>;

export const ProjectRecommendationsSchema = z.object({
  projects: z
    .array(
      z.object({
        title: z.string(),
        description: z.string(),
        difficulty: z.enum(["beginner", "intermediate", "advanced"]),
        skillsPracticed: z.array(z.string()),
        techStack: z.array(z.string()),
        estimatedHours: z.number().min(2),
        milestones: z.array(z.string()).min(2),
        portfolioValue: z.string(),
        whyForYou: z.string(),
      })
    )
    .min(4)
    .max(6),
});

export type ProjectRecommendationsOutput = z.infer<typeof ProjectRecommendationsSchema>;

export const InterviewEvaluationSchema = z.object({
  score: z.number().min(0).max(10),
  strengths: z.array(z.string()).min(1),
  improvements: z.array(z.string()).min(1),
  modelAnswerOutline: z.string(),
});

export type InterviewEvaluationOutput = z.infer<typeof InterviewEvaluationSchema>;

export const WeeklyInsightSchema = z.object({
  headline: z.string(),
  summary: z.string(),
  focusNext: z.string(),
});

export type WeeklyInsightOutput = z.infer<typeof WeeklyInsightSchema>;

export const OpportunitiesGuidanceSchema = z.object({
  resumeBullets: z.array(
    z.object({
      projectTitle: z.string(),
      bullets: z.array(z.string()).min(1),
    })
  ),
  entryTitles: z.array(z.string()).min(2),
  recommendedCertifications: z.array(
    z.object({
      name: z.string(),
      provider: z.string(),
      worthItReason: z.string(),
    })
  ),
  communities: z.array(z.string()).min(2),
  readinessVerdict: z.object({
    status: z.enum(["ready_now", "almost_ready", "building_foundation"]),
    summary: z.string(),
    remainingSteps: z.array(z.string()).min(1),
  }),
});

export type OpportunitiesGuidanceOutput = z.infer<typeof OpportunitiesGuidanceSchema>;

export const RepoAnalysisSchema = z.object({
  qualityScore: z.number().min(0).max(100),
  rubric: z.object({
    readmeClarity: z.number().min(0).max(25),
    structure: z.number().min(0).max(25),
    activity: z.number().min(0).max(25),
    techRelevance: z.number().min(0).max(25),
  }),
  strengths: z.array(z.string()).min(1),
  improvements: z.array(z.string()).min(1),
  detectedStack: z.array(z.string()),
  resumeBullets: z.array(z.string()).min(3).max(4),
});

export type RepoAnalysisOutput = z.infer<typeof RepoAnalysisSchema>;
