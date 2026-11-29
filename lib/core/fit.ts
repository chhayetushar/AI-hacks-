import { clamp, selfLevelToScore } from "@/lib/utils";

export interface RoleForFit {
  id: string;
  name: string;
  slug: string;
  category: string;
  demandOutlook: string;
  skills: {
    skillId: string;
    skillName: string;
    skillSlug: string;
    requiredLevel: number;
    weight: number;
  }[];
}

export interface StudentSkillScore {
  skillId?: string;
  skillSlug: string;
  skillName: string;
  selfLevel: number; // 0..3
  assessedScore?: number | null;
  finalScore?: number | null;
}

export interface FitInput {
  degree: string;
  branch: string;
  interests: string[];
  goalType: "known" | "unsure" | string;
  targetRoleId?: string | null;
  skills: StudentSkillScore[];
}

export interface RoleFitResult {
  roleId: string;
  roleSlug: string;
  roleName: string;
  category: string;
  demandOutlook: string;
  fitScore: number;
  skillOverlap: number;
  interestMatch: number;
  educationFit: number;
  goalAlignment: number;
  matchedSkills: string[];
  missingSkills: string[];
  reasoning: string;
}

const INTEREST_CATEGORY_MAP: Record<string, string[]> = {
  "ai/ml": ["AI/ML", "Data"],
  "data": ["Data", "AI/ML"],
  "web": ["Web", "UI/UX"],
  "mobile": ["Mobile", "Web"],
  "cloud": ["Cloud", "DevOps"],
  "devops": ["DevOps", "Cloud"],
  "cybersecurity": ["Cybersecurity", "Cloud"],
  "game dev": ["Web", "Embedded/IoT"],
  "embedded/iot": ["Embedded/IoT", "DevOps"],
  "blockchain": ["Web", "Cybersecurity"],
  "ui/ux": ["UI/UX", "Web"],
  "problem solving/dsa": ["AI/ML", "Web", "Data", "Testing & QA"],
};

function getEffectiveScore(s: StudentSkillScore): number {
  if (typeof s.finalScore === "number" && s.finalScore > 0) {
    return s.finalScore;
  }
  if (typeof s.assessedScore === "number") {
    return Math.round(0.6 * s.assessedScore + 0.4 * selfLevelToScore(s.selfLevel));
  }
  return selfLevelToScore(s.selfLevel);
}

function computeInterestScore(interests: string[], role: RoleForFit): number {
  if (!interests.length) return 50;
  const normalized = interests.map((i) => i.trim().toLowerCase());
  let best = 20;

  for (const interest of normalized) {
    if (role.category.toLowerCase() === interest) {
      best = Math.max(best, 100);
      continue;
    }
    const mapped = INTEREST_CATEGORY_MAP[interest] ?? [];
    if (mapped.includes(role.category)) {
      const idx = mapped.indexOf(role.category);
      best = Math.max(best, idx === 0 ? 95 : 70);
    }
    if (role.name.toLowerCase().includes(interest)) {
      best = Math.max(best, 100);
    }
  }
  return best;
}

function computeEducationFit(degree: string, branch: string, role: RoleForFit): number {
  const b = branch.toLowerCase();
  const d = degree.toLowerCase();

  if (!b && !d) return 65;

  const isCsLike = /cs|computer|software|it|information|ai|data|mca|bca/.test(b) || /bca|mca/.test(d);
  const isEceLike = /ece|electronics|electrical|embedded|iot|instrumentation/.test(b);
  const isDesignLike = /design|ui|ux|arts|media|hci/.test(b);

  if (role.category === "Embedded/IoT") {
    if (isEceLike) return 95;
    if (isCsLike) return 80;
    return 60;
  }
  if (role.category === "UI/UX") {
    if (isDesignLike) return 95;
    if (isCsLike) return 80;
    return 65;
  }
  if (isCsLike) return 90;
  if (isEceLike) return 78;
  return 65;
}

/**
 * Deterministic baseline role fit using formula:
 * 0.55*skillOverlap + 0.25*interestMatch + 0.10*educationFit + 0.10*goalAlignment
 */
export function computeRoleFits(
  roles: RoleForFit[],
  student: FitInput
): RoleFitResult[] {
  const scoreBySlug = new Map<string, number>();
  const scoreByName = new Map<string, number>();
  for (const sk of student.skills) {
    const score = getEffectiveScore(sk);
    scoreBySlug.set(sk.skillSlug.toLowerCase(), score);
    scoreByName.set(sk.skillName.toLowerCase(), score);
  }

  const results = roles.map((role) => {
    let weightedCoverageSum = 0;
    let totalWeight = 0;
    const matchedSkills: string[] = [];
    const missingSkills: string[] = [];

    for (const req of role.skills) {
      const current =
        scoreBySlug.get(req.skillSlug.toLowerCase()) ??
        scoreByName.get(req.skillName.toLowerCase()) ??
        0;
      const coverage = clamp(current / Math.max(1, req.requiredLevel), 0, 1);
      weightedCoverageSum += req.weight * coverage;
      totalWeight += req.weight;

      if (current >= Math.min(45, req.requiredLevel * 0.6)) {
        matchedSkills.push(req.skillName);
      } else {
        missingSkills.push(req.skillName);
      }
    }

    const skillOverlap =
      totalWeight > 0 ? Math.round((weightedCoverageSum / totalWeight) * 100) : 0;
    const interestMatch = computeInterestScore(student.interests, role);
    const educationFit = computeEducationFit(student.degree, student.branch, role);
    const goalAlignment =
      student.goalType === "known" && student.targetRoleId === role.id
        ? 100
        : student.goalType === "unsure"
          ? 65
          : 35;

    const fitScore = Math.round(
      clamp(
        0.55 * skillOverlap +
          0.25 * interestMatch +
          0.1 * educationFit +
          0.1 * goalAlignment,
        0,
        100
      )
    );

    const interestCitation =
      student.interests.length > 0
        ? `aligned with your ${student.interests.slice(0, 2).join(" & ")} interests`
        : "aligned with your academic profile";
    const matchedNote =
      matchedSkills.length > 0
        ? `Strong overlap in ${matchedSkills.slice(0, 3).join(", ")}.`
        : "Great entry-level opportunity to build core role foundations from scratch.";
    const missingNote =
      missingSkills.length > 0
        ? ` Priority gaps to close: ${missingSkills.slice(0, 3).join(", ")}.`
        : "";

    return {
      roleId: role.id,
      roleSlug: role.slug,
      roleName: role.name,
      category: role.category,
      demandOutlook: role.demandOutlook,
      fitScore,
      skillOverlap,
      interestMatch,
      educationFit,
      goalAlignment,
      matchedSkills,
      missingSkills,
      reasoning: `Matched at ${fitScore}% (${interestCitation}). ${matchedNote}${missingNote}`,
    };
  });

  return results.sort((a, b) => b.fitScore - a.fitScore);
}
