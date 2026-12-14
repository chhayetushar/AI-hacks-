"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Flame,
  Clock,
  TrendingUp,
  Award,
  Sparkles,
  ArrowRight,
  Compass,
  ClipboardCheck,
  Target,
  Map,
  FolderKanban,
  Briefcase,
  AlertTriangle,
  RefreshCw,
  Loader2,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress, Skeleton } from "@/components/ui/progress";
import { ScoreRing } from "@/components/charts/fit-ring";
import {
  ReadinessTrendLineChart,
  SkillsRadarChart,
  WeeklyCompletionBarChart,
} from "@/components/charts/skill-charts";
import { StudyHeatmap, type StudyHeatmapDayItem } from "@/components/charts/study-heatmap";
import { OfflineModeBadge } from "@/components/ai/explainability";
import { FocusTimer } from "@/components/timer/focus-timer";
import { useToast } from "@/components/ui/toast";
import {
  dashboardKeys,
  roadmapKeys,
  studySessionKeys,
} from "@/lib/query-keys";
import { cn } from "@/lib/utils";

interface DashboardPayload {
  user: { id: string; name: string; xp: number; isDemo: boolean };
  targetRole: { id: string; name: string; slug: string } | null;
  readinessScore: number;
  nextStepTask: {
    id: string;
    weekNumber: number;
    title: string;
    description: string;
    estimatedHours: number;
    type: string;
    skill?: { name: string } | null;
  } | null;
  stats: {
    roadmapProgressPct: number;
    tasksDone: number;
    tasksTotal: number;
    thisWeekDone: number;
    thisWeekPlanned: number;
    currentWeek: number;
    streakDays: number;
    checkedInToday: boolean;
    hoursLogged: number;
    hoursPlanned: number;
    skillsImproved: number;
    projectsCompleted: number;
  };
  charts: {
    weeklyCompletion: { week: string; planned: number; done: number }[];
    readinessTrend: { label: string; readiness: number }[];
    skillsRadar: { skill: string; baseline: number; current: number; target: number }[];
  };
  milestones: {
    weekNumber: number;
    phase: string;
    milestone: string;
    completed: boolean;
  }[];
  studyHeatmap?: {
    days: StudyHeatmapDayItem[];
    totalActivities: number;
    activeDays: number;
  };
  badges: {
    id: string;
    code: string;
    name: string;
    description: string;
    earned: boolean;
  }[];
  adaptationTrigger: {
    shouldAdapt: boolean;
    reasons: string[];
    mode: string;
  };
}

interface WeeklyInsight {
  headline: string;
  summary: string;
  focusNext: string;
}

