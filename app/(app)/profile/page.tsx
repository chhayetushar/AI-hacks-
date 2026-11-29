"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Plus, RefreshCw, Save, X, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/progress";
import { useToast } from "@/components/ui/toast";
import { DEGREE_OPTIONS, INTEREST_OPTIONS } from "@/lib/validators/profile";
import { cn } from "@/lib/utils";

interface SkillOption {
  id: string;
  name: string;
  category: string;
}

interface RoleOption {
  id: string;
  name: string;
  category: string;
}

const LEVEL_LABELS = ["None", "Beginner", "Intermediate", "Advanced"] as const;

export default function ProfilePage() {
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);

  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [degree, setDegree] = React.useState("B.Tech");
  const [branch, setBranch] = React.useState("");
  const [year, setYear] = React.useState("2nd Year");
  const [college, setCollege] = React.useState("");
  const [interests, setInterests] = React.useState<string[]>([]);
  const [goalType, setGoalType] = React.useState<"known" | "unsure">("unsure");
  const [targetRoleId, setTargetRoleId] = React.useState<string>("");
  const [hoursPerWeek, setHoursPerWeek] = React.useState(10);
  const [timelineWeeks, setTimelineWeeks] = React.useState(12);
  const [learningStyle, setLearningStyle] = React.useState<"videos" | "reading" | "hands-on">("hands-on");
  const [staleFlags, setStaleFlags] = React.useState<Record<string, boolean>>({});
  const [skills, setSkills] = React.useState<
    { skillId?: string; name: string; selfLevel: number; finalScore?: number }[]
  >([]);
  const [customSkill, setCustomSkill] = React.useState("");
  const [skillsCatalog, setSkillsCatalog] = React.useState<SkillOption[]>([]);
  const [rolesCatalog, setRolesCatalog] = React.useState<RoleOption[]>([]);

  React.useEffect(() => {
    Promise.all([
      fetch("/api/profile").then((r) => r.json()),
      fetch("/api/skills").then((r) => r.json()),
      fetch("/api/roles").then((r) => r.json()),
    ])
      .then(([pRes, sRes, rRes]) => {
        if (sRes?.skills) setSkillsCatalog(sRes.skills);
        if (rRes?.roles) setRolesCatalog(rRes.roles);
        if (pRes?.user) {
          setName(pRes.user.name);
          setEmail(pRes.user.email);
        }
        const p = pRes?.profile;
        if (p) {
          setDegree(p.degree || "B.Tech");
          setBranch(p.branch || "");
          setYear(p.year || "2nd Year");
          setCollege(p.college || "");
          setInterests(Array.isArray(p.interests) ? p.interests.map(String) : []);
          setGoalType(p.goalType === "known" ? "known" : "unsure");
          setTargetRoleId(p.targetRoleId || "");
          setHoursPerWeek(p.hoursPerWeek || 10);
          setTimelineWeeks(p.timelineWeeks || 12);
          setLearningStyle(p.learningStyle || "hands-on");
          setStaleFlags((p.staleFlags as Record<string, boolean>) ?? {});
        }
        if (Array.isArray(pRes?.skills)) {
          setSkills(pRes.skills);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          degree,
          branch,
          year,
          college: college || null,
          interests: interests.length > 0 ? interests : ["AI/ML"],
          goalType,
          targetRoleId: goalType === "known" ? targetRoleId || null : null,
          hoursPerWeek,
          timelineWeeks,
          learningStyle,
          skills: skills.map((s) => ({
            skillId: s.skillId,
            name: s.name,
            selfLevel: s.selfLevel,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({
          type: "error",
          title: "Save failed",
          description: data?.error?.message ?? "Please verify all fields.",
        });
        return;
      }
      setStaleFlags((data.profile?.staleFlags as Record<string, boolean>) ?? {});
      toast({
        type: "success",
        title: "Profile updated",
        description: "Your recommendations & gap analysis can now be refreshed.",
      });
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  function toggleInterest(item: string) {
    setInterests((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  }

  function addSkill(item: { id?: string; name: string }) {
    if (skills.some((s) => s.name.toLowerCase() === item.name.toLowerCase())) return;
    setSkills((prev) => [...prev, { skillId: item.id, name: item.name, selfLevel: 1 }]);
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <Skeleton className="h-12 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const isStale = Boolean(staleFlags.careers || staleFlags.gaps || staleFlags.roadmap);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Student Profile</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            {email} — Keep your background, skills, and weekly hours up to date.
          </p>
        </div>
        <Link href="/onboarding">
          <Button variant="outline" size="sm">
            Open step-by-step wizard
          </Button>
        </Link>
      </div>

      {isStale && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="text-sm font-semibold">
                Your recommendations may be outdated
              </p>
              <p className="text-xs text-[var(--muted-foreground)]">
                You recently updated your profile or skills. Refresh career fits, gap analysis, or adapt your roadmap.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/careers">
              <Button size="sm" variant="outline">
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh Careers
              </Button>
            </Link>
            <Link href="/gaps">
              <Button size="sm">Refresh Gaps</Button>
            </Link>
          </div>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Academic & Goal Details</CardTitle>
            <CardDescription>Used to personalize role fits and study pacing.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Name</label>
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Degree</label>
              <Select value={degree} onChange={(e) => setDegree(e.target.value)}>
                {DEGREE_OPTIONS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Branch / Major</label>
              <Input value={branch} onChange={(e) => setBranch(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Year</label>
              <Input value={year} onChange={(e) => setYear(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">College</label>
              <Input value={college} onChange={(e) => setCollege(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Target Role</label>
              <Select
                value={goalType === "unsure" ? "__unsure__" : targetRoleId}
                onChange={(e) => {
                  if (e.target.value === "__unsure__") {
                    setGoalType("unsure");
                    setTargetRoleId("");
                  } else {
                    setGoalType("known");
                    setTargetRoleId(e.target.value);
                  }
                }}
              >
                <option value="__unsure__">I&apos;m not sure yet</option>
                {rolesCatalog.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">
                Hours / Week ({hoursPerWeek}h)
              </label>
              <input
                type="range"
                min={2}
                max={40}
                value={hoursPerWeek}
                onChange={(e) => setHoursPerWeek(Number(e.target.value))}
                className="w-full accent-[var(--primary)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Timeline (Weeks)</label>
              <Input
                type="number"
                min={2}
                max={52}
                value={timelineWeeks}
                onChange={(e) => setTimelineWeeks(Number(e.target.value) || 12)}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Interests & Tracked Skills</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex flex-wrap gap-2">
              {INTEREST_OPTIONS.map((item) => {
                const active = interests.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleInterest(item)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-medium cursor-pointer",
                      active
                        ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]"
                        : "border-[var(--border)] hover:bg-[var(--muted)]"
                    )}
                  >
                    {item}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              {skills.map((sk) => (
                <div
                  key={sk.name}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] px-3 py-2"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{sk.name}</span>
                    {typeof sk.finalScore === "number" && (
                      <Badge variant="outline">Score {Math.round(sk.finalScore)}/100</Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {[0, 1, 2, 3].map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() =>
                          setSkills((prev) =>
                            prev.map((x) =>
                              x.name === sk.name ? { ...x, selfLevel: lvl } : x
                            )
                          )
                        }
                        className={cn(
                          "rounded-md px-2 py-1 text-xs cursor-pointer",
                          sk.selfLevel === lvl
                            ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                            : "bg-[var(--muted)] text-[var(--muted-foreground)]"
                        )}
                      >
                        {LEVEL_LABELS[lvl]}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setSkills((prev) => prev.filter((x) => x.name !== sk.name))
                      }
                      className="ml-1 rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
                      aria-label={`Remove ${sk.name}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <Select
                value=""
                onChange={(e) => {
                  const found = skillsCatalog.find((s) => s.id === e.target.value);
                  if (found) addSkill(found);
                }}
                className="sm:w-64"
              >
                <option value="">+ Add from skill catalog...</option>
                {skillsCatalog.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.category})
                  </option>
                ))}
              </Select>
              <div className="flex flex-1 gap-2">
                <Input
                  value={customSkill}
                  onChange={(e) => setCustomSkill(e.target.value)}
                  placeholder="Or add custom skill..."
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (customSkill.trim()) {
                      addSkill({ name: customSkill.trim() });
                      setCustomSkill("");
                    }
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Add
                </Button>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                <span>Save profile changes</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
