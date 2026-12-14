"use client";

import * as React from "react";
import {
  FolderKanban,
  Clock,
  ExternalLink,
  CheckCircle2,
  Lock,
  Unlock,
  Copy,
  RefreshCw,
  Loader2,
  ShieldCheck,
  AlertTriangle,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress, Skeleton } from "@/components/ui/progress";
import { Dialog } from "@/components/ui/dialog";
import { OfflineModeBadge, WhyThisPopover } from "@/components/ai/explainability";
import { useToast } from "@/components/ui/toast";
import type { StoredRepoAnalysis } from "@/lib/project-analysis-service";

interface ProjectCardItem {
  id: string;
  isSeedProject: boolean;
  title: string;
  description: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  skillsPracticed: string[];
  techStack: string[];
  estimatedHours: number;
  milestones: string[];
  portfolioValue: string;
  whyForYou: string;
  folderStructure: string;
  readmeTemplate: string;
  status: "not_started" | "in_progress" | "completed";
  githubUrl: string;
  notes: string;
  repoAnalysis?: StoredRepoAnalysis | null;
  repoAnalyzedAt?: string | null;
  lockedHint: string | null;
}

const RUBRIC_LABELS: {
  key: keyof NonNullable<StoredRepoAnalysis["rubric"]>;
  label: string;
}[] = [
  { key: "readmeClarity", label: "README Clarity" },
  { key: "structure", label: "Structure & Tests" },
  { key: "activity", label: "Recent Activity" },
  { key: "techRelevance", label: "Role Tech Match" },
];

