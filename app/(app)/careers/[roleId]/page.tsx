"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Briefcase,
  Wrench,
  FolderKanban,
  GitCompare,
  Loader2,
  ClipboardCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress, Skeleton } from "@/components/ui/progress";
import { Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";

interface RoleDetail {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  dayInLife: string;
  demandOutlook: string;
  entryTitles: string[];
  tools: string[];
  roleSkills: {
    requiredLevel: number;
    weight: number;
    skill: { id: string; name: string; slug: string; category: string };
  }[];
}

interface SampleProject {
  id: string;
  title: string;
  difficulty: string;
  hours: number;
  portfolioValue: string;
}

export default function RoleDetailPage() {
  const params = useParams<{ roleId: string }>();
  const router = useRouter();
  const { toast } = useToast();

  const [role, setRole] = React.useState<RoleDetail | null>(null);
  const [projects, setProjects] = React.useState<SampleProject[]>([]);
  const [allRoles, setAllRoles] = React.useState<RoleDetail[]>([]);
  const [compareRoleId, setCompareRoleId] = React.useState<string>("");
  const [loading, setLoading] = React.useState(true);
  const [settingGoal, setSettingGoal] = React.useState(false);

  React.useEffect(() => {
    Promise.all([
      fetch(`/api/roles/${params.roleId}`).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/roles").then((r) => r.json()),
    ])
      .then(([detailRes, listRes]) => {
        if (detailRes?.role) setRole(detailRes.role);
        if (detailRes?.projects) setProjects(detailRes.projects);
        const list = (listRes?.roles ?? []) as RoleDetail[];
        setAllRoles(list);
        const other = list.find((r) => r.id !== detailRes?.role?.id);
        if (other) setCompareRoleId(other.id);
      })
      .finally(() => setLoading(false));
  }, [params.roleId]);

  async function selectGoalAndAssess() {
    if (!role) return;
    setSettingGoal(true);
    try {
      const res = await fetch("/api/profile/goal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleId: role.id }),
      });
      if (!res.ok) {
        toast({ type: "error", title: "Could not set target role" });
        return;
      }
      toast({
        type: "success",
        title: `Target role set to ${role.name}`,
        description: "Starting skill assessment.",
      });
      router.push("/assessment");
      router.refresh();
    } finally {
      setSettingGoal(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (!role) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <p className="text-sm text-[var(--muted-foreground)]">Role not found.</p>
          <Link href="/careers" className="mt-4 inline-block">
            <Button variant="outline">Back to Careers</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const compareRole = allRoles.find((r) => r.id === compareRoleId);
  const currentSkillSet = new Set(role.roleSkills.map((rs) => rs.skill.name));
  const compareSkillSet = new Set(
    (compareRole?.roleSkills ?? []).map((rs) => rs.skill.name)
  );
  const sharedSkills = Array.from(currentSkillSet).filter((s) =>
    compareSkillSet.has(s)
  );
  const uniqueToCurrent = Array.from(currentSkillSet).filter(
    (s) => !compareSkillSet.has(s)
  );
  const uniqueToCompare = Array.from(compareSkillSet).filter(
    (s) => !currentSkillSet.has(s)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/careers"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Career Exploration
        </Link>
        <Button onClick={selectGoalAndAssess} disabled={settingGoal}>
          {settingGoal ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ClipboardCheck className="h-4 w-4" />
          )}
          <span>Select as goal & Start assessment</span>
        </Button>
      </div>

      {/* Role Hero */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge>{role.category}</Badge>
            <Badge variant="secondary">
              Demand: {role.demandOutlook} (indicative)
            </Badge>
          </div>
          <CardTitle className="mt-2 text-2xl">{role.name}</CardTitle>
          <CardDescription className="text-base">{role.description}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 md:grid-cols-2">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--muted)]/40 p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Briefcase className="h-4 w-4 text-[var(--primary)]" />
              Day in the Life
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
              {role.dayInLife}
            </p>
          </div>
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold">Entry-Level Job Titles</h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {role.entryTitles.map((t) => (
                  <Badge key={t} variant="outline">
                    {t}
                  </Badge>
                ))}
              </div>
            </div>
            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                <Wrench className="h-4 w-4 text-[var(--secondary)]" />
                Typical Tools
              </h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {role.tools.map((t) => (
                  <Badge key={t} variant="default">
                    {t}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Required Skills */}
      <Card>
        <CardHeader>
          <CardTitle>Required Skills & Target Proficiency</CardTitle>
          <CardDescription>
            Weighted benchmarks used in your readiness score and gap analysis.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          {role.roleSkills.map((rs) => (
            <div
              key={rs.skill.id}
              className="rounded-xl border border-[var(--border)] p-3.5"
            >
              <div className="mb-1.5 flex items-center justify-between text-sm">
                <span className="font-medium">{rs.skill.name}</span>
                <span className="text-xs font-semibold text-[var(--primary)]">
                  Target {rs.requiredLevel}/100
                </span>
              </div>
              <Progress value={rs.requiredLevel} />
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Side-by-side comparison */}
      {compareRole && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <GitCompare className="h-5 w-5 text-[var(--primary)]" />
                  Compare with another role
                </CardTitle>
                <CardDescription>
                  See overlapping foundations vs unique skill requirements side by side.
                </CardDescription>
              </div>
              <Select
                value={compareRoleId}
                onChange={(e) => setCompareRoleId(e.target.value)}
                className="w-64"
                aria-label="Select role to compare"
              >
                {allRoles
                  .filter((r) => r.id !== role.id)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </Select>
            </div>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-[var(--border)] p-4">
              <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                Shared Skills ({sharedSkills.length})
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {sharedSkills.map((s) => (
                  <Badge key={s} variant="success">
                    {s}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] p-4">
              <p className="text-xs font-semibold text-[var(--primary)]">
                Unique to {role.name} ({uniqueToCurrent.length})
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {uniqueToCurrent.map((s) => (
                  <Badge key={s} variant="default">
                    {s}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] p-4">
              <p className="text-xs font-semibold text-[var(--secondary)]">
                Unique to {compareRole.name} ({uniqueToCompare.length})
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {uniqueToCompare.map((s) => (
                  <Badge key={s} variant="secondary">
                    {s}
                  </Badge>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Common Portfolio Projects */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FolderKanban className="h-5 w-5 text-[var(--secondary)]" />
            Portfolio Projects for {role.name}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <div
              key={p.id}
              className="rounded-xl border border-[var(--border)] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <Badge variant="outline" className="capitalize">
                  {p.difficulty}
                </Badge>
                <span className="text-xs text-[var(--muted-foreground)]">
                  ~{p.hours}h
                </span>
              </div>
              <h4 className="mt-2 font-semibold">{p.title}</h4>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                {p.portfolioValue}
              </p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
