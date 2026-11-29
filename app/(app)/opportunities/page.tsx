"use client";

import * as React from "react";
import {
  Briefcase,
  CheckCircle2,
  Circle,
  Copy,
  Mic,
  Sparkles,
  Award,
  Users,
  Loader2,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/progress";
import { Tabs } from "@/components/ui/dialog";
import { OfflineModeBadge } from "@/components/ai/explainability";
import { useToast } from "@/components/ui/toast";

interface QuestionItem {
  id: string;
  category: string;
  question: string;
  idealPoints: string[];
  role: { id: string; name: string };
}

interface AttemptItem {
  id: string;
  score: number;
  answer: string;
  createdAt: string;
  customQuestion?: string | null;
  question?: { question: string; category: string } | null;
  feedback: {
    score: number;
    strengths: string[];
    improvements: string[];
    modelAnswerOutline: string;
  };
}

interface GuidancePayload {
  role: { id: string; name: string };
  readinessScore: number;
  checklist: { id: string; label: string; done: boolean }[];
  guidance: {
    resumeBullets: { projectTitle: string; bullets: string[] }[];
    entryTitles: string[];
    recommendedCertifications: {
      name: string;
      provider: string;
      worthItReason: string;
    }[];
    communities: string[];
    readinessVerdict: {
      status: "ready_now" | "almost_ready" | "building_foundation";
      summary: string;
      remainingSteps: string[];
    };
  };
  source: "ai" | "cache" | "fallback";
}

export default function OpportunitiesPage() {
  const { toast } = useToast();

  const [tab, setTab] = React.useState("interview");
  const [loading, setLoading] = React.useState(true);
  const [roles, setRoles] = React.useState<{ id: string; name: string }[]>([]);
  const [roleId, setRoleId] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState("all");
  const [questions, setQuestions] = React.useState<QuestionItem[]>([]);
  const [attempts, setAttempts] = React.useState<AttemptItem[]>([]);

  // Mock mode
  const [activeQuestion, setActiveQuestion] = React.useState<QuestionItem | null>(null);
  const [answer, setAnswer] = React.useState("");
  const [evaluating, setEvaluating] = React.useState(false);
  const [latestEval, setLatestEval] = React.useState<AttemptItem["feedback"] | null>(null);
  const [evalSource, setEvalSource] = React.useState<"ai" | "cache" | "fallback">("ai");

  // Guidance + Checklist
  const [guidanceData, setGuidanceData] = React.useState<GuidancePayload | null>(null);
  const [loadingGuidance, setLoadingGuidance] = React.useState(true);

  React.useEffect(() => {
    let active = true;
    fetch("/api/interview/questions")
      .then((r) => r.json())
      .then((d) => {
        if (!active) return;
        setRoles(d?.roles ?? []);
        setRoleId(d?.roleId ?? "");
        setQuestions(d?.questions ?? []);
        setAttempts(d?.attempts ?? []);
        if (d?.questions?.[0]) setActiveQuestion(d.questions[0]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    fetch("/api/opportunities/guidance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((g) => {
        if (active && g) setGuidanceData(g);
      })
      .finally(() => {
        if (active) setLoadingGuidance(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function filterQuestions(nextRoleId: string, nextCat: string) {
    setRoleId(nextRoleId);
    setCategoryFilter(nextCat);
    const params = new URLSearchParams();
    if (nextRoleId) params.set("roleId", nextRoleId);
    if (nextCat !== "all") params.set("category", nextCat);
    const res = await fetch(`/api/interview/questions?${params.toString()}`);
    const d = await res.json();
    if (res.ok) {
      setQuestions(d?.questions ?? []);
      if (d?.questions?.[0]) setActiveQuestion(d.questions[0]);
    }
  }

  async function submitMockAnswer(e: React.FormEvent) {
    e.preventDefault();
    if (!answer.trim()) return;
    setEvaluating(true);
    try {
      const res = await fetch("/api/interview/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionId: activeQuestion?.id,
          answer,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({
          type: "error",
          title: "Evaluation failed",
          description: data?.error?.message ?? "Write a bit more detail and retry.",
        });
        return;
      }
      setLatestEval(data.evaluation);
      setEvalSource(data.source ?? "ai");
      setAnswer("");
      toast({
        type: "success",
        title: `Mock score: ${data.evaluation.score}/10 (+25 XP)`,
      });
      if (Array.isArray(data.unlockedBadges)) {
        for (const b of data.unlockedBadges) {
          toast({ type: "success", title: `Badge unlocked: ${b.name}` });
        }
      }
      const histRes = await fetch(
        `/api/interview/questions?roleId=${encodeURIComponent(roleId)}`
      );
      const histData = await histRes.json();
      if (histRes.ok) setAttempts(histData?.attempts ?? []);
    } finally {
      setEvaluating(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-64" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Prepare for Opportunities
          </h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Practice role-specific interviews, verify your resume & portfolio, and check application readiness.
          </p>
        </div>
        <Tabs
          value={tab}
          onValueChange={setTab}
          options={[
            { value: "interview", label: "Interview Prep", badge: questions.length },
            { value: "resume", label: "Resume & Checklist" },
            { value: "guidance", label: "Career Guidance" },
          ]}
        />
      </div>

      {tab === "interview" && (
        <div className="grid gap-6 lg:grid-cols-5">
          {/* Question Bank */}
          <Card className="lg:col-span-2">
            <CardHeader className="space-y-3">
              <CardTitle className="text-base">Question Bank</CardTitle>
              <div className="flex flex-col gap-2">
                <Select
                  value={roleId}
                  onChange={(e) => filterQuestions(e.target.value, categoryFilter)}
                  aria-label="Filter interview questions by role"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
                <div className="flex flex-wrap gap-1.5">
                  {["all", "technical", "behavioral", "hr"].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => filterQuestions(roleId, cat)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium capitalize cursor-pointer ${
                        categoryFilter === cat
                          ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]"
                          : "border-[var(--border)] hover:bg-[var(--muted)]"
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent className="max-h-[460px] space-y-2 overflow-y-auto">
              {questions.map((q) => {
                const selected = activeQuestion?.id === q.id;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setActiveQuestion(q);
                      setLatestEval(null);
                    }}
                    className={`w-full rounded-xl border p-3 text-left text-xs transition-colors cursor-pointer ${
                      selected
                        ? "border-[var(--primary)] bg-[var(--accent)]/60"
                        : "border-[var(--border)] hover:bg-[var(--muted)]/50"
                    }`}
                  >
                    <Badge variant="outline" className="mb-1.5 capitalize">
                      {q.category}
                    </Badge>
                    <p className="font-medium leading-snug">{q.question}</p>
                  </button>
                );
              })}
            </CardContent>
          </Card>

          {/* Mock Interview Mode + History */}
          <div className="space-y-5 lg:col-span-3">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Mic className="h-5 w-5 text-[var(--primary)]" />
                    <CardTitle className="text-lg">AI Mock Interview</CardTitle>
                  </div>
                  <OfflineModeBadge show={evalSource === "fallback" && Boolean(latestEval)} />
                </div>
                <CardDescription>
                  Type how you would answer in an interview. AI evaluates clarity, key concepts, and concrete gaps.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {activeQuestion && (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--muted)]/40 p-4">
                    <Badge className="capitalize">{activeQuestion.category}</Badge>
                    <p className="mt-2 text-sm font-semibold">
                      {activeQuestion.question}
                    </p>
                  </div>
                )}

                <form onSubmit={submitMockAnswer} className="space-y-3">
                  <Textarea
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                    placeholder="Structure your answer clearly: core concept -> tradeoffs / steps -> a concrete example from your project..."
                    className="min-h-[128px]"
                  />
                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      disabled={evaluating || answer.trim().length < 10}
                    >
                      {evaluating ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                      <span>{evaluating ? "Evaluating…" : "Evaluate Answer"}</span>
                    </Button>
                  </div>
                </form>

                {latestEval && (
                  <div className="space-y-3 rounded-2xl border border-[var(--primary)]/25 bg-[var(--accent)]/25 p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold">Feedback Summary</span>
                      <Badge
                        variant={latestEval.score >= 7 ? "success" : "warning"}
                        className="text-sm px-3 py-0.5"
                      >
                        Score: {latestEval.score} / 10
                      </Badge>
                    </div>
                    <div>
                      <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                        Strengths
                      </p>
                      <ul className="mt-1 space-y-0.5">
                        {latestEval.strengths.map((s) => (
                          <li key={s}>• {s}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <p className="font-semibold text-amber-700 dark:text-amber-300">
                        How to strengthen
                      </p>
                      <ul className="mt-1 space-y-0.5">
                        {latestEval.improvements.map((imp) => (
                          <li key={imp}>• {imp}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-lg bg-[var(--card)] p-2.5">
                      <p className="font-semibold">Model Answer Outline</p>
                      <p className="mt-0.5 text-[var(--muted-foreground)]">
                        {latestEval.modelAnswerOutline}
                      </p>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {attempts.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Mock Score History</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {attempts.slice(0, 5).map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {a.question?.question ?? a.customQuestion ?? "Practice prompt"}
                        </p>
                        <p className="text-[var(--muted-foreground)]">
                          {new Date(a.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      <Badge variant={a.score >= 7 ? "success" : "default"}>
                        {a.score}/10
                      </Badge>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}

      {tab === "resume" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Resume & Portfolio Readiness Checklist</CardTitle>
              <CardDescription>
                Automatically verified from your completed projects, skills, and mock interviews.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {loadingGuidance || !guidanceData ? (
                <Skeleton className="h-48 w-full" />
              ) : (
                guidanceData.checklist.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] p-3 text-sm"
                  >
                    {item.done ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
                    )}
                    <span className={item.done ? "font-medium" : "text-[var(--muted-foreground)]"}>
                      {item.label}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[var(--primary)]" />
                    AI Resume Bullet Suggestions
                  </CardTitle>
                  <CardDescription>
                    Grounded in your completed PathFinder portfolio work
                  </CardDescription>
                </div>
                <OfflineModeBadge show={guidanceData?.source === "fallback"} />
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {loadingGuidance || !guidanceData ? (
                <Skeleton className="h-48 w-full" />
              ) : (
                guidanceData.guidance.resumeBullets.map((proj) => (
                  <div
                    key={proj.projectTitle}
                    className="rounded-xl border border-[var(--border)] p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold">{proj.projectTitle}</p>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          navigator.clipboard?.writeText(proj.bullets.join("\n"));
                          toast({ type: "success", title: "Resume bullets copied!" });
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </Button>
                    </div>
                    <ul className="space-y-1.5 text-xs text-[var(--muted-foreground)]">
                      {proj.bullets.map((b, i) => (
                        <li key={i}>• {b}</li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "guidance" && (
        loadingGuidance || !guidanceData ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <div className="space-y-5">
            <Card className="border-[var(--primary)]/25 bg-[var(--accent)]/30">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <Briefcase className="h-5 w-5 text-[var(--primary)]" />
                    Readiness for Applying — {guidanceData.role.name}
                  </CardTitle>
                  <div className="flex items-center gap-2">
                    <OfflineModeBadge show={guidanceData.source === "fallback"} />
                    <Badge
                      variant={
                        guidanceData.guidance.readinessVerdict.status === "ready_now"
                          ? "success"
                          : guidanceData.guidance.readinessVerdict.status === "almost_ready"
                            ? "warning"
                            : "default"
                      }
                    >
                      {guidanceData.readinessScore}% Role Readiness
                    </Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p>{guidanceData.guidance.readinessVerdict.summary}</p>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-3.5 text-xs">
                  <p className="font-semibold">Remaining Steps Before Heavy Applying</p>
                  <ul className="mt-1.5 space-y-1 text-[var(--muted-foreground)]">
                    {guidanceData.guidance.readinessVerdict.remainingSteps.map((s) => (
                      <li key={s}>• {s}</li>
                    ))}
                  </ul>
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-5 md:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Target Entry Titles</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  {guidanceData.guidance.entryTitles.map((t) => (
                    <Badge key={t} variant="outline">
                      {t}
                    </Badge>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-1.5 text-base">
                    <Award className="h-4 w-4 text-amber-500" />
                    Worth-It Certifications
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5 text-xs">
                  {guidanceData.guidance.recommendedCertifications.map((c) => (
                    <div key={c.name} className="rounded-xl border border-[var(--border)] p-3">
                      <p className="font-semibold">{c.name}</p>
                      <p className="text-[11px] text-[var(--primary)]">{c.provider}</p>
                      <p className="mt-1 text-[var(--muted-foreground)]">
                        {c.worthItReason}
                      </p>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-1.5 text-base">
                    <Users className="h-4 w-4 text-[var(--secondary)]" />
                    Communities & Growth
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  {guidanceData.guidance.communities.map((com) => (
                    <div
                      key={com}
                      className="rounded-xl border border-[var(--border)] p-2.5 font-medium"
                    >
                      {com}
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          </div>
        )
      )}
    </div>
  );
}
