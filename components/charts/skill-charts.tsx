"use client";

import * as React from "react";
import {
  ResponsiveContainer,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  Tooltip,
  Legend,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  LineChart,
  Line,
} from "recharts";

export function SkillsRadarChart({
  data,
  showBaseline = false,
  ariaSummary,
}: {
  data: {
    skill: string;
    current: number;
    target?: number;
    baseline?: number;
  }[];
  showBaseline?: boolean;
  ariaSummary: string;
}) {
  if (data.length === 0) return null;

  return (
    <div role="img" aria-label={ariaSummary} className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={data} outerRadius="72%">
          <PolarGrid stroke="var(--border)" />
          <PolarAngleAxis
            dataKey="skill"
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          />
          <PolarRadiusAxis
            angle={30}
            domain={[0, 100]}
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          />
          {showBaseline && (
            <Radar
              name="Self / Baseline"
              dataKey="baseline"
              stroke="#a1a1aa"
              fill="#a1a1aa"
              fillOpacity={0.2}
            />
          )}
          <Radar
            name="Your Score"
            dataKey="current"
            stroke="var(--primary)"
            fill="var(--primary)"
            fillOpacity={0.3}
          />
          {data.some((d) => typeof d.target === "number") && (
            <Radar
              name="Role Target"
              dataKey="target"
              stroke="#52525b"
              fill="#52525b"
              fillOpacity={0.12}
            />
          )}
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--card)",
              borderColor: "var(--border)",
              borderRadius: "8px",
              fontSize: "12px",
            }}
          />
          <Legend wrapperStyle={{ fontSize: "12px" }} />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function WeeklyCompletionBarChart({
  data,
  ariaSummary,
}: {
  data: { week: string; done: number; planned: number }[];
  ariaSummary: string;
}) {
  return (
    <div role="img" aria-label={ariaSummary} className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            dataKey="week"
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--card)",
              borderColor: "var(--border)",
              borderRadius: "8px",
              fontSize: "12px",
            }}
          />
          <Legend wrapperStyle={{ fontSize: "12px" }} />
          <Bar dataKey="planned" name="Planned tasks" fill="#d4d4d8" radius={[4, 4, 0, 0]} />
          <Bar dataKey="done" name="Completed" fill="var(--primary)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ReadinessTrendLineChart({
  data,
  ariaSummary,
}: {
  data: { label: string; readiness: number }[];
  ariaSummary: string;
}) {
  return (
    <div role="img" aria-label={ariaSummary} className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            dataKey="label"
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          />
          <YAxis
            domain={[0, 100]}
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--card)",
              borderColor: "var(--border)",
              borderRadius: "8px",
              fontSize: "12px",
            }}
          />
          <Line
            type="monotone"
            dataKey="readiness"
            name="Readiness %"
            stroke="var(--primary)"
            strokeWidth={2.5}
            dot={{ r: 4, fill: "var(--primary)" }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function WhatIfComparisonBarChart({
  data,
  ariaSummary,
}: {
  data: {
    skill: string;
    current: number;
    projected: number;
  }[];
  ariaSummary: string;
}) {
  if (data.length === 0) return null;

  return (
    <div role="img" aria-label={ariaSummary} className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            dataKey="skill"
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          />
          <YAxis
            domain={[0, 100]}
            allowDecimals={false}
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--card)",
              borderColor: "var(--border)",
              borderRadius: "8px",
              fontSize: "12px",
            }}
          />
          <Legend wrapperStyle={{ fontSize: "12px" }} />
          <Bar
            dataKey="current"
            name="Before (%)"
            fill="#d4d4d8"
            radius={[4, 4, 0, 0]}
            isAnimationActive={false}
          />
          <Bar
            dataKey="projected"
            name="Projected (%)"
            fill="var(--primary)"
            radius={[4, 4, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
