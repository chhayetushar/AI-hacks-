"use client";

import * as React from "react";
import { motion } from "framer-motion";
import {
  Map,
  Sparkles,
  CalendarPlus,
  Printer,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Circle,
  BookOpen,
  Code2,
  Hammer,
  RotateCcw,
  ExternalLink,
  AlertTriangle,
  ArrowUp,
  ArrowDown,
  SkipForward,
  History,
  Trophy,
  Zap,
  Clock,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress, Skeleton } from "@/components/ui/progress";
import { Dialog } from "@/components/ui/dialog";
import { OfflineModeBadge } from "@/components/ai/explainability";
import { useToast } from "@/components/ui/toast";
import { getResourceHref, type CuratedResource } from "@/lib/resources";
import { cn } from "@/lib/utils";

interface TaskItem {
  id: string;
  weekNumber: number;
  orderIndex: number;
  title: string;
  description: string;
  type: "learn" | "practice" | "build" | "review";
  estimatedHours: number;
  resources: CuratedResource[];
  done: boolean;
  hoursSpent: number | null;
  skipped: boolean;
  skipReason: string | null;
  skill?: { name: string } | null;
}

interface RoadmapData {
  id: string;
  version: number;
  active: boolean;
  title: string;
  hoursPerWeek: number;
  weeks: number;
  changesExplanation: string | null;
  role: { id: string; name: string; slug: string };
  data: {
    summary?: string;
    totalHours?: number;
    deferredSkills?: string[];
    phases?: {
      name: string;
      weekStart: number;
      weekEnd: number;
      goal: string;
      weeks: {
        weekNumber: number;
        focus: string;
        hoursBudget: number;
        milestone: string;
      }[];
    }[];
  };
  tasks: TaskItem[];
}

interface VersionSummary {
  id: string;
  version: number;
  active: boolean;
  title: string;
  roleName: string;
  weeks: number;
  hoursPerWeek: number;
  tasksDone: number;
  tasksTotal: number;
}

const TASK_TYPE_ICON = {
  learn: BookOpen,
  practice: Code2,
  build: Hammer,
  review: RotateCcw,
};

