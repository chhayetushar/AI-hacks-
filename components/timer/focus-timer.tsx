"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Clock,
  Pause,
  Play,
  Square,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/components/ui/toast";
import {
  computeElapsedStudySeconds,
  formatRunningClock,
  formatStudyDuration,
  MAX_STUDY_SESSION_SECONDS,
} from "@/lib/core/study-session";
import {
  dashboardKeys,
  gapsKeys,
  roadmapKeys,
  studySessionKeys,
} from "@/lib/query-keys";
import type { SerializedStudySession } from "@/lib/study-session-service";
import { cn } from "@/lib/utils";

export interface StudyStatePayload {
  activeSession: SerializedStudySession | null;
  autoClosedSession: SerializedStudySession | null;
  todayStudiedSeconds: number;
  weekStudiedSeconds: number;
  weeklyHoursGoal: number;
  todayXpEarned: number;
  dailyXpCap: number;
}

export interface FocusTaskOption {
  id: string;
  weekNumber: number;
  title: string;
}

export function useStudySessionState() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const notifiedAutoCloseRef = React.useRef<Set<string>>(new Set());
  const autoStopSentRef = React.useRef<Set<string>>(new Set());

  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const [offlineError, setOfflineError] = React.useState<string | null>(null);

  const query = useQuery<StudyStatePayload>({
    queryKey: studySessionKeys.active,
    queryFn: async () => {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await fetch(`/api/study-sessions?tzOffset=${tzOffset}`);
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(
          err?.error?.message ?? "Could not load active study session."
        );
      }
      return (await res.json()) as StudyStatePayload;
    },
    refetchOnWindowFocus: true,
    retry: 1,
  });

  const activeSession = query.data?.activeSession ?? null;

  // Tick 1s clock strictly inside interval while running
  React.useEffect(() => {
    if (activeSession?.status !== "running") return;
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [activeSession?.status, activeSession?.id]);

  // Notify once and refresh caches if server auto-closed an overnight running session at the 4h cap
  React.useEffect(() => {
    const autoClosed = query.data?.autoClosedSession;
    if (!autoClosed || notifiedAutoCloseRef.current.has(autoClosed.id)) return;
    notifiedAutoCloseRef.current.add(autoClosed.id);
    toast({
      type: "info",
      title: "Overnight study session auto-saved",
      description: `Capped at ${formatStudyDuration(autoClosed.durationSeconds)} (4h max) and logged to your progress.`,
    });
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      queryClient.invalidateQueries({ queryKey: roadmapKeys.all }),
      queryClient.invalidateQueries({ queryKey: gapsKeys.all }),
    ]);
    router.refresh();
  }, [query.data?.autoClosedSession, queryClient, router, toast]);

  const invalidateAllProgress = React.useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: studySessionKeys.all }),
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      queryClient.invalidateQueries({ queryKey: roadmapKeys.all }),
      queryClient.invalidateQueries({ queryKey: gapsKeys.all }),
    ]);
    router.refresh();
  }, [queryClient, router]);

  const startMutation = useMutation({
    mutationFn: async (vars: { roadmapTaskId?: string | null }) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        throw new Error("You appear offline. Reconnect to start a study timer.");
      }
      const res = await fetch("/api/study-sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roadmapTaskId: vars.roadmapTaskId || null,
          tzOffset: new Date().getTimezoneOffset(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error?.message ?? "Could not start session.");
      }
      return data as StudyStatePayload & {
        session: SerializedStudySession;
        alreadyActive: boolean;
      };
    },
    onSuccess: (data) => {
      setOfflineError(null);
      setNowMs(Date.now());
      queryClient.setQueryData(studySessionKeys.active, data);
      if (data.alreadyActive) {
        toast({
          type: "info",
          title: "Resumed your active study session",
          description: "Only one active timer can run at a time.",
        });
      }
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : "Network error.";
      setOfflineError(msg);
      toast({ type: "error", title: "Timer action failed", description: msg });
    },
  });

  const actionMutation = useMutation({
    mutationFn: async (vars: {
      sessionId: string;
      action: "pause" | "resume" | "stop";
    }) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        throw new Error(
          "You appear offline. Your timer remains safe on the server—retry once online."
        );
      }
      const res = await fetch("/api/study-sessions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: vars.sessionId,
          action: vars.action,
          tzOffset: new Date().getTimezoneOffset(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error?.message ?? "Could not update timer.");
      }
      return data as StudyStatePayload & {
        session?: SerializedStudySession;
        discarded?: boolean;
        xpAwarded?: number;
        idempotent?: boolean;
        unlockedBadges?: { code: string; name: string }[];
      };
    },
    onSuccess: async (data, vars) => {
      setOfflineError(null);
      setNowMs(Date.now());
      queryClient.setQueryData(studySessionKeys.active, data);

      if (vars.action === "stop" && !data.idempotent) {
        if (data.discarded) {
          toast({
            type: "info",
            title: "Session under 60s discarded",
            description: "Log at least 1 minute of focus time to earn credit.",
          });
        } else if (data.session) {
          const xp = data.xpAwarded ?? 0;
          toast({
            type: "success",
            title: `Logged ${formatStudyDuration(data.session.durationSeconds)}${
              xp > 0 ? ` (+${xp} XP)` : ""
            }`,
            description:
              xp === 0
                ? "Daily study XP cap (60 XP) reached — hours and streak updated."
                : "Readiness, streak, XP, and heatmap refreshed.",
          });
          if (Array.isArray(data.unlockedBadges)) {
            for (const b of data.unlockedBadges) {
              toast({ type: "success", title: `Badge unlocked: ${b.name}` });
            }
          }
        }
        await invalidateAllProgress();
      }
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : "Network error.";
      setOfflineError(msg);
      toast({ type: "error", title: "Could not sync timer", description: msg });
    },
  });

  const liveElapsedSeconds = React.useMemo(() => {
    if (!activeSession) return 0;
    return computeElapsedStudySeconds(
      {
        status: activeSession.status,
        durationSeconds: activeSession.durationSeconds,
        startedAt: activeSession.startedAt,
        lastResumedAt: activeSession.lastResumedAt,
      },
      new Date(nowMs)
    );
  }, [activeSession, nowMs]);

  // Automatically finalize if an open tab reaches the 4-hour session cap
  React.useEffect(() => {
    if (
      activeSession &&
      activeSession.status === "running" &&
      liveElapsedSeconds >= MAX_STUDY_SESSION_SECONDS &&
      !autoStopSentRef.current.has(activeSession.id) &&
      !actionMutation.isPending
    ) {
      autoStopSentRef.current.add(activeSession.id);
      actionMutation.mutate({ sessionId: activeSession.id, action: "stop" });
    }
  }, [activeSession, liveElapsedSeconds, actionMutation]);

  const baseTodayCompleted = Math.max(
    0,
    (query.data?.todayStudiedSeconds ?? 0) -
      (activeSession?.elapsedSeconds ?? 0)
  );
  const baseWeekCompleted = Math.max(
    0,
    (query.data?.weekStudiedSeconds ?? 0) -
      (activeSession?.elapsedSeconds ?? 0)
  );

  const todayStudiedSeconds =
    baseTodayCompleted + (activeSession ? liveElapsedSeconds : 0);
  const weekStudiedSeconds =
    baseWeekCompleted + (activeSession ? liveElapsedSeconds : 0);

  return {
    query,
    activeSession,
    liveElapsedSeconds,
    todayStudiedSeconds,
    weekStudiedSeconds,
    weeklyHoursGoal: query.data?.weeklyHoursGoal ?? 10,
    todayXpEarned: query.data?.todayXpEarned ?? 0,
    dailyXpCap: query.data?.dailyXpCap ?? 60,
    offlineError:
      offlineError ??
      (query.isError
        ? query.error instanceof Error
          ? query.error.message
          : "Offline — cannot reach study timer."
        : null),
    isMutating: startMutation.isPending || actionMutation.isPending,
    startSession: (roadmapTaskId?: string | null) =>
      startMutation.mutate({ roadmapTaskId }),
    pauseSession: () => {
      if (activeSession) {
        actionMutation.mutate({ sessionId: activeSession.id, action: "pause" });
      }
    },
    resumeSession: () => {
      if (activeSession) {
        actionMutation.mutate({ sessionId: activeSession.id, action: "resume" });
      }
    },
    stopSession: () => {
      if (activeSession) {
        actionMutation.mutate({ sessionId: activeSession.id, action: "stop" });
      }
    },
    retrySync: () => {
      setOfflineError(null);
      void query.refetch();
    },
  };
}