export default function DashboardPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [hoursInput, setHoursInput] = React.useState("");
  const [completingTask, setCompletingTask] = React.useState(false);
  const [checkingIn, setCheckingIn] = React.useState(false);
  const [adapting, setAdapting] = React.useState(false);

  const dashboardQuery = useQuery<DashboardPayload>({
    queryKey: dashboardKeys.detail,
    queryFn: async () => {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await fetch(`/api/dashboard?tzOffset=${tzOffset}`);
      if (!res.ok) {
        throw new Error("Could not load dashboard metrics.");
      }
      return (await res.json()) as DashboardPayload;
    },
  });

  const insightQuery = useQuery<{
    insight: WeeklyInsight;
    source?: "ai" | "cache" | "fallback";
  } | null>({
    queryKey: dashboardKeys.insight,
    queryFn: async () => {
      const res = await fetch("/api/insights/weekly", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) return null;
      return (await res.json()) as {
        insight: WeeklyInsight;
        source?: "ai" | "cache" | "fallback";
      };
    },
  });

  const data = dashboardQuery.data ?? null;
  const loading = dashboardQuery.isLoading;
  const insight = insightQuery.data?.insight ?? null;
  const insightSource = insightQuery.data?.source ?? "ai";

  const reloadDashboard = React.useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      queryClient.invalidateQueries({ queryKey: roadmapKeys.all }),
      queryClient.invalidateQueries({ queryKey: studySessionKeys.all }),
    ]);
    router.refresh();
  }, [queryClient, router]);

  async function handleCompleteNextTask() {
    if (!data?.nextStepTask) return;
    setCompletingTask(true);
    try {
      const parsedHours = Number(hoursInput);
      const res = await fetch(`/api/roadmap/tasks/${data.nextStepTask.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          done: true,
          hoursSpent:
            !Number.isNaN(parsedHours) && parsedHours > 0
              ? parsedHours
              : data.nextStepTask.estimatedHours,
        }),
      });
      if (res.ok) {
        const result = await res.json();
        setHoursInput("");
        await reloadDashboard();
        toast({
          type: "success",
          title: "Task completed! (+15 XP)",
          description: "Dashboard charts and progress updated.",
        });
        if (Array.isArray(result.unlockedBadges)) {
          for (const b of result.unlockedBadges) {
            toast({ type: "success", title: `Badge unlocked: ${b.name}` });
          }
        }
      }
    } finally {
      setCompletingTask(false);
    }
  }

  async function handleDailyCheckin() {
    setCheckingIn(true);
    try {
      const res = await fetch("/api/dashboard/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hours: 1,
          tzOffset: new Date().getTimezoneOffset(),
        }),
      });
      const json = await res.json();
      if (res.ok) {
        await reloadDashboard();
        toast({
          type: "success",
          title: json.alreadyCheckedIn
            ? "Already checked in today!"
            : `Study streak: ${json.streakDays} day(s)! (+10 XP)`,
        });
      }
    } finally {
      setCheckingIn(false);
    }
  }

  async function handleQuickAdapt() {
    setAdapting(true);
    try {
      const res = await fetch("/api/roadmap/adapt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paceMode:
            data?.adaptationTrigger.mode === "ahead"
              ? "ahead"
              : data?.adaptationTrigger.mode === "behind"
                ? "behind"
                : "rebalance",
        }),
      });
      const json = await res.json();
      if (res.ok) {
        await reloadDashboard();
        toast({
          type: "success",
          title: "Roadmap adapted!",
          description: json.changesExplanation ?? "Your plan has been updated.",
        });
      }
    } finally {
      setAdapting(false);
    }
  }

  if (loading || !data) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-12 w-72" />
        <div className="grid gap-4 md:grid-cols-3">
          <Skeleton className="h-40 md:col-span-2" />
          <Skeleton className="h-40" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            Welcome back, {data.user.name.split(" ")[0]}
          </h1>
          <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
            {data.targetRole
              ? `Tracking progress toward ${data.targetRole.name}`
              : "Pick your target role to unlock your personalised roadmap."}
          </p>
        </div>

        <Button
          variant={data.stats.checkedInToday ? "outline" : "default"}
          size="sm"
          disabled={checkingIn}
          onClick={handleDailyCheckin}
        >
          {checkingIn ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Flame className="h-4 w-4" />
          )}
          <span>
            {data.stats.checkedInToday
              ? `Checked in (${data.stats.streakDays}d streak)`
              : "Daily Study Check-in (+10 XP)"}
          </span>
        </Button>
      </div>

      {/* Adaptation Loop Banner */}
      {data.adaptationTrigger.shouldAdapt && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--muted)] p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]" />
            <div>
              <p className="text-sm font-semibold">
                Your pace changed — ready to adapt your plan?
              </p>
              <p className="text-xs text-[var(--muted-foreground)]">
                {data.adaptationTrigger.reasons.join(" • ")}
              </p>
            </div>
          </div>
          <Button size="sm" onClick={handleQuickAdapt} disabled={adapting}>
            {adapting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>Adapt my plan</span>
          </Button>
        </div>
      )}

      {/* Top Hero Row: Next Step + Readiness Gauge */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2 border-[var(--primary)]">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <Badge variant="primary">Your Next Step</Badge>
              {data.nextStepTask && (
                <span className="text-xs font-medium text-[var(--muted-foreground)]">
                  Week {data.nextStepTask.weekNumber} • {data.nextStepTask.estimatedHours}h est.
                </span>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {data.nextStepTask ? (
              <>
                <div>
                  <h2 className="text-xl font-semibold">{data.nextStepTask.title}</h2>
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    {data.nextStepTask.description}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="40"
                    value={hoursInput}
                    onChange={(e) => setHoursInput(e.target.value)}
                    placeholder={`Hours spent (${data.nextStepTask.estimatedHours}h)`}
                    className="w-full sm:w-48"
                    aria-label="Hours spent on task"
                  />
                  <Button onClick={handleCompleteNextTask} disabled={completingTask}>
                    {completingTask ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    <span>Mark Complete</span>
                  </Button>
                  <Link href="/roadmap" className={buttonVariants({ variant: "outline" })}>
                    Open Week {data.nextStepTask.weekNumber}
                  </Link>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold">
                    {data.stats.tasksTotal > 0
                      ? "All active roadmap tasks completed!"
                      : "Build your personalised roadmap"}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    {data.stats.tasksTotal > 0
                      ? "Tackle an advanced portfolio project or practice mock interviews next."
                      : "Complete your skill check and generate a weekly roadmap."}
                  </p>
                </div>
                <Link
                  href={data.stats.tasksTotal > 0 ? "/projects" : "/roadmap"}
                  className={buttonVariants()}
                >
                  <span>{data.stats.tasksTotal > 0 ? "Explore Projects" : "Create Roadmap"}</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex h-full items-center justify-between gap-4 p-6">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                Role Readiness
              </p>
              <p className="text-xl font-semibold">
                {data.targetRole?.name ?? "No role selected"}
              </p>
              <p className="text-xs text-[var(--muted-foreground)]">
                {data.stats.projectsCompleted} project(s) shipped • {data.user.xp} XP
              </p>
              <Link
                href="/gaps"
                className="inline-flex items-center gap-1 pt-1 text-xs font-medium text-[var(--primary)] hover:underline"
              >
                <span>Inspect gap breakdown</span>
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
            <ScoreRing value={data.readinessScore} size={92} strokeWidth={8} />
          </CardContent>
        </Card>
      </div>

      {/* 5 Stats Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-[var(--muted-foreground)]">Roadmap Progress</p>
            <p className="mt-1 text-xl font-semibold">{data.stats.roadmapProgressPct}%</p>
            <Progress value={data.stats.roadmapProgressPct} className="mt-2 h-1.5" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-[var(--muted-foreground)]">
              Week {data.stats.currentWeek} Tasks
            </p>
            <p className="mt-1 text-xl font-semibold">
              {data.stats.thisWeekDone}/{data.stats.thisWeekPlanned}
            </p>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              {data.stats.tasksDone}/{data.stats.tasksTotal} overall
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-[var(--muted-foreground)]">Study Streak</p>
            <p className="mt-1 flex items-center gap-1.5 text-xl font-semibold">
              <Flame className="h-5 w-5 text-[var(--primary)]" />
              {data.stats.streakDays} days
            </p>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">Keep daily momentum</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-[var(--muted-foreground)]">Hours Logged</p>
            <p className="mt-1 flex items-center gap-1.5 text-xl font-semibold">
              <Clock className="h-5 w-5 text-[var(--primary)]" />
              {data.stats.hoursLogged}h
            </p>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              of {data.stats.hoursPlanned}h planned
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-[var(--muted-foreground)]">Skills Improved</p>
            <p className="mt-1 flex items-center gap-1.5 text-xl font-semibold">
              <TrendingUp className="h-5 w-5 text-[var(--primary)]" />
              {data.stats.skillsImproved}
            </p>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              Intermediate+ or gained
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Live Focus Timer */}
      <FocusTimer compact />

      {/* AI Weekly Insight */}
      {insight && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-6">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[var(--primary)]" />
                <span className="text-sm font-semibold">{insight.headline}</span>
                <OfflineModeBadge show={insightSource === "fallback"} />
              </div>
              <p className="text-xs text-[var(--muted-foreground)]">
                {insight.summary} <strong>Focus next:</strong> {insight.focusNext}
              </p>
            </div>
            <Link
              href="/roadmap"
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              Go to Week {data.stats.currentWeek}
            </Link>
          </CardContent>
        </Card>
      )}

      {/* Charts Grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Weekly Task Completion</CardTitle>
            <CardDescription>Planned vs completed tasks per week</CardDescription>
          </CardHeader>
          <CardContent>
            {data.charts.weeklyCompletion.length > 0 ? (
              <WeeklyCompletionBarChart
                data={data.charts.weeklyCompletion}
                ariaSummary="Bar chart of weekly planned vs completed roadmap tasks"
              />
            ) : (
              <p className="py-12 text-center text-xs text-[var(--muted-foreground)]">
                Generate a roadmap to track weekly task bars.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Readiness Over Time</CardTitle>
            <CardDescription>Progression across skill assessments</CardDescription>
          </CardHeader>
          <CardContent>
            {data.charts.readinessTrend.length > 0 ? (
              <ReadinessTrendLineChart
                data={data.charts.readinessTrend}
                ariaSummary="Line chart showing role readiness score over time"
              />
            ) : (
              <p className="py-12 text-center text-xs text-[var(--muted-foreground)]">
                Run your first gap analysis to track readiness trends.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Skills Radar (Baseline vs Now)</CardTitle>
            <CardDescription>Self baseline vs verified current score</CardDescription>
          </CardHeader>
          <CardContent>
            {data.charts.skillsRadar.length > 0 ? (
              <SkillsRadarChart
                showBaseline
                data={data.charts.skillsRadar}
                ariaSummary="Radar chart comparing baseline self-rating, current score, and target role benchmark"
              />
            ) : (
              <p className="py-12 text-center text-xs text-[var(--muted-foreground)]">
                Select a target role to visualize your skill radar.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 52-Week Study Heatmap */}
      {data.studyHeatmap && (
        <Card>
          <CardHeader>
            <CardTitle>Study Activity Heatmap</CardTitle>
            <CardDescription>
              Daily check-ins, completed tasks, quizzes, and mock interviews over the past year
            </CardDescription>
          </CardHeader>
          <CardContent>
            <StudyHeatmap
              days={data.studyHeatmap.days}
              totalActivities={data.studyHeatmap.totalActivities}
              activeDays={data.studyHeatmap.activeDays}
            />
          </CardContent>
        </Card>
      )}

      {/* Milestones & Badges + Quick Links */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Award className="h-5 w-5 text-[var(--primary)]" />
              Badges & Milestones ({data.badges.filter((b) => b.earned).length}/{data.badges.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {data.badges.map((b) => (
              <div
                key={b.id}
                className={cn(
                  "rounded-xl border p-3.5 text-xs",
                  b.earned
                    ? "border-[var(--primary)] bg-[var(--accent)]"
                    : "border-[var(--border)] opacity-60"
                )}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold">{b.name}</span>
                  <Badge variant={b.earned ? "success" : "outline"}>
                    {b.earned ? "Earned" : "Locked"}
                  </Badge>
                </div>
                <p className="mt-1 text-[var(--muted-foreground)]">
                  {b.description}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Quick Module Shortcuts</CardTitle>
            <CardDescription>Jump to any stage of your career journey</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              { href: "/careers", label: "Explore Roles", icon: Compass },
              { href: "/assessment", label: "Skill Quiz", icon: ClipboardCheck },
              { href: "/gaps", label: "Gap Analysis", icon: Target },
              { href: "/roadmap", label: "Roadmap", icon: Map },
              { href: "/projects", label: "Projects", icon: FolderKanban },
              { href: "/opportunities", label: "Interview Prep", icon: Briefcase },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[var(--border)] p-4 text-center text-xs font-medium hover:border-[var(--primary)] hover:bg-[var(--muted)]"
                >
                  <Icon className="h-5 w-5 text-[var(--primary)]" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