export default function RoadmapPage() {
  const { toast } = useToast();

  const [loading, setLoading] = React.useState(true);
  const [generating, setGenerating] = React.useState(false);
  const [adapting, setAdapting] = React.useState(false);
  const [genStage, setGenStage] = React.useState("Aligning skill prerequisites…");
  const [source, setSource] = React.useState<"ai" | "cache" | "fallback">("ai");

  const [roadmap, setRoadmap] = React.useState<RoadmapData | null>(null);
  const [isReadOnly, setIsReadOnly] = React.useState(false);
  const [versions, setVersions] = React.useState<VersionSummary[]>([]);
  const [roles, setRoles] = React.useState<{ id: string; name: string }[]>([]);
  const [roleId, setRoleId] = React.useState("");
  const [hoursPerWeek, setHoursPerWeek] = React.useState(10);
  const [timelineWeeks, setTimelineWeeks] = React.useState(12);

  const [realityCheck, setRealityCheck] = React.useState<{
    feasible: boolean;
    warningMessage: string | null;
    recommendedWeeks: number;
  } | null>(null);
  const [peerBenchmark, setPeerBenchmark] = React.useState<{
    typicalWeeks: number;
    note: string;
  } | null>(null);
  const [adaptationTrigger, setAdaptationTrigger] = React.useState<{
    shouldAdapt: boolean;
    reasons: string[];
    mode: string;
  } | null>(null);

  const [openWeeks, setOpenWeeks] = React.useState<Record<number, boolean>>({
    1: true,
    2: true,
    4: true,
  });
  const [skipTaskModal, setSkipTaskModal] = React.useState<TaskItem | null>(null);
  const [skipReason, setSkipReason] = React.useState("");
  const [showBuilder, setShowBuilder] = React.useState(false);

  const applyPayload = React.useCallback((data: Record<string, unknown>) => {
    setRoadmap((data.roadmap as RoadmapData | null) ?? null);
    setIsReadOnly(Boolean(data.isReadOnlyVersion));
    setVersions((data.versions as VersionSummary[]) ?? []);
    setRoles((data.roles as { id: string; name: string }[]) ?? []);
    setRealityCheck((data.realityCheck as typeof realityCheck) ?? null);
    setPeerBenchmark((data.peerBenchmark as typeof peerBenchmark) ?? null);
    setAdaptationTrigger((data.adaptationTrigger as typeof adaptationTrigger) ?? null);
    const defaults = data.defaults as
      | { roleId: string; hoursPerWeek: number; timelineWeeks: number }
      | undefined;
    if (defaults) {
      setRoleId((prev) => prev || defaults.roleId);
      setHoursPerWeek(defaults.hoursPerWeek);
      setTimelineWeeks(defaults.timelineWeeks);
    }
    if (!data.roadmap) setShowBuilder(true);
  }, []);

  React.useEffect(() => {
    let active = true;
    fetch("/api/roadmap/active")
      .then((r) => r.json())
      .then((data) => {
        if (active) applyPayload(data);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyPayload]);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setGenerating(true);
    setGenStage("Checking prerequisite order & study budget…");
    const timer1 = setTimeout(
      () => setGenStage("Scheduling weekly phases & curated free resources…"),
      1400
    );
    const timer2 = setTimeout(
      () => setGenStage("Verifying hours-per-week constraints & capstone…"),
      2800
    );
    try {
      const res = await fetch("/api/roadmap/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleId, hoursPerWeek, timelineWeeks, refresh: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({
          type: "error",
          title: "Generation failed",
          description: data?.error?.message ?? "Please retry.",
        });
        return;
      }
      applyPayload(data);
      setSource(data.source ?? "ai");
      setShowBuilder(false);
      setOpenWeeks({ 1: true, 2: true });
      toast({
        type: "success",
        title: "Roadmap generated!",
        description: `${timelineWeeks} weeks balanced at ${hoursPerWeek}h/week.`,
      });
    } finally {
      clearTimeout(timer1);
      clearTimeout(timer2);
      setGenerating(false);
    }
  }

  async function handleAdapt(paceMode: "ahead" | "behind" | "rebalance") {
    setAdapting(true);
    try {
      const res = await fetch("/api/roadmap/adapt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paceMode }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({
          type: "error",
          title: "Could not adapt roadmap",
          description: data?.error?.message ?? "Retry in a moment.",
        });
        return;
      }
      applyPayload(data);
      setSource(data.source ?? "ai");
      toast({
        type: "success",
        title: `Adapted to v${data.roadmap?.version ?? ""}!`,
        description: data.changesExplanation ?? "Remaining weeks rebalanced.",
      });
    } finally {
      setAdapting(false);
    }
  }

  async function loadVersion(versionId: string) {
    const res = await fetch(`/api/roadmap/active?versionId=${encodeURIComponent(versionId)}`);
    const data = await res.json();
    applyPayload(data);
  }

  async function patchTask(
    taskId: string,
    payload: {
      done?: boolean;
      hoursSpent?: number;
      skipped?: boolean;
      skipReason?: string;
      moveDirection?: "up" | "down";
    }
  ) {
    const res = await fetch(`/api/roadmap/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ type: "error", title: data?.error?.message ?? "Update failed" });
      return;
    }

    if (payload.moveDirection) {
      const activeRes = await fetch("/api/roadmap/active");
      const activeData = await activeRes.json();
      applyPayload(activeData);
      return;
    }

    if (data.task && roadmap) {
      setRoadmap({
        ...roadmap,
        tasks: roadmap.tasks.map((t) => (t.id === taskId ? data.task : t)),
      });
    }
    if (Array.isArray(data.unlockedBadges) && data.unlockedBadges.length > 0) {
      for (const b of data.unlockedBadges) {
        toast({
          type: "success",
          title: `Badge unlocked: ${b.name}`,
          description: "+XP earned!",
        });
      }
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const tasks = roadmap?.tasks ?? [];
  const totalTasks = tasks.filter((t) => !t.skipped).length;
  const doneTasks = tasks.filter((t) => t.done).length;
  const overallPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  const phases = roadmap?.data?.phases ?? [];
  const deferredSkills = roadmap?.data?.deferredSkills ?? [];

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Learning Roadmap</h1>
            <OfflineModeBadge show={source === "fallback"} />
            {roadmap && (
              <Badge variant="outline">v{roadmap.version}</Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Prerequisite-ordered, time-budgeted weekly plan that adapts as you progress.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowBuilder((v) => !v)}
          >
            <Map className="h-4 w-4" />
            <span>{showBuilder ? "Hide Generator" : "New / Customize Plan"}</span>
          </Button>
          {roadmap && (
            <>
              <a href="/api/roadmap/export.ics">
                <Button variant="outline" size="sm">
                  <CalendarPlus className="h-4 w-4" />
                  <span className="hidden sm:inline">Add to calendar</span>
                </Button>
              </a>
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.print()}
              >
                <Printer className="h-4 w-4" />
                <span className="hidden sm:inline">Print / PDF</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Confirm & Generate Panel */}
      {showBuilder && (
        <Card className="no-print border-[var(--primary)]/30">
          <CardHeader>
            <CardTitle>Configure & Generate Roadmap</CardTitle>
            <CardDescription>
              Confirm your target role, weekly hours, and timeline. Hard-capped so weekly tasks never exceed your hours budget.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleGenerate} className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium">Target Role</label>
                <Select value={roleId} onChange={(e) => setRoleId(e.target.value)}>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">
                  Hours / Week ({hoursPerWeek}h)
                </label>
                <Input
                  type="number"
                  min={2}
                  max={40}
                  value={hoursPerWeek}
                  onChange={(e) => setHoursPerWeek(Number(e.target.value) || 10)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">
                  Timeline (Weeks)
                </label>
                <Input
                  type="number"
                  min={2}
                  max={52}
                  value={timelineWeeks}
                  onChange={(e) => setTimelineWeeks(Number(e.target.value) || 12)}
                />
              </div>

              <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="space-y-1 text-xs text-[var(--muted-foreground)]">
                  {peerBenchmark && <p>{peerBenchmark.note}</p>}
                  {realityCheck && !realityCheck.feasible && realityCheck.warningMessage && (
                    <p className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {realityCheck.warningMessage}
                    </p>
                  )}
                </div>

                <Button type="submit" disabled={generating || !roleId}>
                  {generating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  <span>{generating ? genStage : "Generate Roadmap"}</span>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {roadmap && (
        <>
          {/* Adaptation Banner + Pace Controls */}
          <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold">{roadmap.title}</h2>
                <Badge variant="secondary">
                  {roadmap.hoursPerWeek}h/wk × {roadmap.weeks} wks
                </Badge>
                <Badge variant="success">
                  {doneTasks}/{totalTasks} tasks ({overallPct}%)
                </Badge>
              </div>
              {roadmap.data?.summary && (
                <p className="text-xs text-[var(--muted-foreground)]">
                  {roadmap.data.summary}
                </p>
              )}
              {roadmap.changesExplanation && (
                <p className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-[var(--accent-foreground)]">
                  <Zap className="h-3.5 w-3.5 shrink-0" />
                  Adapted: {roadmap.changesExplanation}
                </p>
              )}
              {adaptationTrigger?.shouldAdapt && !isReadOnly && (
                <p className="mt-1 flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Adaptation suggested: {adaptationTrigger.reasons.join("; ")}.
                </p>
              )}
            </div>

            {!isReadOnly && (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={adapting}
                  onClick={() => handleAdapt("ahead")}
                >
                  I&apos;m ahead
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={adapting}
                  onClick={() => handleAdapt("behind")}
                >
                  I need more time
                </Button>
                <Button
                  size="sm"
                  disabled={adapting}
                  onClick={() => handleAdapt("rebalance")}
                >
                  {adapting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Adapt my plan</span>
                </Button>
              </div>
            )}
          </div>

          {deferredSkills.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
              <div>
                <strong>Deferred to stay within your {roadmap.hoursPerWeek * roadmap.weeks}h budget:</strong>{" "}
                {deferredSkills.join(", ")}. Extend your timeline or raise weekly hours anytime to pull them back in.
              </div>
            </div>
          )}

          {/* Version History Switcher */}
          {versions.length > 1 && (
            <div className="no-print flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 font-medium text-[var(--muted-foreground)]">
                <History className="h-3.5 w-3.5" />
                Versions:
              </span>
              {versions.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => loadVersion(v.id)}
                  className={cn(
                    "rounded-full border px-3 py-1 font-medium cursor-pointer",
                    roadmap.id === v.id
                      ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]"
                      : "border-[var(--border)] bg-[var(--card)] hover:bg-[var(--muted)]"
                  )}
                >
                  v{v.version} {v.active ? "(Active)" : "(Read-only)"} • {v.tasksDone}/{v.tasksTotal}
                </button>
              ))}
            </div>
          )}

          {/* Gantt-style Phase Overview Bar */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Phase Timeline Overview</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {phases.map((phase) => {
                const phaseTasks = tasks.filter(
                  (t) =>
                    !t.skipped &&
                    t.weekNumber >= phase.weekStart &&
                    t.weekNumber <= phase.weekEnd
                );
                const phaseDone = phaseTasks.filter((t) => t.done).length;
                const phasePct =
                  phaseTasks.length > 0
                    ? Math.round((phaseDone / phaseTasks.length) * 100)
                    : 0;
                return (
                  <div
                    key={`${phase.name}-${phase.weekStart}`}
                    className="rounded-xl border border-[var(--border)] bg-[var(--muted)]/40 p-3.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <Badge variant="outline">
                        Weeks {phase.weekStart}–{phase.weekEnd}
                      </Badge>
                      <span className="font-semibold text-[var(--primary)]">
                        {phasePct}%
                      </span>
                    </div>
                    <h4 className="mt-2 text-sm font-semibold">{phase.name}</h4>
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--muted-foreground)]">
                      {phase.goal}
                    </p>
                    <Progress value={phasePct} className="mt-3 h-2" />
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {/* Collapsible Weekly Accordions */}
          <div className="space-y-3">
            {Array.from({ length: roadmap.weeks }, (_, idx) => idx + 1).map(
              (weekNum) => {
                const weekTasks = tasks.filter((t) => t.weekNumber === weekNum);
                const activeWeekTasks = weekTasks.filter((t) => !t.skipped);
                const doneCount = activeWeekTasks.filter((t) => t.done).length;
                const allWeekDone =
                  activeWeekTasks.length > 0 && doneCount === activeWeekTasks.length;
                const weekMeta = phases
                  .flatMap((p) => p.weeks ?? [])
                  .find((w) => w?.weekNumber === weekNum);
                const plannedHours = weekTasks.reduce(
                  (sum, t) => sum + (t.skipped ? 0 : t.estimatedHours),
                  0
                );
                const isOpen = Boolean(openWeeks[weekNum]);

                return (
                  <Card
                    key={weekNum}
                    className={cn(
                      allWeekDone && "border-emerald-500/40 bg-emerald-500/[0.03]"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setOpenWeeks((prev) => ({
                          ...prev,
                          [weekNum]: !prev[weekNum],
                        }))
                      }
                      className="flex w-full items-center justify-between gap-3 p-4 text-left cursor-pointer sm:px-6"
                    >
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Badge variant={allWeekDone ? "success" : "primary"}>
                          Week {weekNum}
                        </Badge>
                        <span className="font-semibold">
                          {weekMeta?.focus ?? `Week ${weekNum} Study Plan`}
                        </span>
                        <span className="text-xs text-[var(--muted-foreground)]">
                          {doneCount}/{activeWeekTasks.length} tasks •{" "}
                          {Math.round(plannedHours * 10) / 10}h / {roadmap.hoursPerWeek}h budget
                        </span>
                      </div>
                      {isOpen ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
                      )}
                    </button>

                    {isOpen && (
                      <CardContent className="space-y-3 border-t border-[var(--border)] pt-4">
                        {weekTasks.map((task, tIdx) => {
                          const Icon = TASK_TYPE_ICON[task.type] ?? BookOpen;
                          return (
                            <div
                              key={task.id}
                              className={cn(
                                "rounded-xl border border-[var(--border)] p-3.5 transition-colors",
                                task.done && "bg-emerald-500/5 border-emerald-500/30",
                                task.skipped && "opacity-55"
                              )}
                            >
                              <div className="flex items-start gap-3">
                                <button
                                  type="button"
                                  disabled={isReadOnly || task.skipped}
                                  onClick={() =>
                                    patchTask(task.id, { done: !task.done })
                                  }
                                  className="mt-0.5 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                                  aria-label={`Mark ${task.title} ${task.done ? "incomplete" : "complete"}`}
                                >
                                  {task.done ? (
                                    <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                                  ) : (
                                    <Circle className="h-5 w-5 text-[var(--muted-foreground)]" />
                                  )}
                                </button>

                                <div className="min-w-0 flex-1 space-y-1.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span
                                        className={cn(
                                          "text-sm font-semibold",
                                          task.done && "line-through text-[var(--muted-foreground)]"
                                        )}
                                      >
                                        {task.title}
                                      </span>
                                      <Badge variant="outline" className="capitalize">
                                        <Icon className="h-3 w-3" />
                                        {task.type}
                                      </Badge>
                                      {task.skill && (
                                        <Badge variant="default">{task.skill.name}</Badge>
                                      )}
                                      <span className="inline-flex items-center gap-1 text-xs text-[var(--muted-foreground)]">
                                        <Clock className="h-3 w-3" />
                                        {task.estimatedHours}h
                                      </span>
                                    </div>

                                    {!isReadOnly && (
                                      <div className="no-print flex items-center gap-1">
                                        <button
                                          type="button"
                                          disabled={tIdx === 0}
                                          onClick={() =>
                                            patchTask(task.id, { moveDirection: "up" })
                                          }
                                          className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)] disabled:opacity-30"
                                          aria-label="Move task up"
                                        >
                                          <ArrowUp className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={tIdx === weekTasks.length - 1}
                                          onClick={() =>
                                            patchTask(task.id, { moveDirection: "down" })
                                          }
                                          className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)] disabled:opacity-30"
                                          aria-label="Move task down"
                                        >
                                          <ArrowDown className="h-3.5 w-3.5" />
                                        </button>
                                        {!task.skipped && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setSkipTaskModal(task);
                                              setSkipReason("");
                                            }}
                                            className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
                                            aria-label="Skip task"
                                            title="Skip task with reason"
                                          >
                                            <SkipForward className="h-3.5 w-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  {task.description && (
                                    <p className="text-xs text-[var(--muted-foreground)]">
                                      {task.description}
                                    </p>
                                  )}

                                  {task.skipped && (
                                    <p className="text-xs italic text-amber-600 dark:text-amber-400">
                                      Skipped: {task.skipReason || "Already familiar"}
                                    </p>
                                  )}

                                  {Array.isArray(task.resources) &&
                                    task.resources.length > 0 && (
                                      <div className="flex flex-wrap gap-1.5 pt-1">
                                        {task.resources.map((res, rIdx) => (
                                          <a
                                            key={rIdx}
                                            href={getResourceHref(res)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--muted)]/50 px-2.5 py-1 text-xs font-medium text-[var(--primary)] hover:bg-[var(--accent)]"
                                          >
                                            <span>{res.title}</span>
                                            <ExternalLink className="h-3 w-3" />
                                          </a>
                                        ))}
                                      </div>
                                    )}
                                </div>
                              </div>
                            </div>
                          );
                        })}

                        {/* Week Milestone Celebration Card */}
                        {weekMeta?.milestone && (
                          <motion.div
                            initial={false}
                            animate={allWeekDone ? { scale: [1, 1.02, 1] } : {}}
                            transition={{ duration: 0.4 }}
                            className={cn(
                              "flex items-center justify-between gap-3 rounded-xl border p-3.5",
                              allWeekDone
                                ? "border-emerald-500/40 bg-emerald-500/15"
                                : "border-dashed border-[var(--border)] bg-[var(--muted)]/30"
                            )}
                          >
                            <div className="flex items-center gap-2.5">
                              <Trophy
                                className={cn(
                                  "h-5 w-5 shrink-0",
                                  allWeekDone
                                    ? "text-emerald-500"
                                    : "text-[var(--muted-foreground)]"
                                )}
                              />
                              <div>
                                <p className="text-xs font-semibold">
                                  Week {weekNum} Milestone
                                </p>
                                <p className="text-xs text-[var(--muted-foreground)]">
                                  {weekMeta.milestone}
                                </p>
                              </div>
                            </div>
                            {allWeekDone && (
                              <Badge variant="success">Completed!</Badge>
                            )}
                          </motion.div>
                        )}
                      </CardContent>
                    )}
                  </Card>
                );
              }
            )}
          </div>
        </>
      )}

      {/* Skip Task Modal */}
      <Dialog
        open={Boolean(skipTaskModal)}
        onOpenChange={(open) => !open && setSkipTaskModal(null)}
      >
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Skip Roadmap Task</h3>
          <p className="text-sm text-[var(--muted-foreground)]">
            Why are you skipping <strong>{skipTaskModal?.title}</strong>? (Helps AI adaptation balance your plan.)
          </p>
          <Input
            value={skipReason}
            onChange={(e) => setSkipReason(e.target.value)}
            placeholder="e.g. Already completed this topic in coursework"
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setSkipTaskModal(null)}>
              Cancel
            </Button>
            <Button
              onClick={async () => {
                if (!skipTaskModal) return;
                await patchTask(skipTaskModal.id, {
                  skipped: true,
                  done: false,
                  skipReason: skipReason || "Already familiar",
                });
                setSkipTaskModal(null);
              }}
            >
              Confirm Skip
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
