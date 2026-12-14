import type { ComputedGapItem } from "@/lib/core/gaps";
import { getResourcesForSkill, type CuratedResource } from "@/lib/resources";
import { clamp } from "@/lib/utils";

export interface RoadmapTaskSpec {
  title: string;
  description: string;
  type: "learn" | "practice" | "build" | "review";
  estimatedHours: number;
  skill: string;
  resources: CuratedResource[];
}

export interface RoadmapWeekSpec {
  weekNumber: number;
  focus: string;
  hoursBudget: number;
  tasks: RoadmapTaskSpec[];
  milestone: string;
}

export interface RoadmapPhaseSpec {
  name: string;
  weekStart: number;
  weekEnd: number;
  goal: string;
  weeks: RoadmapWeekSpec[];
}

export interface GeneratedRoadmapSpec {
  title: string;
  summary: string;
  totalHours: number;
  deferredSkills?: string[];
  phases: RoadmapPhaseSpec[];
}

export interface StudyRealityCheck {
  feasible: boolean;
  totalBudgetHours: number;
  estimatedNeededHours: number;
  recommendedWeeks: number;
  warningMessage: string | null;
}

/**
 * Study-time reality check (F10.5):
 * Warns if hoursPerWeek * timelineWeeks is significantly smaller than required gap hours.
 */
export function evaluateStudyRealityCheck(params: {
  gaps: Pick<ComputedGapItem, "estimatedHours">[];
  hoursPerWeek: number;
  timelineWeeks: number;
}): StudyRealityCheck {
  const totalBudgetHours = params.hoursPerWeek * params.timelineWeeks;
  const rawGapHours = params.gaps.reduce((sum, g) => sum + g.estimatedHours, 0);
  if (rawGapHours === 0) {
    return {
      feasible: true,
      totalBudgetHours,
      estimatedNeededHours: 0,
      recommendedWeeks: 0,
      warningMessage: null,
    };
  }
  // Add ~25% overhead for capstone + review
  const estimatedNeededHours = Math.max(20, Math.round(rawGapHours * 1.25));
  const recommendedWeeks = Math.max(
    1,
    Math.ceil(estimatedNeededHours / Math.max(1, params.hoursPerWeek))
  );

  if (totalBudgetHours < estimatedNeededHours * 0.65) {
    return {
      feasible: false,
      totalBudgetHours,
      estimatedNeededHours,
      recommendedWeeks,
      warningMessage: `Your budget (${totalBudgetHours}h over ${params.timelineWeeks} weeks) is tight for ~${estimatedNeededHours}h of core gaps. Low-priority skills will be trimmed unless you extend to ~${recommendedWeeks} weeks or raise weekly hours.`,
    };
  }

  return {
    feasible: true,
    totalBudgetHours,
    estimatedNeededHours,
    recommendedWeeks,
    warningMessage: null,
  };
}

/**
 * Peer-style anonymised benchmark estimate (F10.4).
 */
export function estimatePeerBenchmark(params: {
  readinessScore: number;
  hoursPerWeek: number;
}): {
  typicalWeeks: number;
  note: string;
} {
  const remainingFraction = clamp((85 - params.readinessScore) / 85, 0.2, 1);
  const baselineHours = Math.round(remainingFraction * 140);
  const typicalWeeks = clamp(
    Math.round(baselineHours / Math.max(4, params.hoursPerWeek)),
    4,
    28
  );
  return {
    typicalWeeks,
    note: `Students starting near ${params.readinessScore}% readiness at ${params.hoursPerWeek} hrs/week usually complete core role prep in ~${typicalWeeks} weeks.`,
  };
}

/**
 * Validate and repair a generated roadmap so hard constraints always hold:
 * 1. Exactly `timelineWeeks` weeks numbered 1..timelineWeeks.
 * 2. Sum of task estimatedHours per week <= hoursPerWeek.
 * 3. Every task has >=1 curated/search resource.
 * 4. Final phase focuses on practical capstone application.
 */
