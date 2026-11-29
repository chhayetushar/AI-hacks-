"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Compass,
  Search,
  Sparkles,
  CheckCircle2,
  ArrowRight,
  RefreshCw,
  FlaskConical,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/progress";
import { Tabs } from "@/components/ui/dialog";
import { ScoreRing } from "@/components/charts/fit-ring";
import { OfflineModeBadge, WhyThisPopover } from "@/components/ai/explainability";
import { useToast } from "@/components/ui/toast";

interface CareerMatch {
  roleId: string;
  roleName: string;
  roleSlug: string;
  category: string;
  fitScore: number;
  reasoning: string;
  matchedSkills: string[];
  missingSkills: string[];
  demandOutlook: "high" | "medium" | "growing";
  nextStep: string;
  firstMilestone: string;
}

interface TryModule {
  roleId: string;
  roleName: string;
  roleSlug: string;
  completed: boolean;
  introSummary: string;
  miniProjectTitle: string;
  miniProjectMilestones: string[];
}

interface CatalogRole {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  demandOutlook: string;
  roleSkills: { skill: { name: string } }[];
}

export default function CareersPage() {
  const router = useRouter();
  const { toast } = useToast();

  const [tab, setTab] = React.useState("for-you");
  const [loadingRecs, setLoadingRecs] = React.useState(true);
  const [loadingCatalog, setLoadingCatalog] = React.useState(true);
  const [selectingRoleId, setSelectingRoleId] = React.useState<string | null>(null);
  const [completingTryId, setCompletingTryId] = React.useState<string | null>(null);

  const [careers, setCareers] = React.useState<CareerMatch[]>([]);
  const [overallAdvice, setOverallAdvice] = React.useState("");
  const [tryModules, setTryModules] = React.useState<TryModule[]>([]);
  const [goalType, setGoalType] = React.useState<"known" | "unsure">("unsure");
  const [targetRoleId, setTargetRoleId] = React.useState<string | null>(null);
  const [source, setSource] = React.useState<"ai" | "cache" | "fallback">("ai");
  const [recsError, setRecsError] = React.useState<string | null>(null);

  const [allRoles, setAllRoles] = React.useState<CatalogRole[]>([]);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState("all");

  const fetchRecommendations = React.useCallback(
    async (opts?: { refresh?: boolean; completedTryModuleRoleId?: string; skipLoadingSet?: boolean }) => {
      if (!opts?.skipLoadingSet) {
        setLoadingRecs(true);
      }
      setRecsError(null);
      try {
        const res = await fetch("/api/ai/careers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            refresh: opts?.refresh,
            completedTryModuleRoleId: opts?.completedTryModuleRoleId,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setRecsError(data?.error?.message ?? "Failed to score career matches.");
          return;
        }
        setCareers(data.careers ?? []);
        setOverallAdvice(data.overallAdvice ?? "");
        setTryModules(data.tryModules ?? []);
        setGoalType(data.goalType ?? "unsure");
        setTargetRoleId(data.targetRoleId ?? null);
        setSource(data.source ?? "ai");
      } catch {
        setRecsError("Network error while analyzing career matches.");
      } finally {
        setLoadingRecs(false);
      }
    },
    []
  );

  React.useEffect(() => {
    let active = true;
    fetch("/api/ai/careers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          setRecsError(data?.error?.message ?? "Failed to score career matches.");
          return;
        }
        setCareers(data.careers ?? []);
        setOverallAdvice(data.overallAdvice ?? "");
        setTryModules(data.tryModules ?? []);
        setGoalType(data.goalType ?? "unsure");
        setTargetRoleId(data.targetRoleId ?? null);
        setSource(data.source ?? "ai");
      })
      .catch(() => {
        if (active) setRecsError("Network error while analyzing career matches.");
      })
      .finally(() => {
        if (active) setLoadingRecs(false);
      });

    fetch("/api/roles")
      .then((r) => r.json())
      .then((d) => {
        if (active) setAllRoles(d?.roles ?? []);
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function selectGoal(roleId: string, roleName: string) {
    setSelectingRoleId(roleId);
    try {
      const res = await fetch("/api/profile/goal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleId }),
      });
      if (!res.ok) {
        toast({ type: "error", title: "Could not select goal" });
        return;
      }
      setTargetRoleId(roleId);
      setGoalType("known");
      toast({
        type: "success",
        title: `Goal locked: ${roleName}`,
        description: "Next step: take an adaptive skill assessment.",
      });
      router.push("/assessment");
      router.refresh();
    } finally {
      setSelectingRoleId(null);
    }
  }

  async function completeTryModule(roleId: string) {
    setCompletingTryId(roleId);
    await fetchRecommendations({ refresh: true, completedTryModuleRoleId: roleId });
    toast({
      type: "success",
      title: "Starter module completed (+25 XP)",
      description: "Career recommendations re-ranked with your hands-on preference.",
    });
    setCompletingTryId(null);
  }

  const categories = React.useMemo(() => {
    const set = new Set(allRoles.map((r) => r.category));
    return ["all", ...Array.from(set)];
  }, [allRoles]);

  const filteredCatalog = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRoles.filter((r) => {
      if (categoryFilter !== "all" && r.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.roleSkills.some((rs) => rs.skill.name.toLowerCase().includes(q))
      );
    });
  }, [allRoles, searchQuery, categoryFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Career Exploration</h1>
            <OfflineModeBadge show={source === "fallback"} />
          </div>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Discover roles ranked against your real skills, interests, and academic background.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Tabs
            value={tab}
            onValueChange={setTab}
            options={[
              { value: "for-you", label: "For you (AI)" },
              { value: "browse", label: "Browse all roles", badge: allRoles.length },
            ]}
          />
          {tab === "for-you" && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchRecommendations({ refresh: true })}
              disabled={loadingRecs}
            >
              <RefreshCw className={`h-4 w-4 ${loadingRecs ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Re-analyze</span>
            </Button>
          )}
        </div>
      </div>

      {tab === "for-you" ? (
        loadingRecs ? (
          <div className="space-y-4">
            <p className="flex items-center gap-2 text-sm text-[var(--muted-foreground)]">
              <Sparkles className="h-4 w-4 animate-pulse text-[var(--primary)]" />
              Analyzing your skill overlap, interests, and career trajectory…
            </p>
            <div className="grid gap-4 md:grid-cols-2">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-64 w-full" />
              ))}
            </div>
          </div>
        ) : recsError ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
              <p className="text-sm text-red-500">{recsError}</p>
              <Button onClick={() => fetchRecommendations({ refresh: true })}>
                Retry career matching
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-6">
            {overallAdvice && (
              <Card className="border-[var(--primary)]/25 bg-[var(--accent)]/35">
                <CardContent className="flex items-start gap-3 p-5">
                  <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]" />
                  <div>
                    <p className="text-sm font-semibold">AI Advisor Summary</p>
                    <p className="mt-1 text-sm text-[var(--foreground)]">
                      {overallAdvice}
                    </p>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Try-before-you-commit flow for unsure students */}
            {(goalType === "unsure" || tryModules.length > 0) && (
              <Card className="border-dashed border-teal-500/40 bg-teal-500/5">
                <CardHeader className="pb-3">
                  <div className="flex items-center gap-2">
                    <FlaskConical className="h-5 w-5 text-[var(--secondary)]" />
                    <CardTitle className="text-base">
                      Try-Before-You-Commit: Sample your top 2 paths
                    </CardTitle>
                  </div>
                  <CardDescription>
                    Not ready to lock a goal? Complete a short intro & mini-project below to test what the day-to-day feels like and re-rank your matches.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-2">
                  {tryModules.map((mod) => (
                    <div
                      key={mod.roleId}
                      className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--card)] p-4"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-semibold">{mod.roleName}</h4>
                          {mod.completed ? (
                            <Badge variant="success">Completed</Badge>
                          ) : (
                            <Badge variant="secondary">15 min intro</Badge>
                          )}
                        </div>
                        <p className="mt-1.5 text-xs text-[var(--muted-foreground)]">
                          {mod.introSummary}
                        </p>
                        <div className="mt-3 rounded-lg bg-[var(--muted)]/60 p-2.5">
                          <p className="text-xs font-semibold">
                            Starter Task: {mod.miniProjectTitle}
                          </p>
                          <ul className="mt-1 space-y-0.5 text-xs text-[var(--muted-foreground)]">
                            {mod.miniProjectMilestones.map((m) => (
                              <li key={m}>• {m}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                      <div className="mt-3 flex gap-2">
                        <Button
                          size="sm"
                          variant={mod.completed ? "outline" : "secondary"}
                          disabled={mod.completed || completingTryId === mod.roleId}
                          onClick={() => completeTryModule(mod.roleId)}
                        >
                          {completingTryId === mod.roleId && (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          )}
                          <span>
                            {mod.completed ? "Re-ranked" : "Complete intro & re-rank"}
                          </span>
                        </Button>
                        <Link href={`/careers/${mod.roleSlug}`}>
                          <Button size="sm" variant="ghost">
                            Inspect role
                          </Button>
                        </Link>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            <div className="grid gap-5 md:grid-cols-2">
              {careers.map((career) => {
                const isGoal = targetRoleId === career.roleId;
                return (
                  <Card
                    key={career.roleId}
                    className={
                      isGoal ? "border-[var(--primary)] ring-1 ring-[var(--primary)]/30" : ""
                    }
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-center gap-3.5">
                          <ScoreRing value={career.fitScore} label={`${career.roleName} fit`} />
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <CardTitle>{career.roleName}</CardTitle>
                              {isGoal && <Badge variant="primary">Current Goal</Badge>}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <Badge variant="outline">{career.category}</Badge>
                              <Badge variant="secondary">
                                Demand: {career.demandOutlook} (indicative)
                              </Badge>
                            </div>
                          </div>
                        </div>
                        <WhyThisPopover reasoning={career.reasoning} />
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-4">
                      <div>
                        <p className="text-xs font-medium text-[var(--muted-foreground)]">
                          Matched Skills
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {career.matchedSkills.length > 0 ? (
                            career.matchedSkills.slice(0, 5).map((s) => (
                              <Badge key={s} variant="success">
                                <CheckCircle2 className="h-3 w-3" />
                                {s}
                              </Badge>
                            ))
                          ) : (
                            <span className="text-xs text-[var(--muted-foreground)]">
                              Beginner-friendly starting track
                            </span>
                          )}
                        </div>
                      </div>

                      <div>
                        <p className="text-xs font-medium text-[var(--muted-foreground)]">
                          Key Skills to Build
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {career.missingSkills.slice(0, 5).map((s) => (
                            <Badge key={s} variant="outline">
                              {s}
                            </Badge>
                          ))}
                        </div>
                      </div>

                      <div className="rounded-xl bg-[var(--muted)]/50 p-3 text-xs">
                        <p className="font-semibold">First Milestone</p>
                        <p className="mt-0.5 text-[var(--muted-foreground)]">
                          {career.firstMilestone}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-1">
                        <Link href={`/careers/${career.roleSlug}`} className="flex-1">
                          <Button variant="outline" className="w-full">
                            <span>Explore</span>
                            <ArrowRight className="h-4 w-4" />
                          </Button>
                        </Link>
                        <Button
                          className="flex-1"
                          disabled={selectingRoleId === career.roleId}
                          onClick={() => selectGoal(career.roleId, career.roleName)}
                        >
                          {selectingRoleId === career.roleId && (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          )}
                          <span>{isGoal ? "Assess Skills" : "Select as my goal"}</span>
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        )
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="absolute left-3 top-3 h-4 w-4 text-[var(--muted-foreground)]" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search roles or skills (e.g. Kubernetes, React, SQL)..."
                className="pl-9"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                    categoryFilter === cat
                      ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]"
                      : "border-[var(--border)] bg-[var(--card)] hover:bg-[var(--muted)]"
                  }`}
                >
                  {cat === "all" ? "All tracks" : cat}
                </button>
              ))}
            </div>
          </div>

          {loadingCatalog ? (
            <div className="grid gap-4 md:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <Skeleton key={i} className="h-48 w-full" />
              ))}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredCatalog.map((role) => (
                <Card key={role.id} className="flex flex-col justify-between">
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-base">{role.name}</CardTitle>
                      <Badge variant="outline">{role.category}</Badge>
                    </div>
                    <CardDescription className="line-clamp-2">
                      {role.description}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex flex-wrap gap-1">
                      {role.roleSkills.slice(0, 5).map((rs) => (
                        <Badge key={rs.skill.name} variant="default">
                          {rs.skill.name}
                        </Badge>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <Link href={`/careers/${role.slug}`} className="flex-1">
                        <Button variant="outline" size="sm" className="w-full">
                          <Compass className="h-3.5 w-3.5" />
                          Details
                        </Button>
                      </Link>
                      <Button
                        size="sm"
                        className="flex-1"
                        onClick={() => selectGoal(role.id, role.name)}
                      >
                        Set goal
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
