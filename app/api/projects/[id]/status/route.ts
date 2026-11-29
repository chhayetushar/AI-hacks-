import { NextResponse, type NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { syncUserBadges } from "@/lib/badge-service";

const statusSchema = z.object({
  status: z.enum(["not_started", "in_progress", "completed"]),
  githubUrl: z.string().trim().max(300).optional().nullable(),
  notes: z.string().trim().max(1500).optional().nullable(),
  customProject: z
    .object({
      title: z.string(),
      difficulty: z.string(),
      skillsPracticed: z.array(z.string()),
      techStack: z.array(z.string()),
      estimatedHours: z.number(),
    })
    .optional(),
});

export async function PATCH(
  request: NextRequest,
  ctx: RouteContext<"/api/projects/[id]/status">
) {
  try {
    const session = await requireSessionUser();
    const { id } = await ctx.params;
    const body = await request.json();
    const input = statusSchema.parse(body);

    const seedProject = await prisma.project.findUnique({ where: { id } });
    const existingByUserProjectId = await prisma.userProject.findFirst({
      where: { id, userId: session.userId },
      include: { project: true },
    });

    let previousStatus = "not_started";
    let saved;

    if (seedProject) {
      const existing = await prisma.userProject.findFirst({
        where: { userId: session.userId, projectId: seedProject.id },
      });
      previousStatus = existing?.status ?? "not_started";

      if (existing) {
        saved = await prisma.userProject.update({
          where: { id: existing.id },
          data: {
            status: input.status,
            githubUrl: input.githubUrl ?? existing.githubUrl,
            notes: input.notes ?? existing.notes,
            startedAt:
              input.status !== "not_started"
                ? existing.startedAt ?? new Date()
                : existing.startedAt,
            completedAt:
              input.status === "completed" ? existing.completedAt ?? new Date() : null,
          },
        });
      } else {
        saved = await prisma.userProject.create({
          data: {
            userId: session.userId,
            projectId: seedProject.id,
            status: input.status,
            githubUrl: input.githubUrl ?? null,
            notes: input.notes ?? null,
            startedAt: input.status !== "not_started" ? new Date() : null,
            completedAt: input.status === "completed" ? new Date() : null,
          },
        });
      }
    } else if (existingByUserProjectId) {
      previousStatus = existingByUserProjectId.status;
      saved = await prisma.userProject.update({
        where: { id: existingByUserProjectId.id },
        data: {
          status: input.status,
          githubUrl: input.githubUrl ?? existingByUserProjectId.githubUrl,
          notes: input.notes ?? existingByUserProjectId.notes,
          completedAt:
            input.status === "completed"
              ? existingByUserProjectId.completedAt ?? new Date()
              : null,
        },
      });
    } else if (input.customProject) {
      const existingCustom = await prisma.userProject.findFirst({
        where: { userId: session.userId, projectId: null },
      });
      // Create new tracked custom UserProject
      const matchesTitle =
        existingCustom &&
        (existingCustom.customJson as { title?: string } | null)?.title ===
          input.customProject.title;
      if (matchesTitle && existingCustom) {
        previousStatus = existingCustom.status;
        saved = await prisma.userProject.update({
          where: { id: existingCustom.id },
          data: {
            status: input.status,
            githubUrl: input.githubUrl ?? existingCustom.githubUrl,
            notes: input.notes ?? existingCustom.notes,
            completedAt: input.status === "completed" ? new Date() : null,
          },
        });
      } else {
        saved = await prisma.userProject.create({
          data: {
            userId: session.userId,
            customJson: input.customProject as Prisma.InputJsonValue,
            status: input.status,
            githubUrl: input.githubUrl ?? null,
            notes: input.notes ?? null,
            startedAt: input.status !== "not_started" ? new Date() : null,
            completedAt: input.status === "completed" ? new Date() : null,
          },
        });
      }
    } else {
      return apiError("NOT_FOUND", "Project not found.", 404);
    }

    // Award XP + capped skill bump (+5 up to 85) when newly completed
    let unlockedBadges: { code: string; name: string }[] = [];
    if (previousStatus !== "completed" && input.status === "completed") {
      const practicedSkills: string[] = seedProject
        ? (seedProject.skills as string[])
        : input.customProject?.skillsPracticed ?? [];

      if (practicedSkills.length > 0) {
        const dbSkills = await prisma.skill.findMany({
          where: { name: { in: practicedSkills } },
        });
        for (const sk of dbSkills) {
          const existingUs = await prisma.userSkill.findUnique({
            where: {
              userId_skillId: { userId: session.userId, skillId: sk.id },
            },
          });
          const nextScore = Math.min(85, (existingUs?.finalScore ?? 25) + 5);
          await prisma.userSkill.upsert({
            where: {
              userId_skillId: { userId: session.userId, skillId: sk.id },
            },
            update: { finalScore: nextScore },
            create: {
              userId: session.userId,
              skillId: sk.id,
              selfLevel: 1,
              finalScore: nextScore,
            },
          });
        }
      }

      await Promise.all([
        prisma.activity.create({
          data: {
            userId: session.userId,
            type: "project_done",
            meta: {
              title: seedProject?.title ?? input.customProject?.title ?? "Project",
            } as Prisma.InputJsonValue,
          },
        }),
        prisma.user.update({
          where: { id: session.userId },
          data: { xp: { increment: 75 } },
        }),
      ]);

      unlockedBadges = await syncUserBadges(session.userId);
    }

    return NextResponse.json({
      userProject: saved,
      unlockedBadges,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
