"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export function ScoreRing({
  value,
  size = 64,
  strokeWidth = 6,
  label,
  className,
}: {
  value: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
  className?: string;
}) {
  const safe = Math.max(0, Math.min(100, Math.round(value)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (safe / 100) * circumference;

  const strokeColor =
    safe >= 75
      ? "stroke-emerald-500"
      : safe >= 50
        ? "stroke-[var(--primary)]"
        : "stroke-amber-500";

  return (
    <div
      className={cn("relative inline-flex flex-col items-center justify-center", className)}
      style={{ width: size, height: size }}
      aria-label={label ? `${label}: ${safe}%` : `${safe}%`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="stroke-[var(--muted)]"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className={cn("transition-all duration-500", strokeColor)}
        />
      </svg>
      <span className="absolute text-sm font-bold text-[var(--foreground)]">
        {safe}%
      </span>
    </div>
  );
}