export function validateAndRepairRoadmap(params: {
  roadmap: GeneratedRoadmapSpec;
  hoursPerWeek: number;
  timelineWeeks: number;
  gaps: ComputedGapItem[];
}): GeneratedRoadmapSpec {
  const { hoursPerWeek, timelineWeeks, gaps } = params;
  const weekByNumber = new Map<number, RoadmapWeekSpec>();
  for (const phase of params.roadmap.phases) {
    for (const w of phase.weeks) {
      if (!weekByNumber.has(w.weekNumber)) {
        weekByNumber.set(w.weekNumber, { ...w });
      }
    }
  }

  // Build fallback weeks if AI returned fewer or mismatched week numbers
  const repairedWeeks: RoadmapWeekSpec[] = [];
  const topGaps = gaps.length > 0 ? gaps : [];

  for (let weekIdx = 1; weekIdx <= timelineWeeks; weekIdx++) {
    const existing = weekByNumber.get(weekIdx);
    const isCapstoneWeek = weekIdx > Math.max(1, timelineWeeks - Math.max(1, Math.round(timelineWeeks * 0.2)));
    const fallbackGap =
      topGaps.length > 0
        ? topGaps[Math.min(topGaps.length - 1, Math.floor(((weekIdx - 1) / timelineWeeks) * topGaps.length))]
        : null;

    let tasks: RoadmapTaskSpec[] = existing?.tasks?.length
      ? existing.tasks.map((t) => ({
          ...t,
          estimatedHours: Math.max(1, Math.round(t.estimatedHours * 10) / 10),
          resources:
            t.resources && t.resources.length > 0
              ? t.resources
              : getResourcesForSkill(t.skill),
        }))
      : [
          {
            title: isCapstoneWeek
              ? `Capstone build & evaluation milestone (Week ${weekIdx})`
              : `Master ${fallbackGap?.skillName ?? "Core Role Foundations"}`,
            description: isCapstoneWeek
              ? "Integrate skills into your end-to-end portfolio project with tests and README."
              : `Focused study and hands-on exercises for ${fallbackGap?.skillName ?? "role fundamentals"}.`,
            type: isCapstoneWeek ? "build" : "learn",
            estimatedHours: Math.max(2, Math.round(hoursPerWeek * 0.6)),
            skill: fallbackGap?.skillName ?? "Git & GitHub",
            resources: getResourcesForSkill(fallbackGap?.skillSlug ?? "git-github"),
          },
          {
            title: isCapstoneWeek
              ? "Code review, documentation & mock interview prep"
              : `Practice problems & mini-exercise for ${fallbackGap?.skillName ?? "core skills"}`,
            description: "Consolidate concepts with hands-on drills and spaced review.",
            type: isCapstoneWeek ? "review" : "practice",
            estimatedHours: Math.max(1, hoursPerWeek - Math.max(2, Math.round(hoursPerWeek * 0.6))),
            skill: fallbackGap?.skillName ?? "Git & GitHub",
            resources: getResourcesForSkill(fallbackGap?.skillSlug ?? "git-github"),
          },
        ];

    // Enforce sum(task.estimatedHours) <= hoursPerWeek
    const sumHours = tasks.reduce((acc, t) => acc + t.estimatedHours, 0);
    if (sumHours > hoursPerWeek && sumHours > 0) {
      const scale = hoursPerWeek / sumHours;
      let running = 0;
      tasks = tasks.map((t, idx) => {
        if (idx === tasks.length - 1) {
          const remaining = Math.max(0.5, Math.round((hoursPerWeek - running) * 10) / 10);
          return { ...t, estimatedHours: remaining };
        }
        const scaled = Math.max(0.5, Math.floor(t.estimatedHours * scale * 2) / 2);
        running += scaled;
        return { ...t, estimatedHours: scaled };
      });
      // Drop overflow tasks while never dropping the final build/review task of a week
      while (
        tasks.length > 1 &&
        tasks.reduce((acc, t) => acc + t.estimatedHours, 0) > hoursPerWeek
      ) {
        const lastTask = tasks[tasks.length - 1];
        const protectFinal =
          lastTask?.type === "build" || lastTask?.type === "review";
        if (!protectFinal) {
          tasks.pop();
          continue;
        }
        // Prefer trimming earlier non-build/review tasks before touching earlier build/review tasks
        let dropIdx = -1;
        for (let i = tasks.length - 2; i >= 0; i--) {
          if (tasks[i].type !== "build" && tasks[i].type !== "review") {
            dropIdx = i;
            break;
          }
        }
        if (dropIdx === -1) {
          dropIdx = tasks.length - 2;
        }
        tasks.splice(dropIdx, 1);
      }
      if (tasks.length === 1 && tasks[0].estimatedHours > hoursPerWeek) {
        tasks[0] = { ...tasks[0], estimatedHours: Math.max(0.5, hoursPerWeek) };
      }
    }

    repairedWeeks.push({
      weekNumber: weekIdx,
      focus:
        existing?.focus ??
        (isCapstoneWeek
          ? "Capstone Integration & Portfolio Polish"
          : `${fallbackGap?.skillName ?? "Core Skills"} Foundations`),
      hoursBudget: hoursPerWeek,
      tasks,
      milestone:
        existing?.milestone ??
        (isCapstoneWeek
          ? "Ship verifiable project milestone & documentation"
          : `Complete Week ${weekIdx} practice exercises`),
    });
  }

  // Group repaired weeks cleanly into phases (or preserve AI phase boundaries when valid)
  const phases: RoadmapPhaseSpec[] = [];
  if (params.roadmap.phases.length >= 2) {
    const phaseCount = Math.min(4, params.roadmap.phases.length);
    const chunkSize = Math.max(1, Math.floor(timelineWeeks / phaseCount));
    let cursor = 1;
    for (let i = 0; i < phaseCount; i++) {
      const src = params.roadmap.phases[i];
      const end = i === phaseCount - 1 ? timelineWeeks : Math.min(timelineWeeks, cursor + chunkSize - 1);
      if (cursor > timelineWeeks) break;
      phases.push({
        name: src?.name ?? `Phase ${i + 1}`,
        weekStart: cursor,
        weekEnd: end,
        goal: src?.goal ?? `Build core proficiency across Weeks ${cursor}–${end}.`,
        weeks: repairedWeeks.slice(cursor - 1, end),
      });
      cursor = end + 1;
    }
  } else {
    const phase1End = Math.max(1, Math.floor(timelineWeeks * 0.25));
    const phase2End = Math.max(phase1End + 1, Math.floor(timelineWeeks * 0.55));
    const phase3End = Math.max(phase2End + 1, Math.floor(timelineWeeks * 0.8));
    const ranges: [string, number, number, string][] = [
      ["Foundations", 1, phase1End, "Close prerequisite fundamentals first."],
      ["Core Role Skills", phase1End + 1, phase2End, "Build daily fluency in core tools."],
      ["Applied Depth", phase2End + 1, phase3End, "Tackle high-impact role workflows."],
      ["Practical Application", phase3End + 1, timelineWeeks, "Ship your end-to-end portfolio capstone."],
    ];
    for (const [name, s, e, goal] of ranges) {
      if (s <= timelineWeeks && s <= e) {
        const clampedEnd = Math.min(timelineWeeks, e);
        phases.push({
          name,
          weekStart: s,
          weekEnd: clampedEnd,
          goal,
          weeks: repairedWeeks.slice(s - 1, clampedEnd),
        });
      }
    }
  }

  // Compute deferred low-priority skills if total budget was smaller than needed gap hours
  const totalBudget = hoursPerWeek * timelineWeeks;
  const allocatedHours = Math.round(
    repairedWeeks.reduce(
      (sum, w) => sum + w.tasks.reduce((s, t) => s + t.estimatedHours, 0),
      0
    ) * 10
  ) / 10;

  const reality = evaluateStudyRealityCheck({ gaps, hoursPerWeek, timelineWeeks });
  const deferredSkills =
    params.roadmap.deferredSkills && params.roadmap.deferredSkills.length > 0
      ? params.roadmap.deferredSkills
      : !reality.feasible
        ? gaps
            .filter((g) => g.priority === "low")
            .slice(-2)
            .map((g) => g.skillName)
        : [];

  return {
    title: params.roadmap.title,
    summary: params.roadmap.summary,
    totalHours: Math.min(totalBudget, allocatedHours),
    deferredSkills,
    phases,
  };
}

