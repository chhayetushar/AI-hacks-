import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  computeSkillGaps,
  simulateReadiness,
  type RoleSkillRequirement,
  type SkillCoverageInput,
} from "@/lib/core/gaps";
import { selfLevelToScore } from "@/lib/utils";

export async function loadUserRoleGapInputs(userId: string, roleIdOrSlug?: string | null) {
  const [profile, userSkills, roles] = await Promise.all([
    prisma.profile.findUnique({ where: { userId } }),
    prisma.userSkill.findMany({
      where: { userId },
      include: { skill: true },
    }),
    prisma.role.findMany({
      include: {
        roleSkills: {
          include: { skill: true },
        },
      },
      orderBy: { name: "asc" },
    }),
  ]);

  const targetId = roleIdOrSlug || profile?.targetRoleId;
  const targetRole =
    roles.find((r) => r.id === targetId || r.slug === targetId) ?? roles[0];

  const skillCoverage: SkillCoverageInput[] = userSkills.map((us) => {
    const score =
      us.finalScore > 0
        ? us.finalScore
        : typeof us.assessedScore === "number"
          ? us.assessedScore
          : selfLevelToScore(us.selfLevel);
    const evidence =
      typeof us.assessedScore === "number"
        ? `Assessed ${Math.round(us.assessedScore)}% + Self-level ${us.selfLevel}/3`
        : `Self-rated ${us.selfLevel}/3 (take quiz to verify)`;
    return {
      skillSlug: us.skill.slug,
      skillName: us.skill.name,
      finalScore: score,
      evidence,
    };
  });

  function toRequirements(role: (typeof roles)[number]): RoleSkillRequirement[] {
    return role.roleSkills.map((rs) => ({
      skillId: rs.skillId,
      skillSlug: rs.skill.slug,
      skillName: rs.skill.name,
      requiredLevel: rs.requiredLevel,
      weight: rs.weight,
      prerequisites: Array.isArray(rs.skill.prerequisites)
        ? (rs.skill.prerequisites as string[])
        : [],
    }));
  }

  return {
    profile,
    roles,
    targetRole,
    skillCoverage,
    toRequirements,
  };
}

export async function buildSimulatorAndComparison(params: {
  userId: string;
  targetRole: NonNullable<Awaited<ReturnType<typeof loadUserRoleGapInputs>>["targetRole"]>;
  roles: Awaited<ReturnType<typeof loadUserRoleGapInputs>>["roles"];
  skillCoverage: SkillCoverageInput[];
  toRequirements: Awaited<ReturnType<typeof loadUserRoleGapInputs>>["toRequirements"];
  compareRoleId?: string | null;
  profile?: Awaited<ReturnType<typeof loadUserRoleGapInputs>>["profile"];
}) {
  const {
    userId,
    targetRole,
    roles,
    skillCoverage,
    toRequirements,
    compareRoleId,
    profile,
  } = params;

  const activeRoadmap = await prisma.roadmap.findFirst({
    where: { userId, active: true },
    include: { tasks: { include: { skill: true } } },
  });

  const targetRequirements = toRequirements(targetRole);
  const plannedHoursBySkillSlug: Record<string, number> = {};
  if (activeRoadmap) {
    for (const t of activeRoadmap.tasks) {
      if (t.skill?.slug && !t.skipped) {
        plannedHoursBySkillSlug[t.skill.slug] =
          (plannedHoursBySkillSlug[t.skill.slug] ?? 0) + t.estimatedHours;
      }
    }
  } else {
    // Hypothetical simulation using computed gap hours if no roadmap exists yet
    const gapSum = computeSkillGaps(targetRequirements, skillCoverage);
    for (const g of gapSum.gaps) {
      plannedHoursBySkillSlug[g.skillSlug] = g.estimatedHours;
    }
  }

  const simResult = simulateReadiness({
    requirements: targetRequirements,
    userSkills: skillCoverage,
    plannedHoursBySkillSlug,
  });

  const simulation = {
    currentReadiness: simResult.currentReadiness,
    projectedReadiness: simResult.projectedReadiness,
    delta: simResult.delta,
  };

  const compareRole =
    roles.find((r) => r.id === compareRoleId || r.slug === compareRoleId) ??
    roles.find((r) => r.id !== targetRole.id) ??
    targetRole;

  const targetSummary = computeSkillGaps(targetRequirements, skillCoverage);
  const compareSummary = computeSkillGaps(toRequirements(compareRole), skillCoverage);

  return {
    simulation,
    simulatorInputs: {
      requirements: targetRequirements,
      userSkills: skillCoverage,
      plannedHoursBySkillSlug,
      hoursPerWeek: activeRoadmap?.hoursPerWeek ?? profile?.hoursPerWeek ?? 10,
      timelineWeeks: activeRoadmap?.weeks ?? profile?.timelineWeeks ?? 12,
    },
    comparison: {
      primary: {
        roleId: targetRole.id,
        roleName: targetRole.name,
        readiness: targetSummary.readinessScore,
        gapCount: targetSummary.gaps.length,
        highPriorityCount: targetSummary.gaps.filter((g) => g.priority === "high").length,
      },
      secondary: {
        roleId: compareRole.id,
        roleName: compareRole.name,
        readiness: compareSummary.readinessScore,
        gapCount: compareSummary.gaps.length,
        highPriorityCount: compareSummary.gaps.filter((g) => g.priority === "high").length,
      },
    },
    clearStaleFlag: async () => {
      const prof = await prisma.profile.findUnique({ where: { userId } });
      if (prof?.staleFlags && typeof prof.staleFlags === "object") {
        await prisma.profile.update({
          where: { userId },
          data: {
            staleFlags: {
              ...(prof.staleFlags as Record<string, unknown>),
              gaps: false,
            } as Prisma.InputJsonValue,
          },
        });
      }
    },
  };
}
