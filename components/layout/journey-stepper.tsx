"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface JourneyStatus {
  hasProfile: boolean;
  hasCareerGoal: boolean;
  hasAssessment: boolean;
  hasGapReport: boolean;
  hasRoadmap: boolean;
  hasProjects: boolean;
}

const STEPS = [
  { key: "profile", label: "Profile", href: "/onboarding" },
  { key: "career", label: "Career", href: "/careers" },
  { key: "assess", label: "Assess", href: "/assessment" },
  { key: "gap", label: "Gap", href: "/gaps" },
  { key: "roadmap", label: "Roadmap", href: "/roadmap" },
  { key: "build", label: "Build", href: "/projects" },
  { key: "track", label: "Track", href: "/dashboard" },
] as const;

export function JourneyStepper({ journey }: { journey: JourneyStatus }) {
  const pathname = usePathname();

  const completionMap: Record<(typeof STEPS)[number]["key"], boolean> = {
    profile: journey.hasProfile,
    career: journey.hasCareerGoal,
    assess: journey.hasAssessment,
    gap: journey.hasGapReport,
    roadmap: journey.hasRoadmap,
    build: journey.hasProjects,
    track: journey.hasRoadmap && journey.hasProjects,
  };

  const nextStep =
    STEPS.find((s) => !completionMap[s.key]) ?? STEPS[STEPS.length - 1];

  return (
    <div className="no-print border-b border-[var(--border)] bg-[var(--card)] px-4 py-2.5 lg:px-6">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
        <nav
          aria-label="Career journey progress"
          className="flex items-center gap-1 overflow-x-auto py-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
        >
          {STEPS.map((step, idx) => {
            const done = completionMap[step.key];
            const active =
              pathname === step.href || pathname.startsWith(`${step.href}/`);
            const isNext = nextStep.key === step.key && !done;
            return (
              <div key={step.key} className="flex items-center shrink-0">
                <Link
                  href={step.href}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
                    active
                      ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]"
                      : done
                        ? "border-[var(--border)] bg-[var(--muted)] text-[var(--foreground)] hover:bg-[var(--accent)]"
                        : isNext
                          ? "border-[var(--primary)]/40 bg-[var(--accent)] text-[var(--accent-foreground)]"
                          : "border-transparent text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
                  )}
                >
                  {done && !active ? (
                    <Check className="h-3 w-3 text-[var(--primary)]" />
                  ) : (
                    <span className="text-xs opacity-75">{idx + 1}</span>
                  )}
                  <span>{step.label}</span>
                </Link>
                {idx < STEPS.length - 1 && (
                  <ChevronRight className="mx-0.5 h-3.5 w-3.5 text-[var(--muted-foreground)]/50" />
                )}
              </div>
            );
          })}
        </nav>

        <Link
          href={nextStep.href}
          className="hidden items-center gap-1 text-xs font-medium text-[var(--primary)] hover:underline sm:inline-flex"
        >
          <span>Next recommended: {nextStep.label}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}
