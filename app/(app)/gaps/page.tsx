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
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/progress";
import { ScoreRing } from "@/components/charts/fit-ring";
import { OfflineModeBadge, WhyThisPopover } from "@/components/ai/explainability";
import { useToast } from "@/components/ui/toast";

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
  const [source, setSource] = React.useState<"ai" | "cache" | "fallback">("ai");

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
  }, []);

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
      setComparison(data.comparison ?? null);
      setSource(data.source ?? "ai");
      toast({ type: "success", title: "Skill-gap report updated" });
    } finally {
      setAnalyzing(false);
    }
  }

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
          <Sparkles className="h-4 w-4 animate-pulse text-[var(--primary)]" />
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
            <h1 className="text-2xl font-bold tracking-tight">Skill-Gap Analysis</h1>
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
          <Link href="/roadmap">
            <Button size="sm">
              <span>Generate my roadmap</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </div>
      </div>

      {/* Top Readiness + Simulator + Main Gap */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardContent className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center">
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
              <p className="text-base font-semibold leading-snug">
                {analysis.mainGapSummary}
              </p>
              <p className="text-xs text-[var(--muted-foreground)]">
                <strong>Next step:</strong> {analysis.recommendedNextStep}
              </p>
            </div>
          </CardContent>
        </Card>

        {simulation && (
          <Card className="border-[var(--secondary)]/30 bg-teal-500/5">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <TrendingUp className="h-4 w-4 text-[var(--secondary)]" />
                Role-Readiness Simulator
              </CardTitle>
              <CardDescription>
                Projected score after finishing your roadmap
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold text-[var(--muted-foreground)]">
                  {simulation.currentReadiness}%
                </span>
                <ArrowRight className="h-4 w-4 text-[var(--secondary)]" />
                <span className="text-3xl font-extrabold text-[var(--secondary)]">
                  {simulation.projectedReadiness}%
                </span>
                <Badge variant="success">+{simulation.delta}%</Badge>
              </div>
              <p className="text-xs text-[var(--muted-foreground)]">
                Simulated from your planned study hours across target role skills.
              </p>
            </CardContent>
          </Card>
        )}
      </div>

      {/* You Have / You Need Split */}
      <div className="grid gap-6 lg:grid-cols-5">
        {/* You Have */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <CheckCircle2 className="h-5 w-5 text-emerald-500" />
              You Have ({analysis.existingSkills.length})
            </CardTitle>
            <CardDescription>
              Verified or solid baseline strengths ready to build on.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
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
                  className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">
                      {sk.name}
                    </span>
                    <Badge variant="success">{sk.level}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-emerald-700/80 dark:text-emerald-300/80">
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
            <CardTitle className="flex items-center gap-2 text-lg">
              <Target className="h-5 w-5 text-[var(--primary)]" />
              You Need ({analysis.gaps.length})
            </CardTitle>
            <CardDescription>
              Ordered by prerequisite sequence and weighted priority.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {analysis.gaps.length === 0 ? (
              <p className="text-sm text-emerald-600">
                You already meet all target levels for {analysis.targetRole}! Jump to Projects or Interview Prep.
              </p>
            ) : (
              analysis.gaps.map((g) => (
                <div
                  key={g.skill}
                  className="rounded-xl border border-[var(--border)] p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{g.skill}</span>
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
                className="w-64"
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
                className="flex items-center justify-between rounded-2xl border border-[var(--border)] p-4"
              >
                <div>
                  <Badge variant={i === 0 ? "primary" : "secondary"}>
                    {i === 0 ? "Target Goal" : "Comparison"}
                  </Badge>
                  <h4 className="mt-2 text-lg font-bold">{side.roleName}</h4>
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
