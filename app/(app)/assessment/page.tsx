"use client";

import * as React from "react";
import Link from "next/link";
import {
  ClipboardCheck,
  Clock,
  CheckCircle2,
  XCircle,
  Sparkles,
  RotateCcw,
  ArrowRight,
  Zap,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress, Skeleton } from "@/components/ui/progress";
import { OfflineModeBadge } from "@/components/ai/explainability";
import { SkillsRadarChart } from "@/components/charts/skill-charts";
import { useToast } from "@/components/ui/toast";
import {
  getNextDifficulty,
  selectNextAdaptiveQuestion,
  type Difficulty,
  type PublicQuizQuestionItem,
  type SkillAssessmentOutcome,
} from "@/lib/core/quiz";
import { cn } from "@/lib/utils";

interface RoleSummary {
  id: string;
  name: string;
  slug: string;
}

interface TargetSkillInit {
  name: string;
  slug: string;
  selfLevel: number;
  requiredLevel: number;
  initialDifficulty: Difficulty;
}

interface HistoryAttempt {
  id: string;
  mode: string;
  overallScore: number;
  scoresBySkill: Record<string, number>;
  createdAt: string;
  role: { name: string };
}

export default function AssessmentPage() {
  const { toast } = useToast();

  const [roles, setRoles] = React.useState<RoleSummary[]>([]);
  const [selectedRoleId, setSelectedRoleId] = React.useState("");
  const [history, setHistory] = React.useState<HistoryAttempt[]>([]);
  const [loadingInit, setLoadingInit] = React.useState(true);

  const [phase, setPhase] = React.useState<"setup" | "quiz" | "results">("setup");
  const [generating, setGenerating] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [practiceMode, setPracticeMode] = React.useState(true);
  const [timerEnabled, setTimerEnabled] = React.useState(false);
  const [secondsLeft, setSecondsLeft] = React.useState(45);
  const [source, setSource] = React.useState<"ai" | "cache" | "fallback">("ai");

  // Adaptive quiz session state
  const [quizSessionId, setQuizSessionId] = React.useState("");
  const [pool, setPool] = React.useState<PublicQuizQuestionItem[]>([]);
  const [skillQueue, setSkillQueue] = React.useState<TargetSkillInit[]>([]);
  const [skillIdx, setSkillIdx] = React.useState(0);
  const [questionsInSkill, setQuestionsInSkill] = React.useState(0);
  const [currentDifficulty, setCurrentDifficulty] = React.useState<Difficulty>("medium");
  const [askedIds, setAskedIds] = React.useState<Set<string>>(new Set());
  const [currentQuestion, setCurrentQuestion] = React.useState<PublicQuizQuestionItem | null>(null);
  const [selectedOption, setSelectedOption] = React.useState<number | null>(null);
  const [revealed, setRevealed] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [practiceFeedback, setPracticeFeedback] = React.useState<{
    isCorrect: boolean;
    correctIndex: number;
    explanation: string;
  } | null>(null);
  const [answers, setAnswers] = React.useState<
    {
      questionId: string;
      selectedIndex: number;
    }[]
  >([]);

  // Results
  const [resultData, setResultData] = React.useState<{
    mode: "adaptive" | "quick";
    overallScore: number;
    bySkill: SkillAssessmentOutcome[];
    lessAccurateWarning?: boolean;
  } | null>(null);

  React.useEffect(() => {
    Promise.all([
      fetch("/api/roles").then((r) => r.json()),
      fetch("/api/profile").then((r) => r.json()),
      fetch("/api/assessment/history").then((r) => r.json()),
    ])
      .then(([rolesRes, profileRes, histRes]) => {
        const list = (rolesRes?.roles ?? []) as RoleSummary[];
        setRoles(list);
        const target = profileRes?.profile?.targetRoleId || list[0]?.id || "";
        setSelectedRoleId(target);
        setHistory(histRes?.attempts ?? []);
      })
      .finally(() => setLoadingInit(false));
  }, []);

  // Optional per-question timer
  React.useEffect(() => {
    if (phase !== "quiz" || !timerEnabled || revealed) return;
    if (secondsLeft <= 0) return;
    const id = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [phase, timerEnabled, revealed, secondsLeft]);

  async function startAssessment(skillSlugs?: string[]) {
    if (!selectedRoleId) return;
    setGenerating(true);
    try {
      const res = await fetch("/api/assessment/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleId: selectedRoleId, skillSlugs }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({
          type: "error",
          title: "Could not start quiz",
          description: data?.error?.message ?? "Please try again.",
        });
        return;
      }

      const targets = (data.targetSkills ?? []) as TargetSkillInit[];
      const adaptivePool = (data.adaptivePool ?? data.questions ?? []) as PublicQuizQuestionItem[];
      const firstSkill = targets[0];
      if (!firstSkill || adaptivePool.length === 0 || !data.quizSessionId) {
        toast({ type: "error", title: "No questions available for this role." });
        return;
      }

      const initialAsked = new Set<string>();
      const firstQ = selectNextAdaptiveQuestion({
        skillSlug: firstSkill.slug,
        targetDifficulty: firstSkill.initialDifficulty,
        askedIds: initialAsked,
        pool: adaptivePool,
      });

      if (!firstQ) {
        toast({ type: "error", title: "Could not pick first question." });
        return;
      }

      initialAsked.add(firstQ.id);
      setQuizSessionId(data.quizSessionId);
      setSource(data.source ?? "ai");
      setSkillQueue(targets);
      setPool(adaptivePool);
      setSkillIdx(0);
      setQuestionsInSkill(1);
      setCurrentDifficulty(firstQ.difficulty);
      setAskedIds(initialAsked);
      setCurrentQuestion(firstQ);
      setSelectedOption(null);
      setRevealed(false);
      setPracticeFeedback(null);
      setAnswers([]);
      setSecondsLeft(45);
      setPhase("quiz");
    } finally {
      setGenerating(false);
    }
  }

  async function runQuickAssess() {
    if (!selectedRoleId) return;
    setSubmitting(true);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? `quick-${crypto.randomUUID()}`
          : `quick-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const res = await fetch("/api/assessment/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "quick",
          roleId: selectedRoleId,
          idempotencyKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ type: "error", title: data?.error?.message ?? "Failed." });
        return;
      }
      setResultData(data);
      setPhase("results");
      toast({
        type: "info",
        title: "Quick assess saved",
        description: "Uses self-ratings only (take the quiz later for accuracy).",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOptionClick(optionIndex: number) {
    if (revealed || checking || !currentQuestion) return;
    setSelectedOption(optionIndex);
    if (!practiceMode || !quizSessionId) return;

    setChecking(true);
    try {
      const res = await fetch("/api/assessment/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quizSessionId,
          questionId: currentQuestion.id,
          selectedIndex: optionIndex,
          practiceMode: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({
          type: "error",
          title: data?.error?.message ?? "Could not check answer.",
        });
        return;
      }
      setSelectedOption(
        typeof data.lockedSelectedIndex === "number"
          ? data.lockedSelectedIndex
          : optionIndex
      );
      setPracticeFeedback({
        isCorrect: Boolean(data.isCorrect),
        correctIndex: data.correctIndex,
        explanation: data.explanation ?? "",
      });
      setRevealed(true);
    } finally {
      setChecking(false);
    }
  }

  async function handleNextQuestion() {
    if (!currentQuestion || selectedOption === null || checking || submitting) return;

    let isCorrect = Boolean(practiceFeedback?.isCorrect);
    let finalSelectedIndex = selectedOption;

    if (!revealed && quizSessionId) {
      setChecking(true);
      try {
        const res = await fetch("/api/assessment/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            quizSessionId,
            questionId: currentQuestion.id,
            selectedIndex: selectedOption,
            practiceMode: false,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          toast({
            type: "error",
            title: data?.error?.message ?? "Could not verify answer.",
          });
          return;
        }
        isCorrect = Boolean(data.isCorrect);
        if (typeof data.lockedSelectedIndex === "number") {
          finalSelectedIndex = data.lockedSelectedIndex;
        }
      } finally {
        setChecking(false);
      }
    }

    const nextAnswers = [
      ...answers,
      {
        questionId: currentQuestion.id,
        selectedIndex: finalSelectedIndex,
      },
    ];
    setAnswers(nextAnswers);

    const nextAsked = new Set(askedIds);
    const maxPerSkill = 2;

    if (questionsInSkill < maxPerSkill) {
      const nextDiff = getNextDifficulty(currentDifficulty, isCorrect);
      const nextQ = selectNextAdaptiveQuestion({
        skillSlug: skillQueue[skillIdx].slug,
        targetDifficulty: nextDiff,
        askedIds: nextAsked,
        pool,
      });
      if (nextQ) {
        nextAsked.add(nextQ.id);
        setAskedIds(nextAsked);
        setQuestionsInSkill(questionsInSkill + 1);
        setCurrentDifficulty(nextQ.difficulty);
        setCurrentQuestion(nextQ);
        setSelectedOption(null);
        setRevealed(false);
        setPracticeFeedback(null);
        setSecondsLeft(45);
        return;
      }
    }

    // Move to next skill in queue
    let nextSIdx = skillIdx + 1;
    while (nextSIdx < skillQueue.length) {
      const candidateSkill = skillQueue[nextSIdx];
      const nextQ = selectNextAdaptiveQuestion({
        skillSlug: candidateSkill.slug,
        targetDifficulty: candidateSkill.initialDifficulty,
        askedIds: nextAsked,
        pool,
      });
      if (nextQ) {
        nextAsked.add(nextQ.id);
        setAskedIds(nextAsked);
        setSkillIdx(nextSIdx);
        setQuestionsInSkill(1);
        setCurrentDifficulty(nextQ.difficulty);
        setCurrentQuestion(nextQ);
        setSelectedOption(null);
        setRevealed(false);
        setPracticeFeedback(null);
        setSecondsLeft(45);
        return;
      }
      nextSIdx += 1;
    }

    // Submit finished assessment
    setSubmitting(true);
    try {
      const res = await fetch("/api/assessment/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "adaptive",
          quizSessionId,
          roleId: selectedRoleId,
          answers: nextAnswers,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ type: "error", title: data?.error?.message ?? "Submission failed" });
        return;
      }
      setResultData(data);
      setPhase("results");
      toast({
        type: "success",
        title: `Assessment complete! Score: ${data.overallScore}% (+50 XP)`,
      });
      fetch("/api/assessment/history")
        .then((r) => r.json())
        .then((h) => setHistory(h?.attempts ?? []));
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingInit) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  const totalEstimatedQuestions = skillQueue.length * 2;
  const currentQuestionNum = answers.length + 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">Skill Assessment</h1>
            <OfflineModeBadge show={source === "fallback" && phase !== "setup"} />
          </div>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Adaptive quiz blending your real quiz accuracy (60%) with self-ratings (40%).
          </p>
        </div>
        {phase !== "setup" && (
          <Button variant="outline" size="sm" onClick={() => setPhase("setup")}>
            <RotateCcw className="h-4 w-4" />
            New Assessment
          </Button>
        )}
      </div>

      {phase === "setup" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Configure your assessment</CardTitle>
              <CardDescription>
                Questions adapt dynamically — answering right moves from Medium to Hard; misses step down cleanly.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div>
                <label htmlFor="roleSelect" className="mb-1.5 block text-xs font-medium">
                  Target Role
                </label>
                <Select
                  id="roleSelect"
                  value={selectedRoleId}
                  onChange={(e) => setSelectedRoleId(e.target.value)}
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex items-center justify-between rounded-xl border border-[var(--border)] p-3.5 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium">Practice Mode</p>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Show instant explanation after each answer
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={practiceMode}
                    onChange={(e) => setPracticeMode(e.target.checked)}
                    className="h-4 w-4 accent-[var(--primary)]"
                  />
                </label>
                <label className="flex items-center justify-between rounded-xl border border-[var(--border)] p-3.5 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium">45s Question Timer</p>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Optional pacing timer per question
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={timerEnabled}
                    onChange={(e) => setTimerEnabled(e.target.checked)}
                    className="h-4 w-4 accent-[var(--primary)]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-3 pt-1">
                <Button
                  size="lg"
                  onClick={() => startAssessment()}
                  disabled={generating || !selectedRoleId}
                >
                  {generating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ClipboardCheck className="h-4 w-4" />
                  )}
                  <span>
                    {generating ? "Generating adaptive quiz…" : "Start Adaptive Quiz"}
                  </span>
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  onClick={runQuickAssess}
                  disabled={submitting || !selectedRoleId}
                >
                  <Zap className="h-4 w-4 text-[var(--primary)]" />
                  <span>Quick Assess (Self-ratings only)</span>
                </Button>
              </div>
              <p className="text-xs text-[var(--muted-foreground)]">
                Quick Assess skips questions and uses self-ratings only (flagged as less accurate).
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent Attempts</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {history.length === 0 ? (
                <p className="text-xs text-[var(--muted-foreground)]">
                  No attempts yet. Start your first adaptive quiz to calibrate your skill radar.
                </p>
              ) : (
                history.slice(0, 5).map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--border)] p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold">{h.role.name}</p>
                      <p className="text-[var(--muted-foreground)]">
                        {new Date(h.createdAt).toLocaleDateString()} • {h.mode}
                      </p>
                    </div>
                    <Badge variant={h.overallScore >= 60 ? "success" : "default"}>
                      {Math.round(h.overallScore)}%
                    </Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {phase === "quiz" && currentQuestion && (
        <Card className="mx-auto max-w-2xl">
          <CardHeader className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge variant="primary">{currentQuestion.skillName}</Badge>
                <Badge
                  variant={
                    currentQuestion.difficulty === "hard"
                      ? "warning"
                      : currentQuestion.difficulty === "medium"
                        ? "secondary"
                        : "outline"
                  }
                  className="capitalize"
                >
                  {currentQuestion.difficulty}
                </Badge>
              </div>
              <div className="flex items-center gap-3 text-xs text-[var(--muted-foreground)]">
                {timerEnabled && (
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <Clock className="h-3.5 w-3.5" />
                    {secondsLeft}s
                  </span>
                )}
                <span>
                  Question {currentQuestionNum} / ~{totalEstimatedQuestions}
                </span>
              </div>
            </div>
            <Progress
              value={(currentQuestionNum / Math.max(1, totalEstimatedQuestions)) * 100}
            />
            <CardTitle className="pt-2 leading-snug">
              {currentQuestion.question}
            </CardTitle>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="space-y-2.5">
              {currentQuestion.options.map((opt, idx) => {
                const isSelected = selectedOption === idx;
                const isCorrect =
                  practiceFeedback !== null && idx === practiceFeedback.correctIndex;
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={revealed || checking}
                    onClick={() => handleOptionClick(idx)}
                    className={cn(
                      "flex w-full items-center justify-between rounded-xl border p-4 text-left text-sm cursor-pointer",
                      revealed
                        ? isCorrect
                          ? "border-[var(--primary)] bg-[var(--accent)] text-[var(--foreground)]"
                          : isSelected
                            ? "border-dashed border-[var(--muted-foreground)] bg-[var(--muted)] text-[var(--muted-foreground)]"
                            : "border-[var(--border)] opacity-60"
                        : isSelected
                          ? "border-[var(--primary)] bg-[var(--accent)] text-[var(--foreground)]"
                          : "border-[var(--border)] bg-[var(--card)] hover:bg-[var(--muted)]"
                    )}
                  >
                    <span>
                      <strong className="mr-2 text-xs">
                        {String.fromCharCode(65 + idx)}.
                      </strong>
                      {opt}
                    </span>
                    {revealed && isCorrect && (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                    )}
                    {revealed && isSelected && !isCorrect && (
                      <XCircle className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
                    )}
                  </button>
                );
              })}
            </div>

            {revealed && practiceFeedback && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--muted)] p-4 text-xs leading-relaxed">
                <p className="font-semibold text-[var(--foreground)]">Explanation</p>
                <p className="mt-1 text-[var(--muted-foreground)]">
                  {practiceFeedback.explanation}
                </p>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <Button
                onClick={handleNextQuestion}
                disabled={selectedOption === null || checking || submitting}
              >
                {(checking || submitting) && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>
                  {skillIdx === skillQueue.length - 1 && questionsInSkill >= 2
                    ? "Finish & Score"
                    : "Next Question"}
                </span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {phase === "results" && resultData && (
        <div className="space-y-6">
          {resultData.lessAccurateWarning && (
            <div className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--muted)] p-4 text-xs text-[var(--foreground)]">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--primary)]" />
              <span>
                Quick Assess mode uses self-ratings only and is flagged as less accurate. Take the Adaptive Quiz when ready for verified calibration.
              </span>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle>Skill Calibration Radar</CardTitle>
                    <CardDescription>
                      Blended final score vs self-rating baseline
                    </CardDescription>
                  </div>
                  <Badge variant="primary" className="px-3 py-1">
                    Overall: {resultData.overallScore}%
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <SkillsRadarChart
                  showBaseline
                  ariaSummary={`Radar chart of ${resultData.bySkill.length} assessed skills`}
                  data={resultData.bySkill.map((s) => ({
                    skill: s.skillName.length > 14 ? `${s.skillName.slice(0, 12)}…` : s.skillName,
                    current: s.finalScore,
                    baseline: s.selfScoreMapped,
                  }))}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Self-Rating vs Assessed Breakdown</CardTitle>
                <CardDescription>
                  Highlights strengths, gaps, and any over/underconfidence.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {resultData.bySkill.map((sk) => (
                  <div
                    key={sk.skillSlug}
                    className="rounded-xl border border-[var(--border)] p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold">{sk.skillName}</span>
                        <Badge
                          variant={
                            sk.finalScore >= 75
                              ? "success"
                              : sk.finalScore >= 50
                                ? "default"
                                : "warning"
                          }
                        >
                          {sk.levelLabel} ({sk.finalScore})
                        </Badge>
                      </div>
                      <div className="flex items-center gap-2">
                        {sk.confidenceNote === "overconfident" && (
                          <Badge variant="warning">Rated higher than quiz</Badge>
                        )}
                        {sk.confidenceNote === "underconfident" && (
                          <Badge variant="secondary">Stronger than self-rating!</Badge>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => startAssessment([sk.skillSlug])}
                        >
                          Retake
                        </Button>
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                      Quiz: {sk.assessedScore}% ({sk.correctCount}/{sk.totalCount}) • Self baseline: {sk.selfScoreMapped}%
                    </p>
                  </div>
                ))}

                <div className="pt-2">
                  <Link href="/gaps" className={buttonVariants({ size: "lg", className: "w-full" })}>
                    <Sparkles className="h-4 w-4" />
                    <span>Run Skill-Gap Analysis</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