/**
 * Adaptation Trigger Evaluator (Section 5.5):
 * Suggests adapting roadmap when:
 * - overdueTasks >= 3
 * - completionRate > 1.2 (ahead of pace)
 * - any recent skill delta >= 15
 * - profile/goal marked stale
 */
export function evaluateAdaptationTriggers(params: {
  tasks: { weekNumber: number; done: boolean; skipped: boolean }[];
  currentWeekNumber: number;
  maxSkillDelta?: number;
  profileStale?: boolean;
}): {
  shouldAdapt: boolean;
  reasons: string[];
  mode: "ahead" | "behind" | "recalibrated" | "none";
} {
  const { tasks, currentWeekNumber, maxSkillDelta = 0, profileStale = false } = params;
  const reasons: string[] = [];

  const pastOrCurrentTasks = tasks.filter((t) => t.weekNumber <= currentWeekNumber);
  const overdueCount = tasks.filter(
    (t) => t.weekNumber < currentWeekNumber && !t.done && !t.skipped
  ).length;
  const completedCount = tasks.filter((t) => t.done).length;
  const expectedByNow = Math.max(1, pastOrCurrentTasks.length);
  const completionRate = completedCount / expectedByNow;

  let mode: "ahead" | "behind" | "recalibrated" | "none" = "none";

  if (overdueCount >= 3) {
    reasons.push(`${overdueCount} overdue tasks from earlier weeks`);
    mode = "behind";
  }
  if (completionRate > 1.2 && tasks.some((t) => !t.done && !t.skipped)) {
    reasons.push(`Completion pace is ${Math.round(completionRate * 100)}% ahead of schedule`);
    mode = "ahead";
  }
  if (maxSkillDelta >= 15) {
    reasons.push(`Skill score shifted by ${maxSkillDelta}+ points`);
    if (mode === "none") mode = "recalibrated";
  }
  if (profileStale) {
    reasons.push("Profile, target role, or weekly availability changed");
    if (mode === "none") mode = "recalibrated";
  }

  return {
    shouldAdapt: reasons.length > 0,
    reasons,
    mode,
  };
}
