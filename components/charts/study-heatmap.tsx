"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface StudyHeatmapDayItem {
  date: string;
  count: number;
}

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function formatDateLabel(isoDate: string): string {
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return dt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function getIntensityClass(count: number): string {
  if (count <= 0) {
    return "bg-[var(--muted)] border-[var(--border)]";
  }
  if (count === 1) {
    return "bg-[var(--primary)]/25 border-[var(--primary)]/35";
  }
  if (count === 2) {
    return "bg-[var(--primary)]/50 border-[var(--primary)]/55";
  }
  if (count === 3) {
    return "bg-[var(--primary)]/75 border-[var(--primary)]/80";
  }
  return "bg-[var(--primary)] border-[var(--primary)]";
}

export function StudyHeatmap({
  days,
  totalActivities,
  activeDays,
}: {
  days: StudyHeatmapDayItem[];
  totalActivities: number;
  activeDays: number;
}) {
  const [selectedDay, setSelectedDay] = React.useState<StudyHeatmapDayItem | null>(
    null
  );

  const { columns, monthHeaders } = React.useMemo(() => {
    // Keep trailing 364 days (exact 52 weeks) or full 365 padded to full Sun-Sat columns
    if (days.length === 0) {
      return { columns: [] as (StudyHeatmapDayItem | null)[][], monthHeaders: [] as { col: number; label: string }[] };
    }

    const firstDate = new Date(`${days[0].date}T00:00:00.000Z`);
    const leadingBlanks = firstDate.getUTCDay(); // 0=Sun..6=Sat
    const padded: (StudyHeatmapDayItem | null)[] = [
      ...Array.from({ length: leadingBlanks }, () => null),
      ...days,
    ];
    while (padded.length % 7 !== 0) {
      padded.push(null);
    }

    const cols: (StudyHeatmapDayItem | null)[][] = [];
    for (let i = 0; i < padded.length; i += 7) {
      cols.push(padded.slice(i, i + 7));
    }

    // Track month transition columns for crisp top labels
    const headers: { col: number; label: string }[] = [];
    let lastMonth = -1;
    cols.forEach((col, colIdx) => {
      const firstReal = col.find((c): c is StudyHeatmapDayItem => c !== null);
      if (!firstReal) return;
      const month = Number(firstReal.date.slice(5, 7)) - 1;
      if (month !== lastMonth) {
        if (headers.length === 0 || colIdx - headers[headers.length - 1].col >= 3) {
          headers.push({ col: colIdx, label: MONTH_SHORT[month] ?? "" });
        }
        lastMonth = month;
      }
    });

    return { columns: cols, monthHeaders: headers };
  }, [days]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted-foreground)]">
        <span>
          <strong className="text-[var(--foreground)]">{totalActivities}</strong>{" "}
          {totalActivities === 1 ? "activity" : "activities"} across{" "}
          <strong className="text-[var(--foreground)]">{activeDays}</strong> active{" "}
          {activeDays === 1 ? "day" : "days"} (last 52 weeks)
        </span>
        {selectedDay ? (
          <span
            role="status"
            className="rounded-md border border-[var(--border)] bg-[var(--muted)] px-2 py-0.5 text-xs font-medium text-[var(--foreground)]"
          >
            {formatDateLabel(selectedDay.date)}: {selectedDay.count}{" "}
            {selectedDay.count === 1 ? "activity" : "activities"}
          </span>
        ) : (
          <span>Hover or tap any day to inspect activity count</span>
        )}
      </div>

      <div className="overflow-x-auto pb-2">
        <div className="inline-block min-w-full">
          {/* Month labels row */}
          <div className="mb-1.5 flex pl-8 text-xs text-[var(--muted-foreground)]">
            <div
              className="grid gap-1"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, columns.length)}, 12px)`,
              }}
            >
              {columns.map((_, colIdx) => {
                const header = monthHeaders.find((h) => h.col === colIdx);
                return (
                  <span key={colIdx} className="h-4 text-xs leading-none">
                    {header?.label ?? ""}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="flex items-start gap-2">
            {/* Weekday labels */}
            <div className="grid grid-rows-7 gap-1 pt-0.5 text-xs text-[var(--muted-foreground)]">
              <span className="h-3 leading-none" />
              <span className="h-3 leading-none">Mon</span>
              <span className="h-3 leading-none" />
              <span className="h-3 leading-none">Wed</span>
              <span className="h-3 leading-none" />
              <span className="h-3 leading-none">Fri</span>
              <span className="h-3 leading-none" />
            </div>

            {/* 52/53-week contribution grid */}
            <div
              role="grid"
              aria-label="52-week study activity heatmap"
              className="grid gap-1"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, columns.length)}, 12px)`,
              }}
            >
              {columns.map((col, colIdx) => (
                <div key={colIdx} className="grid grid-rows-7 gap-1">
                  {col.map((cell, rowIdx) => {
                    if (!cell) {
                      return (
                        <span
                          key={`pad-${colIdx}-${rowIdx}`}
                          className="h-3 w-3 rounded-sm"
                          aria-hidden="true"
                        />
                      );
                    }
                    const label = `${formatDateLabel(cell.date)}: ${cell.count} ${
                      cell.count === 1 ? "activity" : "activities"
                    }`;
                    const isSelected = selectedDay?.date === cell.date;
                    return (
                      <button
                        key={cell.date}
                        type="button"
                        title={label}
                        aria-label={label}
                        onMouseEnter={() => setSelectedDay(cell)}
                        onFocus={() => setSelectedDay(cell)}
                        onClick={() => setSelectedDay(cell)}
                        className={cn(
                          "h-3 w-3 rounded-sm border cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)]",
                          getIntensityClass(cell.count),
                          isSelected && "ring-1 ring-[var(--foreground)]"
                        )}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex items-center justify-end gap-1.5 text-xs text-[var(--muted-foreground)]">
        <span>Less</span>
        {[0, 1, 2, 3, 4].map((level) => (
          <span
            key={level}
            aria-hidden="true"
            className={cn("inline-block h-3 w-3 rounded-sm border", getIntensityClass(level))}
          />
        ))}
        <span>More</span>
      </div>
    </div>
  );
}