export default function ProjectsPage() {
  const { toast } = useToast();
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [reanalyzing, setReanalyzing] = React.useState(false);

  const [roleName, setRoleName] = React.useState("");
  const [projects, setProjects] = React.useState<ProjectCardItem[]>([]);
  const [unlockState, setUnlockState] = React.useState<{
    beginnerDone: number;
    intermediateDone: number;
    unlockedIntermediate: boolean;
    unlockedAdvanced: boolean;
  } | null>(null);
  const [source, setSource] = React.useState<"ai" | "cache" | "fallback">("ai");
  const [difficultyFilter, setDifficultyFilter] = React.useState("all");

  const [activeProject, setActiveProject] = React.useState<ProjectCardItem | null>(null);
  const [editStatus, setEditStatus] = React.useState<"not_started" | "in_progress" | "completed">("not_started");
  const [editGithub, setEditGithub] = React.useState("");
  const [editNotes, setEditNotes] = React.useState("");

  React.useEffect(() => {
    let active = true;
    fetch("/api/projects/recommend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    })
      .then((r) => r.json())
      .then((d) => {
        if (!active) return;
        setRoleName(d?.role?.name ?? "");
        setProjects(d?.projects ?? []);
        setUnlockState(d?.unlockState ?? null);
        setSource(d?.source ?? "ai");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function refreshProjects() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/projects/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh: true }),
      });
      const d = await res.json();
      if (res.ok) {
        setProjects(d?.projects ?? []);
        setUnlockState(d?.unlockState ?? null);
        setSource(d?.source ?? "ai");
      }
    } finally {
      setRefreshing(false);
    }
  }

  function openDetail(proj: ProjectCardItem) {
    setActiveProject(proj);
    setEditStatus(proj.status);
    setEditGithub(proj.githubUrl);
    setEditNotes(proj.notes);
  }

  async function submitProjectUpdate(opts?: { reanalyze?: boolean }) {
    if (!activeProject) return;
    const isReanalyze = Boolean(opts?.reanalyze);
    if (isReanalyze) {
      setReanalyzing(true);
    } else {
      setSaving(true);
    }
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: editStatus,
          githubUrl: editGithub || null,
          notes: editNotes || null,
          reanalyze: isReanalyze,
          ...(!activeProject.isSeedProject
            ? {
                customProject: {
                  title: activeProject.title,
                  difficulty: activeProject.difficulty,
                  skillsPracticed: activeProject.skillsPracticed,
                  techStack: activeProject.techStack,
                  estimatedHours: activeProject.estimatedHours,
                },
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({
          type: "error",
          title: "Save failed",
          description: data?.error?.message ?? "Could not update project.",
        });
        return;
      }

      const nextRepoAnalysis =
        (data.userProject?.repoAnalysis as StoredRepoAnalysis | null | undefined) ??
        null;
      const nextAnalyzedAt =
        (data.userProject?.repoAnalyzedAt as string | null | undefined) ?? null;

      setProjects((prev) =>
        prev.map((p) =>
          p.id === activeProject.id
            ? {
                ...p,
                status: editStatus,
                githubUrl: editGithub,
                notes: editNotes,
                repoAnalysis: nextRepoAnalysis,
                repoAnalyzedAt: nextAnalyzedAt,
              }
            : p
        )
      );

      if (isReanalyze) {
        setActiveProject((prev) =>
          prev
            ? {
                ...prev,
                status: editStatus,
                githubUrl: editGithub,
                notes: editNotes,
                repoAnalysis: nextRepoAnalysis,
                repoAnalyzedAt: nextAnalyzedAt,
              }
            : null
        );
        toast({
          type: nextRepoAnalysis?.status === "verified" ? "success" : "info",
          title:
            nextRepoAnalysis?.status === "verified"
              ? `Repository verified (${nextRepoAnalysis.qualityScore}/100)`
              : "Repository check finished",
          description: nextRepoAnalysis?.errorMessage,
        });
      } else {
        setActiveProject(null);
        toast({
          type: "success",
          title:
            editStatus === "completed"
              ? "Project completed! (+75 XP & skill boost)"
              : "Project tracking saved",
          description:
            nextRepoAnalysis?.status === "verified"
              ? `GitHub repo verified (${nextRepoAnalysis.qualityScore}/100)`
              : nextRepoAnalysis?.errorMessage,
        });
      }

      if (Array.isArray(data.unlockedBadges)) {
        for (const b of data.unlockedBadges) {
          toast({ type: "success", title: `Badge unlocked: ${b.name}` });
        }
      }
      await refreshProjects();
    } finally {
      setSaving(false);
      setReanalyzing(false);
    }
  }

  async function saveProjectStatus(e: React.FormEvent) {
    e.preventDefault();
    await submitProjectUpdate({ reanalyze: false });
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-64" />
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-64 w-full" />
          ))}
        </div>
      </div>
    );
  }

  const visibleProjects = projects.filter(
    (p) => difficultyFilter === "all" || p.difficulty === difficultyFilter
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">Portfolio Projects</h1>
            <OfflineModeBadge show={source === "fallback"} />
          </div>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Ordered easiest to hardest for {roleName || "your track"}, targeting your top skill gaps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1.5">
            {["all", "beginner", "intermediate", "advanced"].map((d) => (
              <Button
                key={d}
                type="button"
                size="sm"
                variant={difficultyFilter === d ? "default" : "outline"}
                onClick={() => setDifficultyFilter(d)}
                className="rounded-full capitalize"
              >
                {d}
              </Button>
            ))}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={refreshProjects}
            disabled={refreshing}
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
        </div>
      </div>

      {/* Unlock Progression Banner */}
      {unlockState && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5 text-xs">
            <div className="flex items-center gap-2">
              {unlockState.unlockedIntermediate ? (
                <Unlock className="h-4 w-4 shrink-0 text-[var(--primary)]" />
              ) : (
                <Lock className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
              )}
              <span>
                <strong>Level Progression:</strong>{" "}
                {unlockState.unlockedIntermediate
                  ? "Intermediate tier unlocked!"
                  : "Complete 1 Beginner project to unlock Intermediate bonus."}{" "}
                {unlockState.unlockedAdvanced
                  ? "Advanced capstones unlocked!"
                  : "• Complete 1 Intermediate project for Capstone readiness."}
              </span>
            </div>
            <Badge variant="primary">
              {projects.filter((p) => p.status === "completed").length} Completed
            </Badge>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        {visibleProjects.map((proj) => (
          <Card
            key={proj.id}
            className={
              proj.status === "completed" || proj.status === "in_progress"
                ? "border-[var(--primary)]"
                : ""
            }
          >
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant={
                        proj.difficulty === "beginner"
                          ? "success"
                          : proj.difficulty === "intermediate"
                            ? "warning"
                            : "primary"
                      }
                      className="capitalize"
                    >
                      {proj.difficulty}
                    </Badge>
                    <Badge
                      variant={
                        proj.status === "completed"
                          ? "success"
                          : proj.status === "in_progress"
                            ? "secondary"
                            : "outline"
                      }
                    >
                      {proj.status === "completed"
                        ? "Completed"
                        : proj.status === "in_progress"
                          ? "In progress"
                          : "Not started"}
                    </Badge>
                    {proj.repoAnalysis?.status === "verified" && (
                      <Badge variant="success">
                        <ShieldCheck className="h-3 w-3" />
                        Verified repo ({proj.repoAnalysis.qualityScore ?? 0}/100)
                      </Badge>
                    )}
                    {proj.repoAnalysis?.status === "not_found" && (
                      <Badge variant="outline">Repo unavailable</Badge>
                    )}
                    {proj.repoAnalysis?.status === "rate_limited" && (
                      <Badge variant="outline">Check rate-limited</Badge>
                    )}
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--muted-foreground)]">
                      <Clock className="h-3 w-3" />~{proj.estimatedHours}h
                    </span>
                  </div>
                  <CardTitle>{proj.title}</CardTitle>
                </div>
                <WhyThisPopover title="Why this project" reasoning={proj.whyForYou} />
              </div>
              <CardDescription>{proj.description}</CardDescription>
            </CardHeader>

            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {proj.skillsPracticed.slice(0, 5).map((s) => (
                  <Badge key={s} variant="default">
                    {s}
                  </Badge>
                ))}
                {proj.techStack.slice(0, 3).map((t) => (
                  <Badge key={t} variant="outline">
                    {t}
                  </Badge>
                ))}
              </div>

              <div className="rounded-xl bg-[var(--muted)] p-3.5 text-xs">
                <p className="font-semibold">Key Milestones</p>
                <ul className="mt-1 space-y-1 text-[var(--muted-foreground)]">
                  {proj.milestones.slice(0, 3).map((m) => (
                    <li key={m} className="flex items-start gap-1.5">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
                      <span>{m}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {proj.lockedHint && (
                <p className="text-xs text-[var(--muted-foreground)]">
                  Tip: {proj.lockedHint}
                </p>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                {proj.githubUrl ? (
                  <a
                    href={proj.githubUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary)] hover:underline"
                  >
                    <span>GitHub Repo</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : (
                  <span className="text-xs text-[var(--muted-foreground)]">
                    Includes folder structure & README template
                  </span>
                )}
                <Button size="sm" onClick={() => openDetail(proj)}>
                  <FolderKanban className="h-3.5 w-3.5" />
                  <span>Inspect & Track</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Project Detail & Tracker Modal */}
      <Dialog
        open={Boolean(activeProject)}
        onOpenChange={(open) => !open && setActiveProject(null)}
      >
        {activeProject && (
          <div className="space-y-4">
            <div>
              <Badge className="capitalize">{activeProject.difficulty}</Badge>
              <h2 className="mt-2 text-xl font-semibold">{activeProject.title}</h2>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                {activeProject.portfolioValue}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--muted)] p-4">
              <p className="text-xs font-semibold">Suggested Folder Structure</p>
              <pre className="mt-1.5 overflow-x-auto font-sans text-xs text-[var(--foreground)]">
                {activeProject.folderStructure}
              </pre>
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--muted)] p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold">Portfolio README Template</p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    navigator.clipboard?.writeText(activeProject.readmeTemplate);
                    toast({ type: "success", title: "README template copied!" });
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </Button>
              </div>
              <pre className="mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap font-sans text-xs text-[var(--muted-foreground)]">
                {activeProject.readmeTemplate}
              </pre>
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--accent)] p-3.5 text-xs text-[var(--foreground)]">
              <strong>How to present this in your portfolio:</strong> Lead with the problem you solved, mention real repository evidence, and highlight one design tradeoff you reasoned through.
            </div>

            {/* GitHub Portfolio Verification & Analysis Panel */}
            {(reanalyzing || saving || activeProject.repoAnalysis) && (
              <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--muted)] p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {activeProject.repoAnalysis?.status === "verified" ? (
                      <>
                        <Badge variant="success">
                          <ShieldCheck className="h-3 w-3" />
                          Verified repo
                        </Badge>
                        <Badge variant="primary">
                          Quality Score: {activeProject.repoAnalysis.qualityScore ?? 0}/100
                        </Badge>
                      </>
                    ) : (
                      <span className="font-semibold text-[var(--foreground)]">
                        GitHub Portfolio Check
                      </span>
                    )}
                  </div>
                  {editGithub.trim() && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={reanalyzing || saving}
                      onClick={() => submitProjectUpdate({ reanalyze: true })}
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${reanalyzing ? "animate-spin" : ""}`}
                      />
                      <span>{reanalyzing ? "Analyzing…" : "Re-analyze"}</span>
                    </Button>
                  )}
                </div>

                {(reanalyzing || (saving && editGithub.trim())) && (
                  <p className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--primary)]" />
                    Inspecting repository commits, languages, tests, and README on GitHub…
                  </p>
                )}

                {!reanalyzing && activeProject.repoAnalysis?.status === "rate_limited" && (
                  <div className="flex items-start gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
                    <div className="space-y-1">
                      <p className="font-semibold">Rate-limited</p>
                      <p className="text-[var(--muted-foreground)]">
                        {activeProject.repoAnalysis.errorMessage ??
                          "Rate limit reached. Try re-analyzing shortly."}
                      </p>
                    </div>
                  </div>
                )}

                {!reanalyzing && activeProject.repoAnalysis?.status === "not_found" && (
                  <div className="flex items-start gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
                    <div className="space-y-1">
                      <p className="font-semibold">Repository not found or private</p>
                      <p className="text-[var(--muted-foreground)]">
                        {activeProject.repoAnalysis.errorMessage}
                      </p>
                    </div>
                  </div>
                )}

                {!reanalyzing &&
                  (activeProject.repoAnalysis?.status === "invalid_github_url" ||
                    activeProject.repoAnalysis?.status === "error") && (
                    <div className="flex items-start gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
                      <p className="text-[var(--muted-foreground)]">
                        {activeProject.repoAnalysis.errorMessage}
                      </p>
                    </div>
                  )}

                {!reanalyzing && activeProject.repoAnalysis?.status === "verified" && (
                  <div className="space-y-3">
                    {activeProject.repoAnalysis.repoMetrics && (
                      <p className="text-[var(--muted-foreground)]">
                        {activeProject.repoAnalysis.repoMetrics.primaryLanguage ?? "Repo"} •{" "}
                        {activeProject.repoAnalysis.repoMetrics.recentCommitCount} commits (90d) •{" "}
                        {activeProject.repoAnalysis.repoMetrics.stars} stars •{" "}
                        {activeProject.repoAnalysis.repoMetrics.forks} forks
                      </p>
                    )}

                    {activeProject.repoAnalysis.rubric && (
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {RUBRIC_LABELS.map(({ key, label }) => {
                          const val =
                            activeProject.repoAnalysis?.rubric?.[key] ?? 0;
                          return (
                            <div
                              key={key}
                              className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2.5"
                            >
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium">{label}</span>
                                <span className="font-semibold text-[var(--primary)]">
                                  {val}/25
                                </span>
                              </div>
                              <Progress value={(val / 25) * 100} className="mt-1.5 h-1.5" />
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {activeProject.repoAnalysis.detectedStack &&
                      activeProject.repoAnalysis.detectedStack.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {activeProject.repoAnalysis.detectedStack.map((tech) => (
                            <Badge key={tech} variant="outline">
                              {tech}
                            </Badge>
                          ))}
                        </div>
                      )}

                    <div className="grid gap-3 sm:grid-cols-2">
                      {activeProject.repoAnalysis.strengths && (
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3">
                          <p className="font-semibold text-[var(--foreground)]">Strengths</p>
                          <ul className="mt-1 space-y-1 text-[var(--muted-foreground)]">
                            {activeProject.repoAnalysis.strengths.map((s) => (
                              <li key={s}>• {s}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {activeProject.repoAnalysis.improvements && (
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3">
                          <p className="font-semibold text-[var(--foreground)]">Improvements</p>
                          <ul className="mt-1 space-y-1 text-[var(--muted-foreground)]">
                            {activeProject.repoAnalysis.improvements.map((imp) => (
                              <li key={imp}>• {imp}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>

                    {activeProject.repoAnalysis.resumeBullets &&
                      activeProject.repoAnalysis.resumeBullets.length > 0 && (
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--foreground)]">
                              <Sparkles className="h-3.5 w-3.5 text-[var(--primary)]" />
                              Repo-Grounded Resume Bullets
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                const bulletsText =
                                  activeProject.repoAnalysis?.resumeBullets
                                    ?.map((b) => `• ${b}`)
                                    .join("\n") ?? "";
                                navigator.clipboard?.writeText(bulletsText);
                                toast({
                                  type: "success",
                                  title: "Resume bullets copied!",
                                });
                              }}
                            >
                              <Copy className="h-3.5 w-3.5" />
                              Copy
                            </Button>
                          </div>
                          <ul className="mt-1.5 space-y-1 text-[var(--muted-foreground)]">
                            {activeProject.repoAnalysis.resumeBullets.map((b) => (
                              <li key={b}>• {b}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                  </div>
                )}
              </div>
            )}

            <form onSubmit={saveProjectStatus} className="space-y-3 border-t border-[var(--border)] pt-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium">Project Status</label>
                  <Select
                    value={editStatus}
                    onChange={(e) =>
                      setEditStatus(
                        e.target.value as "not_started" | "in_progress" | "completed"
                      )
                    }
                  >
                    <option value="not_started">Not started</option>
                    <option value="in_progress">In progress</option>
                    <option value="completed">Completed (+75 XP & skill boost)</option>
                  </Select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">
                    GitHub Repo URL (optional)
                  </label>
                  <Input
                    type="url"
                    value={editGithub}
                    onChange={(e) => setEditGithub(e.target.value)}
                    placeholder="https://github.com/username/project"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">
                  Results & Learnings Notes
                </label>
                <Textarea
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Write down benchmark results, challenges solved, or resume highlights..."
                />
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                {editGithub.trim() && !activeProject.repoAnalysis && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving || reanalyzing}
                    onClick={() => submitProjectUpdate({ reanalyze: true })}
                  >
                    <RefreshCw className={`h-4 w-4 ${reanalyzing ? "animate-spin" : ""}`} />
                    <span>{reanalyzing ? "Analyzing…" : "Analyze Repo"}</span>
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveProject(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={saving || reanalyzing}>
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save Project
                </Button>
              </div>
            </form>
          </div>
        )}
      </Dialog>
    </div>
  );
}