export function StudyMiniTimer() {
  const {
    activeSession,
    liveElapsedSeconds,
    isMutating,
    pauseSession,
    resumeSession,
    stopSession,
  } = useStudySessionState();

  if (!activeSession) return null;

  const isRunning = activeSession.status === "running";

  return (
    <div className="flex items-center gap-1 rounded-full border border-[var(--primary)] bg-[var(--accent)] px-2 py-0.5 text-xs sm:gap-1.5 sm:px-2.5 sm:py-1">
      <Link
        href="/roadmap"
        className="flex items-center gap-1.5 font-semibold text-[var(--foreground)] hover:underline"
        title={
          activeSession.roadmapTaskTitle
            ? `Active task: ${activeSession.roadmapTaskTitle}`
            : "Open focus timer"
        }
      >
        <span
          className={cn(
            "h-2 w-2 shrink-0 rounded-full",
            isRunning ? "bg-[var(--primary)]" : "bg-[var(--muted-foreground)]"
          )}
        />
        <span className="tabular-nums">{formatRunningClock(liveElapsedSeconds)}</span>
      </Link>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={isMutating}
        onClick={isRunning ? pauseSession : resumeSession}
        className="h-6 w-6 p-0"
        aria-label={isRunning ? "Pause study timer" : "Resume study timer"}
        title={isRunning ? "Pause" : "Resume"}
      >
        {isRunning ? (
          <Pause className="h-3 w-3" />
        ) : (
          <Play className="h-3 w-3" />
        )}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={isMutating}
        onClick={stopSession}
        className="h-6 w-6 p-0"
        aria-label="Stop and log study session"
        title="Stop & Log"
      >
        <Square className="h-3 w-3 text-[var(--primary)]" />
      </Button>
    </div>
  );
}

