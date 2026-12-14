import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { computeSkillGaps } from "@/lib/core/gaps";
import {
  estimatePeerBenchmark,
  evaluateAdaptationTriggers,
  evaluateStudyRealityCheck,
  type GeneratedRoadmapSpec,
} from "@/lib/core/roadmap";
import { loadUserRoleGapInputs } from "@/lib/gap-service";

export async function persistRoadmapFromSpec(params: {
  userId: string;
  roleId: string;
  hoursPerWeek: number;
  weeks: number;
  spec: GeneratedRoadmapSpec;
  changesExplanation?: string;
  completedTitles?: Set<string>;
  preservedDoneTasks?: {
    weekNumber: number;
    orderIndex: number;
    title: string;
    description: string;
    type: string;
    skillId: string | null;
    estimatedHours: number;
    resources: Prisma.InputJsonValue;
    doneAt: Date | null;
    hoursSpent: number | null;
  }[];
}) {
  const {
    userId,
    roleId,
    hoursPerWeek,
    weeks,
    spec,
    changesExplanation,
    completedTitles,
    preservedDoneTasks,
  } = params;

  return prisma.$transaction(async (tx) => {
    const [allSkills, prevMax] = await Promise.all([
      tx.skill.findMany({
        where: { OR: [{ createdByUserId: null }, { createdByUserId: userId }] },
        select: { id: true, name: true, slug: true },
      }),
      tx.roadmap.aggregate({
        where: { userId },
        _max: { version: true },
      }),
    ]);

    const skillIdByKey = new Map<string, string>();
    for (const s of allSkills) {
      skillIdByKey.set(s.slug.toLowerCase(), s.id);
      skillIdByKey.set(s.name.toLowerCase(), s.id);
    }

    const nextVersion = (prevMax._max.version ?? 0) + 1;

    const roadmapDataMeta = {
      title: spec.title,
      summary: spec.summary,
      totalHours: spec.totalHours,
      deferredSkills: spec.deferredSkills ?? [],
      phases: spec.phases.map((p) => ({
        name: p.name,
        weekStart: p.weekStart,
        weekEnd: p.weekEnd,
        goal: p.goal,
        weeks: p.weeks.map((w) => ({
          weekNumber: w.weekNumber,
          focus: w.focus,
          hoursBudget: w.hoursBudget,
          milestone: w.milestone,
        })),
      })),
    };

    await tx.roadmap.updateMany({
      where: { userId, active: true },
      data: { active: false },
    });

    const created = await tx.roadmap.create({
      data: {
        userId,
        roleId,
        version: nextVersion,
        active: true,
        title: spec.title,
        hoursPerWeek,
        weeks,
        changesExplanation: changesExplanation ?? null,
        data: roadmapDataMeta as Prisma.InputJsonValue,
      },
    });

    const preservedWeeks = new Set(
      (preservedDoneTasks ?? []).map((t) => t.weekNumber)
    );
    const taskRecords: Prisma.RoadmapTaskCreateManyInput[] = [];

    const maxPreservedOrderByWeek = new Map<number, number>();
    for (const pt of preservedDoneTasks ?? []) {
      const nextIdx = (maxPreservedOrderByWeek.get(pt.weekNumber) ?? -1) + 1;
      maxPreservedOrderByWeek.set(pt.weekNumber, nextIdx);
      taskRecords.push({
        roadmapId: created.id,
        weekNumber: pt.weekNumber,
        orderIndex: nextIdx,
        title: pt.title,
        description: pt.description,
        type: pt.type,
        skillId: pt.skillId,
        estimatedHours: pt.estimatedHours,
        resources: pt.resources,
        done: true,
        xpAwarded: true,
        doneAt: pt.doneAt ?? new Date(),
        hoursSpent: pt.hoursSpent ?? pt.estimatedHours,
      });
    }

    for (const phase of spec.phases) {
      for (const week of phase.weeks) {
        if (preservedWeeks.has(week.weekNumber)) {
          let nextOrder = (maxPreservedOrderByWeek.get(week.weekNumber) ?? -1) + 1;
          const existingDoneHours = (preservedDoneTasks ?? [])
            .filter((t) => t.weekNumber === week.weekNumber)
            .reduce((s, t) => s + t.estimatedHours, 0);
          let budgetUsed = existingDoneHours;
          week.tasks.forEach((task) => {
            const alreadyDone = completedTitles?.has(task.title.toLowerCase()) ?? false;
            if (alreadyDone) return;
            if (budgetUsed + task.estimatedHours > hoursPerWeek) return;
            budgetUsed += task.estimatedHours;
            const key = task.skill.trim().toLowerCase();
            const skillId = skillIdByKey.get(key) ?? null;
            taskRecords.push({
              roadmapId: created.id,
              weekNumber: week.weekNumber,
              orderIndex: nextOrder++,
              title: task.title,
              description: task.description,
              type: task.type,
              skillId,
              estimatedHours: task.estimatedHours,
              resources: task.resources as unknown as Prisma.InputJsonValue,
              done: false,
              xpAwarded: false,
              doneAt: null,
              hoursSpent: null,
            });
          });
          continue;
        }

        week.tasks.forEach((task, idx) => {
          const key = task.skill.trim().toLowerCase();
          const skillId = skillIdByKey.get(key) ?? null;
          const alreadyDone = completedTitles?.has(task.title.toLowerCase()) ?? false;
          taskRecords.push({
            roadmapId: created.id,
            weekNumber: week.weekNumber,
            orderIndex: idx,
            title: task.title,
            description: task.description,
            type: task.type,
            skillId,
            estimatedHours: task.estimatedHours,
            resources: task.resources as unknown as Prisma.InputJsonValue,
            done: alreadyDone,
            xpAwarded: alreadyDone,
            doneAt: alreadyDone ? new Date() : null,
            hoursSpent: alreadyDone ? task.estimatedHours : null,
          });
        });
      }
    }

    if (taskRecords.length > 0) {
      await tx.roadmapTask.createMany({ data: taskRecords });
    }

    return tx.roadmap.findUnique({
      where: { id: created.id },
      include: {
        role: true,
        tasks: {
          include: { skill: true },
          orderBy: [{ weekNumber: "asc" }, { orderIndex: "asc" }],
        },
      },
    });
  });
}

