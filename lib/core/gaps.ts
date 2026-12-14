import { clamp, scoreToLevelLabel } from "@/lib/utils";

export interface RoleSkillRequirement {
  skillId: string;
  skillSlug: string;
  skillName: string;
  requiredLevel: number; // 0-100
  weight: number;
  prerequisites: string[]; // skill slugs
}

export interface SkillCoverageInput {
  skillSlug: string;
  skillName: string;
  finalScore: number; // 0-100
  evidence?: string;
}

export interface ComputedGapItem {
  skillId: string;
  skillSlug: string;
  skillName: string;
  currentLevel: number;
  requiredLevel: number;
  gap: number;
  coverage: number;
  weight: number;
  priorityScore: number;
  priority: "high" | "medium" | "low";
  estimatedHours: number;
  prerequisites: string[];
}

export interface ComputedGapSummary {
  readinessScore: number;
  existingSkills: {
    skillSlug: string;
    name: string;
    score: number;
    level: string;
    evidence: string;
  }[];
  gaps: ComputedGapItem[];
  mainGapSummary: string;
}

/**
 * Determine gap priority bucket from weight * (1 - coverage).
 */
export function bucketPriority(
  weight: number,
  coverage: number,
  gap: number
): "high" | "medium" | "low" {
  const priorityScore = weight * (1 - coverage);
  if (priorityScore >= 0.7 || (gap >= 40 && weight >= 1.4)) return "high";
  if (priorityScore >= 0.3 || gap >= 20) return "medium";
  return "low";
}

/**
 * Topologically order gaps so prerequisites always appear before dependent skills,
 * breaking ties by highest priorityScore first.
 */
export function sortGapsWithPrerequisites(gaps: ComputedGapItem[]): ComputedGapItem[] {
  const remaining = new Map(gaps.map((g) => [g.skillSlug, g]));
  const ordered: ComputedGapItem[] = [];
  const visited = new Set<string>();

  const sortedCandidates = [...gaps].sort((a, b) => b.priorityScore - a.priorityScore);

  function visit(item: ComputedGapItem, stack: Set<string>) {
    if (visited.has(item.skillSlug) || stack.has(item.skillSlug)) return;
    stack.add(item.skillSlug);

    for (const prereqSlug of item.prerequisites) {
      const prereq = remaining.get(prereqSlug);
      if (prereq && !visited.has(prereqSlug)) {
        visit(prereq, stack);
      }
    }

    stack.delete(item.skillSlug);
    visited.add(item.skillSlug);
    ordered.push(item);
  }

  for (const item of sortedCandidates) {
    visit(item, new Set());
  }

  return ordered;
}

/**
 * Compute deterministic readiness score and prerequisite-ordered skill gaps.
 * coverage_i = min(1, finalScore_i / requiredLevel_i)
 * readiness = 100 * sum(weight_i * coverage_i) / sum(weight_i)
 */
export function computeSkillGaps(
  requirements: RoleSkillRequirement[],
  userSkills: SkillCoverageInput[]
): ComputedGapSummary {
  const userMap = new Map(
    userSkills.map((u) => [u.skillSlug.toLowerCase(), u])
  );

  let weightedCoverage = 0;
  let totalWeight = 0;

  const existingSkills: ComputedGapSummary["existingSkills"] = [];
  const rawGaps: ComputedGapItem[] = [];

  for (const req of requirements) {
    const userSkill = userMap.get(req.skillSlug.toLowerCase());
    const current = clamp(userSkill?.finalScore ?? 0, 0, 100);
    const reqLevel = Math.max(1, req.requiredLevel);
    const coverage = clamp(current / reqLevel, 0, 1);

    weightedCoverage += req.weight * coverage;
    totalWeight += req.weight;

    const gap = Math.max(0, reqLevel - current);
    const priorityScore = req.weight * (1 - coverage);

    if (current >= Math.min(50, reqLevel * 0.75)) {
      existingSkills.push({
        skillSlug: req.skillSlug,
        name: req.skillName,
        score: Math.round(current),
        level: `${scoreToLevelLabel(current)} (${Math.round(current)}/100)`,
        evidence: userSkill?.evidence ?? "Profile & assessment score",
      });
    }

    if (gap > 5) {
      const estimatedHours = Math.max(4, Math.round(gap * 0.35 * Math.max(1, req.weight * 0.75)));
      rawGaps.push({
        skillId: req.skillId,
        skillSlug: req.skillSlug,
        skillName: req.skillName,
        currentLevel: Math.round(current),
        requiredLevel: reqLevel,
        gap: Math.round(gap),
        coverage,
        weight: req.weight,
        priorityScore,
        priority: bucketPriority(req.weight, coverage, gap),
        estimatedHours,
        prerequisites: req.prerequisites,
      });
    }
  }

  const readinessScore =
    totalWeight > 0 ? Math.round((100 * weightedCoverage) / totalWeight) : 0;

  existingSkills.sort((a, b) => b.score - a.score);
  const gaps = sortGapsWithPrerequisites(rawGaps);

  const topGaps = [...rawGaps]
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .slice(0, 3)
    .map((g) => g.skillName);

  const mainGapSummary =
    topGaps.length > 0
      ? `Primary growth areas: ${topGaps.join(", ")}.`
      : "You already meet or exceed all baseline requirements for this role!";

  return {
    readinessScore,
    existingSkills,
    gaps,
    mainGapSummary,
  };
}

