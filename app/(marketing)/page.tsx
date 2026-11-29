import Link from "next/link";
import {
  Sparkles,
  Compass,
  ClipboardCheck,
  Target,
  Map,
  FolderKanban,
  TrendingUp,
  Briefcase,
  ArrowRight,
  CheckCircle2,
} from "lucide-react";
import { DemoButton } from "@/components/auth/demo-button";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const HOW_IT_WORKS = [
  {
    step: "01",
    title: "Share where you stand",
    desc: "Capture your degree, interests, current skills, and realistic weekly study hours in a quick 6-step setup.",
    icon: Compass,
  },
  {
    step: "02",
    title: "Validate with adaptive checks",
    desc: "Run an adaptive AI quiz calibrated to your self-ratings so your readiness score reflects real ability, not guesses.",
    icon: ClipboardCheck,
  },
  {
    step: "03",
    title: "See exact skill gaps",
    desc: "Compare what you have vs what your target role requires—with prerequisite order and AI explanations.",
    icon: Target,
  },
  {
    step: "04",
    title: "Follow an adaptive roadmap",
    desc: "Get a week-by-week time-budgeted plan, build portfolio projects, practice interviews, and re-plan as your pace shifts.",
    icon: Map,
  },
];

const HIGHLIGHTS = [
  {
    title: "Hybrid AI + Deterministic Math",
    desc: "Scoring, readiness percentages, and weekly hour budgets are computed deterministically—AI adds deep reasoning and guidance.",
    icon: Sparkles,
  },
  {
    title: "Adaptive Re-planning",
    desc: "Finished early or fell behind? Adapt your plan in one click while keeping previous roadmap versions in history.",
    icon: TrendingUp,
  },
  {
    title: "Project-First Portfolio",
    desc: "Tiered projects with folder structures, README templates, and milestones that directly close your top skill gaps.",
    icon: FolderKanban,
  },
  {
    title: "Interview & Resume Prep",
    desc: "Role-specific mock interviews with AI feedback, portfolio checklists, and honest opportunity readiness verdicts.",
    icon: Briefcase,
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      {/* Navbar */}
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--card)]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)]">
              <Sparkles className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold tracking-tight">PathFinder AI</span>
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <ThemeToggle />
            <Link
              href="/login"
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className={buttonVariants({ variant: "default", size: "sm" })}
            >
              <span>Get started</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="border-b border-[var(--border)] bg-[var(--card)] px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-4xl text-center">
          <Badge variant="default">
            <Sparkles className="h-3.5 w-3.5" />
            Built for Students & Fresh Graduates
          </Badge>
          <h1 className="mt-5 text-xl font-semibold tracking-tight">
            From career confusion to a{" "}
            <span className="text-[var(--primary)]">structured journey</span>
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-[var(--muted-foreground)]">
            Understand where you stand today, pick the right tech role with
            explainable AI matching, close your real skill gaps, and follow an
            adaptive weekly roadmap built around your actual schedule.
          </p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href="/signup"
              className={cn(
                buttonVariants({ variant: "default", size: "lg" }),
                "w-full sm:w-auto"
              )}
            >
              <span>Get started free</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <DemoButton className="h-11 w-full sm:w-auto" />
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-[var(--muted-foreground)]">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-[var(--primary)]" />
              13 curated tech roles & 91 skills
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-[var(--primary)]" />
              Time-budgeted weekly plans
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-[var(--primary)]" />
              Works even offline without an API key
            </span>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="text-center">
          <h2 className="text-xl font-semibold tracking-tight">
            How PathFinder AI works
          </h2>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            Four deliberate stages to turn ambition into weekly execution.
          </p>
        </div>

        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {HOW_IT_WORKS.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.step}>
                <CardContent className="p-6">
                  <div className="flex items-center justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--primary)]">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="text-xs font-semibold text-[var(--muted-foreground)]">
                      STEP {item.step}
                    </span>
                  </div>
                  <h3 className="mt-4 text-sm font-semibold">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
                    {item.desc}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Feature Highlights */}
      <section className="border-t border-[var(--border)] bg-[var(--muted)] px-4 py-16 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <div className="grid gap-6 md:grid-cols-2">
            {HIGHLIGHTS.map((h) => {
              const Icon = h.icon;
              return (
                <Card key={h.title}>
                  <CardContent className="flex gap-4 p-6">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--primary)]">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold">{h.title}</h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted-foreground)]">
                        {h.desc}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      <footer className="border-t border-[var(--border)] px-4 py-8 text-center text-xs text-[var(--muted-foreground)]">
        PathFinder AI — Personalised Career & Skill Development Companion
      </footer>
    </div>
  );
}
