"use client";

import * as React from "react";
import { HelpCircle, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

export function WhyThisPopover({
  title = "Why this fits you",
  reasoning,
  className,
}: {
  title?: string;
  reasoning: string;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open]);

  return (
    <div ref={containerRef} className={cn("relative inline-block", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--muted)] px-2.5 py-1 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)] transition-colors cursor-pointer"
      >
        <HelpCircle className="h-3.5 w-3.5 text-[var(--primary)]" />
        <span>Why this?</span>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={title}
          className="absolute right-0 top-full z-40 mt-2 w-72 rounded-xl border border-[var(--border)] bg-[var(--card)] p-3.5 text-left shadow-xl sm:w-80"
        >
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--primary)]">
            <Sparkles className="h-3.5 w-3.5" />
            <span>{title}</span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--foreground)]">
            {reasoning}
          </p>
        </div>
      )}
    </div>
  );
}

export function OfflineModeBadge({ show }: { show?: boolean }) {
  if (!show) return null;
  return (
    <span
      title="Generated using PathFinder deterministic offline engine because the Gemini API key is missing or unavailable."
      className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
      Offline mode
    </span>
  );
}
