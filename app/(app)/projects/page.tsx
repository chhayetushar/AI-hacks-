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
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/progress";
import { Dialog } from "@/components/ui/dialog";
import { OfflineModeBadge, WhyThisPopover } from "@/components/ai/explainability";
import { useToast } from "@/components/ui/toast";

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
  lockedHint: string | null;
}

export default function ProjectsPage() {
  const { toast } = useToast();
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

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

  async function saveProjectStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!activeProject) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: editStatus,
          githubUrl: editGithub || null,
          notes: editNotes || null,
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

      setProjects((prev) =>
        prev.map((p) =>
          p.id === activeProject.id
            ? { ...p, status: editStatus, githubUrl: editGithub, notes: editNotes }
            : p
        )
      );
      setActiveProject(null);
      toast({
        type: "success",
        title:
          editStatus === "completed"
            ? "Project completed! (+75 XP & skill boost)"
            : "Project tracking saved",
      });
      if (Array.isArray(data.unlockedBadges)) {
        for (const b of data.unlockedBadges) {
          toast({ type: "success", title: `Badge unlocked: ${b.name}` });
        }
      }
      await refreshProjects();
    } finally {
      setSaving(false);
    }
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
            <h1 className="text-2xl font-bold tracking-tight">Portfolio Projects</h1>
            <OfflineModeBadge show={source === "fallback"} />
          </div>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Ordered easiest to hardest for {roleName || "your track"}, targeting your top skill gaps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1">
            {["all", "beginner", "intermediate", "advanced"].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDifficultyFilter(d)}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                  difficultyFilter === d
                    ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]"
                    : "border-[var(--border)] bg-[var(--card)] hover:bg-[var(--muted)]"
                }`}
              >
                {d}
              </button>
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
        <Card className="border-[var(--primary)]/20 bg-[var(--accent)]/30">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
            <div className="flex items-center gap-2">
              {unlockState.unlockedIntermediate ? (
                <Unlock className="h-4 w-4 text-emerald-500" />
              ) : (
                <Lock className="h-4 w-4 text-amber-500" />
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

      <div className="grid gap-5 md:grid-cols-2">
        {visibleProjects.map((proj) => (
          <Card
            key={proj.id}
            className={
              proj.status === "completed"
                ? "border-emerald-500/35"
                : proj.status === "in_progress"
                  ? "border-[var(--primary)]/40"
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
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--muted-foreground)]">
                      <Clock className="h-3 w-3" />~{proj.estimatedHours}h
                    </span>
                  </div>
                  <CardTitle className="text-lg">{proj.title}</CardTitle>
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

              <div className="rounded-xl bg-[var(--muted)]/50 p-3 text-xs">
                <p className="font-semibold">Key Milestones</p>
                <ul className="mt-1 space-y-1 text-[var(--muted-foreground)]">
                  {proj.milestones.slice(0, 3).map((m) => (
                    <li key={m} className="flex items-start gap-1.5">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--secondary)]" />
                      <span>{m}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {proj.lockedHint && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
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
              <h2 className="mt-2 text-xl font-bold">{activeProject.title}</h2>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                {activeProject.portfolioValue}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--muted)]/40 p-3.5">
              <p className="text-xs font-semibold">Suggested Folder Structure</p>
              <pre className="mt-1.5 overflow-x-auto font-mono text-xs text-[var(--foreground)]">
                {activeProject.folderStructure}
              </pre>
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--muted)]/40 p-3.5">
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
              <pre className="mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap font-mono text-xs text-[var(--muted-foreground)]">
                {activeProject.readmeTemplate}
              </pre>
            </div>

            <div className="rounded-xl border border-teal-500/25 bg-teal-500/5 p-3 text-xs">
              <strong>How to present this in your portfolio:</strong> Lead with the problem you solved, mention concrete metrics (MAE/latency/Lighthouse/test coverage), and highlight one design tradeoff you reasoned through.
            </div>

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
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveProject(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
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