export function FocusTimer({
  compact = false,
  tasks = [],
}: {
  compact?: boolean;
  tasks?: FocusTaskOption[];
}) {
  const {
    activeSession,
    liveElapsedSeconds,
    todayStudiedSeconds,
    weekStudiedSeconds,
    weeklyHoursGoal,
    todayXpEarned,
    dailyXpCap,
    offlineError,
    isMutating,
    startSession,
    pauseSession,
    resumeSession,
    stopSession,
    retrySync,
  } = useStudySessionState();

  const [selectedTaskId, setSelectedTaskId] = React.useState("");

  const weeklyGoalSeconds = Math.max(1, weeklyHoursGoal) * 3600;
  const weeklyProgressPct = Math.min(
    100,
    Math.round((weekStudiedSeconds / weeklyGoalSeconds) * 100)
  );
  const weekStudiedHours = Math.round((weekStudiedSeconds / 3600) * 10) / 10;

  return (
    <Card className={cn(activeSession && "border-[var(--primary)]")}>
      <CardHeader className={compact ? "pb-3" : undefined}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[var(--primary)]" />
              Study Focus Timer
            </CardTitle>
            {!compact && (
              <CardDescription>
                Sessions of 1m–4h sync to your task hours, study streak, and daily XP (cap {dailyXpCap} XP/day).
              </CardDescription>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Badge
              variant={
                activeSession?.status === "running"
                  ? "primary"
                  : activeSession?.status === "paused"
                    ? "secondary"
                    : "outline"
              }
            >
              {activeSession?.status === "running"
                ? "Running"
                : activeSession?.status === "paused"
                  ? "Paused"
                  : "Ready"}
            </Badge>
            <Badge variant="outline">
              {todayXpEarned}/{dailyXpCap} study XP today
            </Badge>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {offlineError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--muted)] p-3 text-xs">
            <span className="flex items-center gap-2 text-[var(--foreground)]">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--primary)]" />
              {offlineError}
            </span>
            <Button type="button" size="sm" variant="outline" onClick={retrySync}>
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--muted)] p-4">
          <div>
            <p className="text-xl font-semibold tabular-nums">
              {formatRunningClock(liveElapsedSeconds)}
            </p>
            <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
              {activeSession?.roadmapTaskTitle
                ? `Linked: ${activeSession.roadmapTaskTitle}`
                : activeSession
                  ? "General focused study block"
                  : "Start a focused block (under 60s discarded)"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!activeSession && !compact && tasks.length > 0 && (
              <Select
                value={selectedTaskId}
                onChange={(e) => setSelectedTaskId(e.target.value)}
                aria-label="Link roadmap task to study session"
                className="w-full sm:w-64"
              >
                <option value="">General study (no linked task)</option>
                {tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    W{t.weekNumber}: {t.title}
                  </option>
                ))}
              </Select>
            )}

            {!activeSession ? (
              <Button
                type="button"
                size="sm"
                disabled={isMutating}
                onClick={() => startSession(selectedTaskId || null)}
              >
                <Play className="h-3.5 w-3.5" />
                <span>Start Focus</span>
              </Button>
            ) : (
              <>
                {activeSession.status === "running" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isMutating}
                    onClick={pauseSession}
                  >
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause</span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isMutating}
                    onClick={resumeSession}
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Resume</span>
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  disabled={isMutating}
                  onClick={stopSession}
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Stop & Log</span>
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Today studied / weekly goal bar */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[var(--foreground)]">
              Today: {formatStudyDuration(todayStudiedSeconds)} studied /{" "}
              {weeklyHoursGoal}h weekly goal
            </span>
            <span className="text-[var(--muted-foreground)]">
              This week: {weekStudiedHours}h ({weeklyProgressPct}%)
            </span>
          </div>
          <Progress value={weeklyProgressPct} className="h-2" />
        </div>
      </CardContent>
    </Card>
  );
}
