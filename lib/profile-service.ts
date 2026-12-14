import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { computeBlendedSkillScore } from "@/lib/core/quiz";
import { slugify } from "@/lib/utils";

export interface SkillInputItem {
  skillId?: string;
  name: string;
  selfLevel: number;
}

/**
 * Sync student's rated skills into UserSkill, upserting custom skills cleanly when needed.
 */
export async function syncUserSkills(
  userId: string,
  skills: SkillInputItem[]
): Promise<void> {
  const existingUserSkills = await prisma.userSkill.findMany({
    where: { userId },
    include: { skill: true },
  });
  const bySkillId = new Map(existingUserSkills.map((u) => [u.skillId, u]));
  const keptIds = new Set<string>();

  for (const item of skills) {
    const cleanName = item.name.trim();
    if (!cleanName) continue;

    const foundById = item.skillId
      ? await prisma.skill.findUnique({ where: { id: item.skillId } })
      : null;
    let skill =
      foundById && (!foundById.createdByUserId || foundById.createdByUserId === userId)
        ? foundById
        : null;

    if (!skill) {
      skill = await prisma.skill.findFirst({
        where: {
          AND: [
            { OR: [{ createdByUserId: null }, { createdByUserId: userId }] },
            { name: { equals: cleanName, mode: "insensitive" } },
          ],
        },
      });
    }

    if (!skill) {
      const candidateSlug = slugify(cleanName);
      if (candidateSlug) {
        const bySlug = await prisma.skill.findUnique({
          where: { slug: candidateSlug },
        });
        if (
          bySlug &&
          (!bySlug.createdByUserId || bySlug.createdByUserId === userId) &&
          bySlug.name.toLowerCase() === cleanName.toLowerCase()
        ) {
          skill = bySlug;
        }
      }
    }

    if (!skill) {
      const baseSlug = slugify(cleanName) || `custom-${Date.now()}`;
      let candidateSlug = baseSlug;
      const slugTaken = await prisma.skill.findUnique({
        where: { slug: candidateSlug },
        select: { id: true },
      });
      if (slugTaken) {
        candidateSlug = `${baseSlug}-${userId.slice(-6)}-${Date.now().toString(36)}`;
      }
      skill = await prisma.skill.create({
        data: {
          name: cleanName,
          slug: candidateSlug,
          category: "Custom",
          description: `Student-added custom skill: ${cleanName}`,
          createdByUserId: userId,
          aliases: [] as Prisma.InputJsonValue,
          prerequisites: [] as Prisma.InputJsonValue,
          resources: [
            {
              title: `Learn ${cleanName}`,
              type: "search",
              urlOrQuery: `${cleanName} official documentation tutorial free`,
            },
          ] as Prisma.InputJsonValue,
        },
      });
    }

    keptIds.add(skill.id);
    const prev = bySkillId.get(skill.id);
    const finalScore = computeBlendedSkillScore(
      item.selfLevel,
      prev?.assessedScore ?? null
    );

    await prisma.userSkill.upsert({
      where: { userId_skillId: { userId, skillId: skill.id } },
      update: {
        selfLevel: item.selfLevel,
        finalScore,
      },
      create: {
        userId,
        skillId: skill.id,
        selfLevel: item.selfLevel,
        finalScore,
      },
    });
  }

  // Remove any previously rated skills unchecked by the student (unless assessed)
  for (const prev of existingUserSkills) {
    if (!keptIds.has(prev.skillId) && prev.assessedScore === null) {
      await prisma.userSkill.delete({ where: { id: prev.id } });
    }
  }
}

export async function awardBadgeByCode(userId: string, code: string): Promise<void> {
  const badge = await prisma.badge.findUnique({ where: { code } });
  if (!badge) return;
  await prisma.userBadge.upsert({
    where: { userId_badgeId: { userId, badgeId: badge.id } },
    update: {},
    create: { userId, badgeId: badge.id },
  });
}

export async function getFullUserProfile(userId: string) {
  const [user, userSkills] = await Promise.all([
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
      orderBy: [{ finalScore: "desc" }, { updatedAt: "desc" }],
    }),
  ]);

  return {
    user: user
      ? {
          id: user.id,
          name: user.name,
          email: user.email,
          xp: user.xp,
          isDemo: user.isDemo,
        }
      : null,
    profile: user?.profile ?? null,
    skills: userSkills.map((us) => ({
      id: us.id,
      skillId: us.skillId,
      name: us.skill.name,
      slug: us.skill.slug,
      category: us.skill.category,
      selfLevel: us.selfLevel,
      assessedScore: us.assessedScore,
      finalScore: us.finalScore,
    })),
  };
}