export async function getActiveRoadmapPayload(userId: string, versionId?: string | null) {
  const [versions, inputs] = await Promise.all([
    prisma.roadmap.findMany({
      where: { userId },
      include: {
        role: { select: { id: true, name: true, slug: true } },
        tasks: {
          include: { skill: { select: { id: true, name: true, slug: true } } },
          orderBy: [{ weekNumber: "asc" }, { orderIndex: "asc" }],
        },
      },
      orderBy: { version: "desc" },
    }),
    loadUserRoleGapInputs(userId),
  ]);

  const activeRoadmap = versions.find((v) => v.active) ?? versions[0] ?? null;
  const selectedRoadmap = versionId
    ? versions.find((v) => v.id === versionId) ?? activeRoadmap
    : activeRoadmap;

  const targetRole = inputs.targetRole;
  const computedGaps = targetRole
    ? computeSkillGaps(inputs.toRequirements(targetRole), inputs.skillCoverage)
    : { readinessScore: 0, gaps: [], existingSkills: [], mainGapSummary: "" };

  const hoursPerWeek =
    selectedRoadmap?.hoursPerWeek ?? inputs.profile?.hoursPerWeek ?? 10;
  const timelineWeeks =
    selectedRoadmap?.weeks ?? inputs.profile?.timelineWeeks ?? 12;

  const realityCheck = evaluateStudyRealityCheck({
    gaps: computedGaps.gaps,
    hoursPerWeek,
    timelineWeeks,
  });

  const peerBenchmark = estimatePeerBenchmark({
    readinessScore: computedGaps.readinessScore,
    hoursPerWeek,
  });

  let adaptationTrigger = {
    shouldAdapt: false,
    reasons: [] as string[],
    mode: "none" as "ahead" | "behind" | "recalibrated" | "none",
  };

  if (activeRoadmap) {
    const msSince = Date.now() - activeRoadmap.createdAt.getTime();
    const currentWeekNumber = Math.max(
      1,
      Math.min(activeRoadmap.weeks, Math.ceil(msSince / (7 * 24 * 60 * 60 * 1000)))
    );
    const staleFlags = (inputs.profile?.staleFlags as Record<string, boolean> | null) ?? {};
    adaptationTrigger = evaluateAdaptationTriggers({
      tasks: activeRoadmap.tasks,
      currentWeekNumber,
      profileStale: Boolean(staleFlags.roadmap),
    });
  }

  return {
    roadmap: selectedRoadmap,
    isReadOnlyVersion: Boolean(
      selectedRoadmap && activeRoadmap && selectedRoadmap.id !== activeRoadmap.id
    ),
    versions: versions.map((v) => ({
      id: v.id,
      version: v.version,
      active: v.active,
      title: v.title,
      roleName: v.role.name,
      weeks: v.weeks,
      hoursPerWeek: v.hoursPerWeek,
      changesExplanation: v.changesExplanation,
      createdAt: v.createdAt,
      tasksDone: v.tasks.filter((t) => t.done).length,
      tasksTotal: v.tasks.length,
    })),
    defaults: {
      roleId: targetRole?.id ?? "",
      roleName: targetRole?.name ?? "AI/ML Engineer",
      hoursPerWeek: inputs.profile?.hoursPerWeek ?? 10,
      timelineWeeks: inputs.profile?.timelineWeeks ?? 12,
    },
    roles: inputs.roles.map((r) => ({ id: r.id, name: r.name, slug: r.slug })),
    realityCheck,
    peerBenchmark,
    adaptationTrigger,
  };
}