export interface SimulateReadinessInput {
  requirements: RoleSkillRequirement[];
  userSkills: SkillCoverageInput[];
  plannedHoursBySkillSlug?: Record<string, number>;
  assumedLearnedSlugs?: string[];
  weeklyHours?: number;
  timelineWeeks?: number;
}

export interface SimulateReadinessResult {
  currentReadiness: number;
  projectedReadiness: number;
  delta: number;
  remainingGapHours: number;
  remainingGaps: ComputedGapItem[];
  perSkillComparison: {
    skill: string;
    skillSlug: string;
    current: number;
    projected: number;
    required: number;
    assumedLearned: boolean;
  }[];
}

/**
 * Pure What-If Simulator helper:
 * Computes current vs projected readiness given optional toggled "assumed learned" skills
 * and weeklyHours * timelineWeeks budget (or explicit plannedHoursBySkillSlug).
 */
export function simulateReadiness(
  params: SimulateReadinessInput
): SimulateReadinessResult {
  const currentSummary = computeSkillGaps(params.requirements, params.userSkills);
  const current = currentSummary.readinessScore;
  const userMap = new Map(
    params.userSkills.map((u) => [u.skillSlug.toLowerCase(), u])
  );
  const assumedSet = new Set(
    (params.assumedLearnedSlugs ?? []).map((s) => s.toLowerCase())
  );

  // Ordered remaining gaps exclude any skill the student toggles as assumed-learned
  const remainingGaps = currentSummary.gaps.filter(
    (g) => !assumedSet.has(g.skillSlug.toLowerCase())
  );
  const remainingGapHours = remainingGaps.reduce(
    (sum, g) => sum + g.estimatedHours,
    0
  );

  // If weeklyHours & timelineWeeks are provided, allocate effective study hours across remaining gaps in prerequisite order
  const effectiveHoursBySlug: Record<string, number> = {};
  if (
    typeof params.weeklyHours === "number" &&
    typeof params.timelineWeeks === "number"
  ) {
    // Account for ~20% review/capstone overhead inside total weekly hours budget
    let remainingBudget = Math.max(
      0,
      params.weeklyHours * params.timelineWeeks * 0.8
    );
    for (const g of remainingGaps) {
      if (remainingBudget <= 0) break;
      const allocated = Math.min(g.estimatedHours, remainingBudget);
      effectiveHoursBySlug[g.skillSlug.toLowerCase()] = allocated;
      remainingBudget -= allocated;
    }
  } else if (params.plannedHoursBySkillSlug) {
    for (const [slug, hrs] of Object.entries(params.plannedHoursBySkillSlug)) {
      effectiveHoursBySlug[slug.toLowerCase()] = hrs;
    }
  }

  const perSkillComparison: SimulateReadinessResult["perSkillComparison"] = [];
  const simulatedSkills: SkillCoverageInput[] = params.requirements.map((req) => {
    const slugLower = req.skillSlug.toLowerCase();
    const existing = userMap.get(slugLower);
    const baseScore = clamp(existing?.finalScore ?? 0, 0, 100);
    const isAssumed = assumedSet.has(slugLower);

    let projectedScore: number;
    if (isAssumed) {
      projectedScore = Math.max(baseScore, req.requiredLevel);
    } else {
      const hours = effectiveHoursBySlug[slugLower] ?? 0;
      const gained = hours > 0 ? Math.min(48, Math.round(hours * 2.2)) : 0;
      projectedScore = clamp(
        Math.min(Math.max(req.requiredLevel, baseScore), baseScore + gained),
        0,
        100
      );
    }

    perSkillComparison.push({
      skill: req.skillName,
      skillSlug: req.skillSlug,
      current: Math.round(baseScore),
      projected: Math.round(projectedScore),
      required: req.requiredLevel,
      assumedLearned: isAssumed,
    });

    return {
      skillSlug: req.skillSlug,
      skillName: req.skillName,
      finalScore: projectedScore,
    };
  });

  const projectedReadiness = computeSkillGaps(
    params.requirements,
    simulatedSkills
  ).readinessScore;

  return {
    currentReadiness: current,
    projectedReadiness,
    delta: Math.max(0, projectedReadiness - current),
    remainingGapHours,
    remainingGaps,
    perSkillComparison,
  };
}

/**
 * Role-Readiness Simulator (F10.3):
 * Projects readiness score if the student completes planned roadmap hours per skill.
 */
export function simulateProjectedReadiness(params: {
  requirements: RoleSkillRequirement[];
  userSkills: SkillCoverageInput[];
  plannedHoursBySkillSlug: Record<string, number>;
}): {
  currentReadiness: number;
  projectedReadiness: number;
  delta: number;
} {
  const res = simulateReadiness(params);
  return {
    currentReadiness: res.currentReadiness,
    projectedReadiness: res.projectedReadiness,
    delta: res.delta,
  };
}
