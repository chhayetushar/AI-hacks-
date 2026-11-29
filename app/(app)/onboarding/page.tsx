"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  GraduationCap,
  Heart,
  Wrench,
  Compass,
  Clock,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  Plus,
  Search,
  Loader2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Progress, Skeleton } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { DEGREE_OPTIONS, INTEREST_OPTIONS } from "@/lib/validators/profile";
import { cn } from "@/lib/utils";

interface SkillOption {
  id: string;
  name: string;
  slug: string;
  category: string;
  aliases?: string[];
}

interface RoleOption {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
}

const STEP_META = [
  { num: 1, title: "Education", icon: GraduationCap },
  { num: 2, title: "Interests", icon: Heart },
  { num: 3, title: "Skills", icon: Wrench },
  { num: 4, title: "Goal", icon: Compass },
  { num: 5, title: "Availability", icon: Clock },
  { num: 6, title: "Review", icon: CheckCircle2 },
];

const LEVEL_LABELS = ["None", "Beginner", "Intermediate", "Advanced"] as const;

export default function OnboardingPage() {
  const router = useRouter();
  const { toast } = useToast();

  const [loadingInitial, setLoadingInitial] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [step, setStep] = React.useState(1);
  const [error, setError] = React.useState<string | null>(null);

  const [skillsCatalog, setSkillsCatalog] = React.useState<SkillOption[]>([]);
  const [rolesCatalog, setRolesCatalog] = React.useState<RoleOption[]>([]);

  const [degree, setDegree] = React.useState("B.Tech");
  const [branch, setBranch] = React.useState("");
  const [year, setYear] = React.useState("2nd Year");
  const [college, setCollege] = React.useState("");
  const [graduationYear, setGraduationYear] = React.useState("2028");

  const [interests, setInterests] = React.useState<string[]>([]);
  const [customInterest, setCustomInterest] = React.useState("");

  const [skillQuery, setSkillQuery] = React.useState("");
  const [customSkillName, setCustomSkillName] = React.useState("");
  const [ratedSkills, setRatedSkills] = React.useState<
    { skillId?: string; name: string; selfLevel: number }[]
  >([]);

  const [goalType, setGoalType] = React.useState<"known" | "unsure">("unsure");
  const [targetRoleId, setTargetRoleId] = React.useState<string>("");

  const [hoursPerWeek, setHoursPerWeek] = React.useState(10);
  const [timelineWeeks, setTimelineWeeks] = React.useState(12);
  const [learningStyle, setLearningStyle] = React.useState<"videos" | "reading" | "hands-on">("hands-on");

  React.useEffect(() => {
    Promise.all([
      fetch("/api/profile").then((r) => r.json()),
      fetch("/api/skills").then((r) => r.json()),
      fetch("/api/roles").then((r) => r.json()),
    ])
      .then(([profileRes, skillsRes, rolesRes]) => {
        if (skillsRes?.skills) setSkillsCatalog(skillsRes.skills);
        if (rolesRes?.roles) setRolesCatalog(rolesRes.roles);

        const p = profileRes?.profile;
        if (p) {
          if (p.degree) setDegree(p.degree);
          if (p.branch) setBranch(p.branch);
          if (p.year) setYear(p.year);
          if (p.college) setCollege(p.college);
          if (p.graduationYear) setGraduationYear(String(p.graduationYear));
          if (Array.isArray(p.interests)) {
            setInterests(p.interests.map(String));
          }
          if (p.goalType === "known" || p.goalType === "unsure") {
            setGoalType(p.goalType);
          }
          if (p.targetRoleId) setTargetRoleId(p.targetRoleId);
          if (p.hoursPerWeek) setHoursPerWeek(p.hoursPerWeek);
          if (p.timelineWeeks) setTimelineWeeks(p.timelineWeeks);
          if (p.learningStyle) setLearningStyle(p.learningStyle);
          if (p.onboardingStep && !p.completed) {
            setStep(Math.max(1, Math.min(6, p.onboardingStep)));
          }
        }
        if (Array.isArray(profileRes?.skills) && profileRes.skills.length > 0) {
          setRatedSkills(
            profileRes.skills.map(
              (s: { skillId: string; name: string; selfLevel: number }) => ({
                skillId: s.skillId,
                name: s.name,
                selfLevel: s.selfLevel,
              })
            )
          );
        }
      })
      .catch(() => {
        toast({
          type: "error",
          title: "Could not load onboarding data",
          description: "Please refresh the page.",
        });
      })
      .finally(() => setLoadingInitial(false));
  }, [toast]);

  const filteredSkills = React.useMemo(() => {
    const q = skillQuery.trim().toLowerCase();
    if (!q) return skillsCatalog.slice(0, 18);
    return skillsCatalog
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.category.toLowerCase().includes(q) ||
          (s.aliases ?? []).some((a) => a.toLowerCase().includes(q))
      )
      .slice(0, 20);
  }, [skillsCatalog, skillQuery]);

  function toggleInterest(label: string) {
    setInterests((prev) =>
      prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]
    );
  }

  function setSkillRating(skill: { id?: string; name: string }, level: number) {
    setRatedSkills((prev) => {
      const idx = prev.findIndex(
        (p) => p.name.toLowerCase() === skill.name.toLowerCase()
      );
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], selfLevel: level };
        return copy;
      }
      return [...prev, { skillId: skill.id, name: skill.name, selfLevel: level }];
    });
  }

  function removeRatedSkill(name: string) {
    setRatedSkills((prev) =>
      prev.filter((p) => p.name.toLowerCase() !== name.toLowerCase())
    );
  }

  function addCustomSkill() {
    const trimmed = customSkillName.trim();
    if (!trimmed) return;
    setSkillRating({ name: trimmed }, 1);
    setCustomSkillName("");
  }

  async function handleNext() {
    setError(null);
    let payload: Record<string, unknown>;

    if (step === 1) {
      if (!branch.trim()) {
        setError("Please enter your branch or field of study.");
        return;
      }
      payload = {
        step: 1,
        degree,
        branch: branch.trim(),
        year,
        college: college.trim(),
        graduationYear: graduationYear ? Number(graduationYear) : null,
      };
    } else if (step === 2) {
      if (interests.length === 0 && !customInterest.trim()) {
        setError("Select at least one area of interest.");
        return;
      }
      payload = {
        step: 2,
        interests:
          interests.length > 0 ? interests : [customInterest.trim()],
        customInterest: customInterest.trim(),
      };
    } else if (step === 3) {
      payload = {
        step: 3,
        skills: ratedSkills,
      };
    } else if (step === 4) {
      if (goalType === "known" && !targetRoleId) {
        setError("Pick a target role or select 'I'm not sure yet'.");
        return;
      }
      payload = {
        step: 4,
        goalType,
        targetRoleId: goalType === "known" ? targetRoleId : null,
      };
    } else if (step === 5) {
      payload = {
        step: 5,
        hoursPerWeek,
        timelineWeeks,
        learningStyle,
      };
    } else {
      payload = {
        step: 6,
        completed: true,
      };
    }

    setSaving(true);
    try {
      const res = await fetch("/api/profile/onboarding-step", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Please review your inputs.");
        return;
      }

      if (step < 6) {
        setStep(step + 1);
      } else {
        toast({
          type: "success",
          title: "Profile saved!",
          description:
            goalType === "unsure"
              ? "Let's explore AI career matches tailored for you."
              : "Let's calibrate your skills with a quick assessment.",
        });
        router.push(goalType === "unsure" ? "/careers" : "/assessment");
        router.refresh();
      }
    } catch {
      setError("Network error while saving step.");
    } finally {
      setSaving(false);
    }
  }

  if (loadingInitial) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  const selectedRole = rolesCatalog.find((r) => r.id === targetRoleId);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">
          Personalize your PathFinder journey
        </h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Saved automatically after every step. You can edit any detail later.
        </p>
      </div>

      {/* Stepper indicator */}
      <div className="space-y-3">
        <Progress value={(step / 6) * 100} label={`Step ${step} of 6`} />
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {STEP_META.map((s) => {
            const Icon = s.icon;
            const active = s.num === step;
            const done = s.num < step;
            return (
              <Button
                key={s.num}
                type="button"
                size="sm"
                variant={active ? "default" : done ? "secondary" : "outline"}
                onClick={() => s.num <= step && setStep(s.num)}
                className="justify-center"
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{s.title}</span>
              </Button>
            );
          })}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            Step {step} of 6: {STEP_META[step - 1].title}
          </CardTitle>
          <CardDescription>
            {step === 1 && "Tell us about your current academic background."}
            {step === 2 && "Select the tech domains that genuinely excite you."}
            {step === 3 &&
              "Rate skills you've already touched so your roadmap skips basics you know."}
            {step === 4 &&
              "Already have a role in mind, or still figuring it out?"}
            {step === 5 &&
              "Be honest about your weekly study hours so your plan stays realistic."}
            {step === 6 && "Review your baseline profile before launching your plan."}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          {step === 1 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="degree" className="mb-1.5 block text-xs font-medium">
                  Degree *
                </label>
                <Select
                  id="degree"
                  value={degree}
                  onChange={(e) => setDegree(e.target.value)}
                >
                  {DEGREE_OPTIONS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label htmlFor="year" className="mb-1.5 block text-xs font-medium">
                  Current Year / Semester *
                </label>
                <Select
                  id="year"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                >
                  {[
                    "1st Year",
                    "2nd Year",
                    "3rd Year",
                    "4th Year / Final Year",
                    "Fresh Graduate",
                  ].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="branch" className="mb-1.5 block text-xs font-medium">
                  Branch / Major *
                </label>
                <Input
                  id="branch"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="e.g. Computer Science & Engineering, IT, ECE"
                />
              </div>
              <div>
                <label htmlFor="college" className="mb-1.5 block text-xs font-medium">
                  College / University (optional)
                </label>
                <Input
                  id="college"
                  value={college}
                  onChange={(e) => setCollege(e.target.value)}
                  placeholder="e.g. NIT Innovation Institute"
                />
              </div>
              <div>
                <label htmlFor="gradYear" className="mb-1.5 block text-xs font-medium">
                  Expected Graduation Year
                </label>
                <Input
                  id="gradYear"
                  type="number"
                  min={2020}
                  max={2035}
                  value={graduationYear}
                  onChange={(e) => setGraduationYear(e.target.value)}
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {INTEREST_OPTIONS.map((item) => {
                  const selected = interests.includes(item);
                  return (
                    <Button
                      key={item}
                      type="button"
                      size="sm"
                      variant={selected ? "default" : "outline"}
                      onClick={() => toggleInterest(item)}
                      className="rounded-full"
                    >
                      {item}
                    </Button>
                  );
                })}
              </div>
              <div>
                <label htmlFor="customInterest" className="mb-1.5 block text-xs font-medium">
                  Anything else? (optional)
                </label>
                <Input
                  id="customInterest"
                  value={customInterest}
                  onChange={(e) => setCustomInterest(e.target.value)}
                  placeholder="e.g. FinTech, HealthTech, Open Source, Robotics"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              {ratedSkills.length > 0 && (
                <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--muted)] p-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                    Your Rated Skills ({ratedSkills.length})
                  </p>
                  <div className="space-y-2">
                    {ratedSkills.map((sk) => (
                      <div
                        key={sk.name}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2"
                      >
                        <span className="text-sm font-medium">{sk.name}</span>
                        <div className="flex items-center gap-1.5">
                          {[0, 1, 2, 3].map((lvl) => (
                            <Button
                              key={lvl}
                              type="button"
                              size="sm"
                              variant={sk.selfLevel === lvl ? "default" : "secondary"}
                              onClick={() => setSkillRating({ id: sk.skillId, name: sk.name }, lvl)}
                            >
                              {LEVEL_LABELS[lvl]}
                            </Button>
                          ))}
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            onClick={() => removeRatedSkill(sk.name)}
                            aria-label={`Remove ${sk.name}`}
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <div className="relative">
                  <Search className="absolute left-3 top-3 h-4 w-4 text-[var(--muted-foreground)]" />
                  <Input
                    value={skillQuery}
                    onChange={(e) => setSkillQuery(e.target.value)}
                    placeholder="Search 90+ skills (e.g. Python, React, SQL, Docker)..."
                    className="pl-9"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {filteredSkills.map((sk) => {
                    const already = ratedSkills.some(
                      (r) => r.name.toLowerCase() === sk.name.toLowerCase()
                    );
                    return (
                      <Button
                        key={sk.id}
                        type="button"
                        size="sm"
                        variant={already ? "secondary" : "outline"}
                        onClick={() => setSkillRating(sk, already ? 2 : 1)}
                        className={cn(
                          "rounded-full",
                          already && "border-[var(--primary)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                        )}
                      >
                        <Plus className="h-3 w-3" />
                        <span>{sk.name}</span>
                      </Button>
                    );
                  })}
                </div>
              </div>

              <div className="flex gap-2">
                <Input
                  value={customSkillName}
                  onChange={(e) => setCustomSkillName(e.target.value)}
                  placeholder="Add a custom skill not listed above..."
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomSkill();
                    }
                  }}
                />
                <Button type="button" variant="outline" onClick={addCustomSkill}>
                  Add skill
                </Button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setGoalType("unsure")}
                  className={cn(
                    "rounded-xl border p-4 text-left cursor-pointer",
                    goalType === "unsure"
                      ? "border-[var(--primary)] bg-[var(--accent)]"
                      : "border-[var(--border)] bg-[var(--card)] hover:bg-[var(--muted)]"
                  )}
                >
                  <p className="text-sm font-semibold">I&apos;m not sure yet</p>
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    Get AI-ranked career matches + 15-minute try-before-you-commit intro modules.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setGoalType("known")}
                  className={cn(
                    "rounded-xl border p-4 text-left cursor-pointer",
                    goalType === "known"
                      ? "border-[var(--primary)] bg-[var(--accent)]"
                      : "border-[var(--border)] bg-[var(--card)] hover:bg-[var(--muted)]"
                  )}
                >
                  <p className="text-sm font-semibold">I have a target role</p>
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    Pick your target track below and jump straight to skill calibration & gaps.
                  </p>
                </button>
              </div>

              {goalType === "known" && (
                <div className="grid max-h-72 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
                  {rolesCatalog.map((role) => {
                    const active = targetRoleId === role.id;
                    return (
                      <button
                        key={role.id}
                        type="button"
                        onClick={() => setTargetRoleId(role.id)}
                        className={cn(
                          "rounded-xl border p-3 text-left cursor-pointer",
                          active
                            ? "border-[var(--primary)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                            : "border-[var(--border)] bg-[var(--card)] hover:bg-[var(--muted)]"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold">{role.name}</span>
                          <Badge variant="outline">{role.category}</Badge>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs text-[var(--muted-foreground)]">
                          {role.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {step === 5 && (
            <div className="space-y-6">
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label htmlFor="hoursSlider" className="text-sm font-medium">
                    Study hours available per week
                  </label>
                  <Badge variant="default">{hoursPerWeek} hrs / week</Badge>
                </div>
                <input
                  id="hoursSlider"
                  type="range"
                  min={2}
                  max={40}
                  value={hoursPerWeek}
                  onChange={(e) => setHoursPerWeek(Number(e.target.value))}
                  className="w-full accent-[var(--primary)] cursor-pointer"
                />
                <div className="mt-1 flex justify-between text-xs text-[var(--muted-foreground)]">
                  <span>2h (light)</span>
                  <span>10–15h (balanced)</span>
                  <span>40h (intensive)</span>
                </div>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium">
                  Target timeline (weeks)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {[4, 8, 12, 16, 24].map((w) => (
                    <Button
                      key={w}
                      type="button"
                      variant={timelineWeeks === w ? "default" : "outline"}
                      onClick={() => setTimelineWeeks(w)}
                    >
                      {w} weeks
                    </Button>
                  ))}
                  <Input
                    type="number"
                    min={2}
                    max={52}
                    value={timelineWeeks}
                    onChange={(e) =>
                      setTimelineWeeks(Math.max(2, Math.min(52, Number(e.target.value) || 12)))
                    }
                    className="w-24"
                    aria-label="Custom timeline weeks"
                  />
                </div>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium">
                  Preferred learning style (optional)
                </label>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {[
                    { id: "hands-on" as const, label: "Hands-on builds" },
                    { id: "videos" as const, label: "Video walkthroughs" },
                    { id: "reading" as const, label: "Docs & articles" },
                  ].map((opt) => (
                    <Button
                      key={opt.id}
                      type="button"
                      variant={learningStyle === opt.id ? "default" : "outline"}
                      onClick={() => setLearningStyle(opt.id)}
                    >
                      {opt.label}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 6 && (
            <div className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--muted)] p-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-[var(--muted-foreground)]">Education</p>
                  <p className="font-medium">
                    {degree} in {branch} ({year})
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--muted-foreground)]">Availability</p>
                  <p className="font-medium">
                    {hoursPerWeek} hrs/week × {timelineWeeks} weeks ({hoursPerWeek * timelineWeeks}h total)
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--muted-foreground)]">Career Goal</p>
                  <p className="font-medium">
                    {goalType === "known" && selectedRole
                      ? selectedRole.name
                      : "Exploring options (AI Career Matching)"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--muted-foreground)]">Learning Style</p>
                  <p className="font-medium capitalize">{learningStyle}</p>
                </div>
              </div>
              <div>
                <p className="text-xs text-[var(--muted-foreground)]">Interests</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {interests.map((i) => (
                    <Badge key={i}>{i}</Badge>
                  ))}
                  {customInterest && <Badge variant="secondary">{customInterest}</Badge>}
                </div>
              </div>
              <div>
                <p className="text-xs text-[var(--muted-foreground)]">
                  Skills Rated ({ratedSkills.length})
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {ratedSkills.length > 0 ? (
                    ratedSkills.map((s) => (
                      <Badge key={s.name} variant="outline">
                        {s.name}: {LEVEL_LABELS[s.selfLevel]}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-xs text-[var(--muted-foreground)]">
                      No prior skills added (we&apos;ll start cleanly from foundations).
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-[var(--foreground)]/30 bg-[var(--muted)] p-3 text-xs font-medium text-[var(--foreground)]"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-between pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setStep((s) => Math.max(1, s - 1))}
              disabled={step === 1 || saving}
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back</span>
            </Button>
            <Button type="button" onClick={handleNext} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{step === 6 ? "Create my plan" : "Save & Next"}</span>
              {step < 6 && <ArrowRight className="h-4 w-4" />}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
