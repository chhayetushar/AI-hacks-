"use client";

import * as React from "react";
import Link from "next/link";
import {
  Target,
  Sparkles,
  CheckCircle2,
  ArrowRight,
  GitCompare,
  RefreshCw,
  Clock,
  TrendingUp,
  Loader2,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/progress";
import { ScoreRing } from "@/components/charts/fit-ring";
import { WhatIfComparisonBarChart } from "@/components/charts/skill-charts";
import { OfflineModeBadge, WhyThisPopover } from "@/components/ai/explainability";
import { useToast } from "@/components/ui/toast";
import {
  simulateReadiness,
  type RoleSkillRequirement,
  type SkillCoverageInput,
} from "@/lib/core/gaps";
import { evaluateStudyRealityCheck } from "@/lib/core/roadmap";

interface GapReportData {
  targetRole: string;
  readinessScore: number;
  existingSkills: { name: string; level: string; evidence: string }[];
  gaps: {
    skill: string;
    currentLevel: number;
    requiredLevel: number;
    priority: "high" | "medium" | "low";
    whyItMatters: string;
    estimatedHours: number;
  }[];
  mainGapSummary: string;
  recommendedNextStep: string;
}

interface RoleComparisonSide {
  roleId: string;
  roleName: string;
  readiness: number;
  gapCount: number;
  highPriorityCount: number;
}

interface SimulatorInputsPayload {
  requirements: RoleSkillRequirement[];
  userSkills: SkillCoverageInput[];
  plannedHoursBySkillSlug: Record<string, number>;
  hoursPerWeek: number;
  timelineWeeks: number;
}

function formatTargetDateLabel(weeks: number): string {
  const target = new Date();
  target.setDate(target.getDate() + weeks * 7);
  return target.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function GapsPage() {
  const { toast } = useToast();

  const [loading, setLoading] = React.useState(true);
  const [analyzing, setAnalyzing] = React.useState(false);
  const [analysis, setAnalysis] = React.useState<GapReportData | null>(null);
  const [roleName, setRoleName] = React.useState("AI/ML Engineer");
  const [roles, setRoles] = React.useState<{ id: string; name: string }[]>([]);
  const [compareRoleId, setCompareRoleId] = React.useState("");
  const [comparison, setComparison] = React.useState<{
    primary: RoleComparisonSide;
    secondary: RoleComparisonSide;
  } | null>(null);
  const [simulation, setSimulation] = React.useState<{
    currentReadiness: number;
    projectedReadiness: number;
    delta: number;
  } | null>(null);
  const [simulatorInputs, setSimulatorInputs] =
    React.useState<SimulatorInputsPayload | null>(null);
  const [simHoursPerWeek, setSimHoursPerWeek] = React.useState(10);
  const [simWeeks, setSimWeeks] = React.useState(12);
  const [assumedSlugs, setAssumedSlugs] = React.useState<string[]>([]);
  const [source, setSource] = React.useState<"ai" | "cache" | "fallback">("ai");

  const applySimulatorInputs = React.useCallback(
    (payload: SimulatorInputsPayload | null | undefined) => {
      if (!payload) return;
      setSimulatorInputs(payload);
      setSimHoursPerWeek(payload.hoursPerWeek || 10);
      setSimWeeks(payload.timelineWeeks || 12);
      setAssumedSlugs([]);
    },
    []
  );

  React.useEffect(() => {
    let active = true;
    fetch("/api/gaps/latest")
      .then((r) => r.json())
      .then(async (latest) => {
        if (!active) return;
        setRoles(latest?.roles ?? []);
        if (latest?.comparison) {
          setComparison(latest.comparison);
          setCompareRoleId(latest.comparison.secondary.roleId);
        }
        if (latest?.simulation) setSimulation(latest.simulation);
        if (latest?.simulatorInputs) applySimulatorInputs(latest.simulatorInputs);
        if (latest?.role?.name) setRoleName(latest.role.name);

        if (latest?.hasReport && latest?.analysis) {
          setAnalysis(latest.analysis);
          setLoading(false);
          return;
        }

        const res = await fetch("/api/gaps/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        const fresh = await res.json();
        if (!active) return;
        if (res.ok && fresh?.analysis) {
          setAnalysis(fresh.analysis);
          setSimulation(fresh.simulation ?? null);
          if (fresh?.simulatorInputs) applySimulatorInputs(fresh.simulatorInputs);
          setComparison(fresh.comparison ?? null);
          setSource(fresh.source ?? "ai");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [applySimulatorInputs]);

  async function runAnalyze(opts?: { refresh?: boolean; compareId?: string }) {
    setAnalyzing(true);
    try {
      const res = await fetch("/api/gaps/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          refresh: opts?.refresh ?? true,
          compareRoleId: opts?.compareId ?? (compareRoleId || undefined),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({
          type: "error",
          title: "Gap analysis failed",
          description: data?.error?.message ?? "Please retry.",
        });
        return;
      }
      setAnalysis(data.analysis);
      setSimulation(data.simulation ?? null);
      if (data?.simulatorInputs) applySimulatorInputs(data.simulatorInputs);
      setComparison(data.comparison ?? null);
      setSource(data.source ?? "ai");
      toast({ type: "success", title: "Skill-gap report updated" });
    } finally {
      setAnalyzing(false);
    }
  }

  function toggleAssumedSkill(slug: string) {
    setAssumedSlugs((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]
    );
  }

  const liveWhatIf = React.useMemo(() => {
    if (!simulatorInputs || simulatorInputs.requirements.length === 0) {
      return null;
    }
    const readiness = simulateReadiness({
      requirements: simulatorInputs.requirements,
      userSkills: simulatorInputs.userSkills,
      assumedLearnedSlugs: assumedSlugs,
      weeklyHours: simHoursPerWeek,
      timelineWeeks: simWeeks,
    });
    const reality = evaluateStudyRealityCheck({
      gaps: readiness.remainingGaps,
      hoursPerWeek: simHoursPerWeek,
      timelineWeeks: simWeeks,
    });
    const weeksToGoal =
      readiness.remainingGaps.length === 0 ? 0 : reality.recommendedWeeks;
    const chartData = readiness.perSkillComparison.slice(0, 7).map((item) => ({
      skill:
        item.skill.length > 12 ? `${item.skill.slice(0, 10)}…` : item.skill,
      current: item.current,
      projected: item.projected,
    }));

    return {
      ...readiness,
      weeksToGoal,
      feasible: reality.feasible,
      estimatedNeededHours: reality.estimatedNeededHours,
      chartData,
    };
  }, [simulatorInputs, assumedSlugs, simHoursPerWeek, simWeeks]);

  async function handleCompareChange(newCompareId: string) {
    setCompareRoleId(newCompareId);
    const res = await fetch(`/api/gaps/latest?compareRoleId=${encodeURIComponent(newCompareId)}`);
    const data = await res.json();
    if (data?.comparison) setComparison(data.comparison);
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <p className="flex items-center gap-2 text-sm text-[var(--muted-foreground)]">
          <Sparkles className="h-4 w-4 text-[var(--primary)]" />
          Computing weighted skill readiness & prerequisite priorities…
        </p>
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (!analysis) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <Target className="h-8 w-8 text-[var(--primary)]" />
          <p className="font-semibold">Ready to analyze your skill gaps?</p>
          <p className="text-xs text-[var(--muted-foreground)]">
            Complete onboarding or pick a target career role first.
          </p>
          <Button onClick={() => runAnalyze({ refresh: true })} disabled={analyzing}>
            {analyzing && <Loader2 className="h-4 w-4 animate-spin" />}
            Run Skill-Gap Analysis
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">Skill-Gap Analysis</h1>
            <OfflineModeBadge show={source === "fallback"} />
          </div>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Target Role: <strong className="text-[var(--foreground)]">{analysis.targetRole || roleName}</strong>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => runAnalyze({ refresh: true })}
            disabled={analyzing}
          >
            <RefreshCw className={`h-4 w-4 ${analyzing ? "animate-spin" : ""}`} />
            <span>Recompute Gaps</span>
          </Button>
          <Link href="/roadmap" className={buttonVariants({ size: "sm" })}>
            <span>Generate my roadmap</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>

      {/* Top Readiness + Interactive What-If Simulator */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardContent className="flex flex-col items-start gap-5 p-6">
            <ScoreRing
              value={analysis.readinessScore}
              size={108}
              strokeWidth={9}
              label="Role readiness"
              className="shrink-0"
            />
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="primary">Readiness Score</Badge>
                <span className="text-xs text-[var(--muted-foreground)]">
                  Weighted coverage of {analysis.targetRole} skills
                </span>
              </div>
              <p className="text-sm font-semibold leading-snug">
                {analysis.mainGapSummary}
              </p>
              <p className="text-xs text-[var(--muted-foreground)]">
                <strong>Next step:</strong> {analysis.recommendedNextStep}
              </p>
            </div>
          </CardContent>
        </Card>

        {(liveWhatIf || simulation) && (
          <Card className="lg:col-span-2">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-[var(--primary)]" />
                    What-If Career Readiness Simulator
                  </CardTitle>
                  <CardDescription>
                    Adjust weekly study hours, target date, and assumed skills — updates live with zero server calls.
                  </CardDescription>
                </div>
                {simulatorInputs && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => applySimulatorInputs(simulatorInputs)}
                  >
                    Reset
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              {liveWhatIf ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--muted)] p-4">
                    <div className="flex items-baseline gap-2.5">
                      <span className="text-xl font-semibold text-[var(--muted-foreground)]">
                        {liveWhatIf.currentReadiness}%
                      </span>
                      <ArrowRight className="h-4 w-4 text-[var(--primary)]" />
                      <span className="text-xl font-semibold text-[var(--primary)]">
                        {liveWhatIf.projectedReadiness}%
                      </span>
                      <Badge variant="success">+{liveWhatIf.delta}%</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={liveWhatIf.feasible ? "primary" : "outline"}>
                        {liveWhatIf.weeksToGoal === 0
                          ? "Goal reached"
                          : `~${liveWhatIf.weeksToGoal} wks to goal`}
                      </Badge>
                      <span className="text-xs text-[var(--muted-foreground)]">
                        Target: {formatTargetDateLabel(simWeeks)}
                      </span>
                    </div>
                  </div>

                  {/* Sliders */}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <label htmlFor="simHoursSlider" className="font-medium">
                          Weekly study hours
                        </label>
                        <span className="font-semibold text-[var(--primary)]">
                          {simHoursPerWeek}h / week
                        </span>
                      </div>
                      <input
                        id="simHoursSlider"
                        type="range"
                        min={2}
                        max={40}
                        step={1}
                        value={simHoursPerWeek}
                        onChange={(e) => setSimHoursPerWeek(Number(e.target.value))}
                        className="w-full accent-[var(--primary)] cursor-pointer"
                      />
                      <div className="flex justify-between text-xs text-[var(--muted-foreground)]">
                        <span>2h</span>
                        <span>40h</span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <label htmlFor="simWeeksSlider" className="font-medium">
                          Target date ({simWeeks} wks)
                        </label>
                        <span className="font-semibold text-[var(--primary)]">
                          {formatTargetDateLabel(simWeeks)}
                        </span>
                      </div>
                      <input
                        id="simWeeksSlider"
                        type="range"
                        min={2}
                        max={52}
                        step={1}
                        value={simWeeks}
                        onChange={(e) => setSimWeeks(Number(e.target.value))}
                        className="w-full accent-[var(--primary)] cursor-pointer"
                      />
                      <div className="flex justify-between text-xs text-[var(--muted-foreground)]">
                        <span>2 wks</span>
                        <span>52 wks</span>
                      </div>
                    </div>
                  </div>

                  {/* Individual missing skill toggles */}
                  {simulatorInputs && (
                    <div className="space-y-2">
                      <p className="text-xs font-medium">
                        Assume I learn missing skills:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {simulatorInputs.requirements
                          .filter((req) => {
                            const cur =
                              simulatorInputs.userSkills.find(
                                (u) =>
                                  u.skillSlug.toLowerCase() ===
                                  req.skillSlug.toLowerCase()
                              )?.finalScore ?? 0;
                            return req.requiredLevel - cur > 5;
                          })
                          .map((req) => {
                            const active = assumedSlugs.includes(req.skillSlug);
                            return (
                              <Button
                                key={req.skillSlug}
                                type="button"
                                size="sm"
                                variant={active ? "default" : "outline"}
                                onClick={() => toggleAssumedSkill(req.skillSlug)}
                                className="rounded-full"
                              >
                                {active ? `✓ ${req.skillName}` : `+ ${req.skillName}`}
                              </Button>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  {/* Before vs After Recharts chart */}
                  <WhatIfComparisonBarChart
                    data={liveWhatIf.chartData}
                    ariaSummary="Bar chart comparing current skill levels before study against projected levels after what-if simulation"
                  />

                  <p className="text-xs text-[var(--muted-foreground)]">
                    At <strong>{simHoursPerWeek}h/week</strong> through{" "}
                    <strong>{formatTargetDateLabel(simWeeks)}</strong>
                    {assumedSlugs.length > 0
                      ? ` with ${assumedSlugs.length} assumed skill${assumedSlugs.length === 1 ? "" : "s"}`
                      : ""}
                    , readiness increases from{" "}
                    <strong>{liveWhatIf.currentReadiness}%</strong> to{" "}
                    <strong>{liveWhatIf.projectedReadiness}%</strong> (+
                    {liveWhatIf.delta}%)
                    {liveWhatIf.weeksToGoal === 0
                      ? " — all target skill gaps closed."
                      : `, needing ~${liveWhatIf.weeksToGoal} weeks (${liveWhatIf.remainingGapHours}h core gaps).`}
                  </p>
                </>
              ) : (
                simulation && (
                  <div className="space-y-3">
                    <div className="flex items-baseline gap-2">
                      <span className="text-xl font-semibold text-[var(--muted-foreground)]">
                        {simulation.currentReadiness}%
                      </span>
                      <ArrowRight className="h-4 w-4 text-[var(--primary)]" />
                      <span className="text-xl font-semibold text-[var(--primary)]">
                        {simulation.projectedReadiness}%
                      </span>
                      <Badge variant="success">+{simulation.delta}%</Badge>
                    </div>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Simulated from your planned study hours across target role skills.
                    </p>
                  </div>
                )
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* You Have / You Need Split */}
      <div className="grid gap-6 lg:grid-cols-5">
        {/* You Have */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-[var(--primary)]" />
              You Have ({analysis.existingSkills.length})
            </CardTitle>
            <CardDescription>
              Verified or solid baseline strengths ready to build on.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {analysis.existingSkills.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border)] p-4 text-xs text-[var(--muted-foreground)]">
                No role skills have crossed baseline threshold yet — take the{" "}
                <Link href="/assessment" className="text-[var(--primary)] underline">
                  Skill Assessment
                </Link>{" "}
                or rate your current skills in{" "}
                <Link href="/profile" className="text-[var(--primary)] underline">
                  Profile
                </Link>
                .
              </div>
            ) : (
              analysis.existingSkills.map((sk) => (
                <div
                  key={sk.name}
                  className="rounded-xl border border-[var(--border)] bg-[var(--accent)] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--foreground)]">
                      {sk.name}
                    </span>
                    <Badge variant="success">{sk.level}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    {sk.evidence}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* You Need */}
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Target className="h-5 w-5 text-[var(--primary)]" />
              You Need ({analysis.gaps.length})
            </CardTitle>
            <CardDescription>
              Ordered by prerequisite sequence and weighted priority.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {analysis.gaps.length === 0 ? (
              <p className="text-sm text-[var(--primary)]">
                You already meet all target levels for {analysis.targetRole}! Jump to Projects or Interview Prep.
              </p>
            ) : (
              analysis.gaps.map((g) => (
                <div
                  key={g.skill}
                  className="space-y-2.5 rounded-xl border border-[var(--border)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">{g.skill}</span>
                      <Badge
                        variant={
                          g.priority === "high"
                            ? "destructive"
                            : g.priority === "medium"
                              ? "warning"
                              : "outline"
                        }
                        className="capitalize"
                      >
                        {g.priority} priority
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-xs text-[var(--muted-foreground)]">
                        <Clock className="h-3.5 w-3.5" />~{g.estimatedHours}h
                      </span>
                      <WhyThisPopover
                        title={`Why ${g.skill} matters`}
                        reasoning={g.whyItMatters}
                      />
                    </div>
                  </div>

                  {/* Dual horizontal bar: current vs required */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs text-[var(--muted-foreground)]">
                      <span>Current: {g.currentLevel}/100</span>
                      <span>Required: {g.requiredLevel}/100</span>
                    </div>
                    <div className="relative h-3 w-full overflow-hidden rounded-full bg-[var(--muted)]">
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-[var(--primary)]/25"
                        style={{ width: `${Math.min(100, g.requiredLevel)}%` }}
                      />
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-[var(--primary)]"
                        style={{ width: `${Math.min(100, g.currentLevel)}%` }}
                      />
                    </div>
                  </div>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    {g.whyItMatters}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Role Comparison */}
      {comparison && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <GitCompare className="h-5 w-5 text-[var(--primary)]" />
                  Role Readiness Comparison
                </CardTitle>
                <CardDescription>
                  Compare your readiness across two target roles with your current skills.
                </CardDescription>
              </div>
              <Select
                value={compareRoleId}
                onChange={(e) => handleCompareChange(e.target.value)}
                className="w-full sm:w-64"
                aria-label="Compare against role"
              >
                {roles
                  .filter((r) => r.id !== comparison.primary.roleId)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </Select>
            </div>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            {[comparison.primary, comparison.secondary].map((side, i) => (
              <div
                key={side.roleId}
                className="flex items-center justify-between rounded-xl border border-[var(--border)] p-4"
              >
                <div>
                  <Badge variant={i === 0 ? "primary" : "secondary"}>
                    {i === 0 ? "Target Goal" : "Comparison"}
                  </Badge>
                  <h4 className="mt-2 text-xl font-semibold">{side.roleName}</h4>
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    {side.gapCount} skills to close ({side.highPriorityCount} high priority)
                  </p>
                </div>
                <ScoreRing value={side.readiness} size={74} />
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
