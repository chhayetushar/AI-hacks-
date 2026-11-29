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
            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          />
          <PolarRadiusAxis
            angle={30}
            domain={[0, 100]}
            tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
          />
          {showBaseline && (
            <Radar
              name="Self / Baseline"
              dataKey="baseline"
              stroke="#94a3b8"
              fill="#94a3b8"
              fillOpacity={0.2}
            />
          )}
          <Radar
            name="Your Score"
            dataKey="current"
            stroke="#4f46e5"
            fill="#4f46e5"
            fillOpacity={0.35}
          />
          {data.some((d) => typeof d.target === "number") && (
            <Radar
              name="Role Target"
              dataKey="target"
              stroke="#0d9488"
              fill="#0d9488"
              fillOpacity={0.12}
            />
          )}
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--card)",
              borderColor: "var(--border)",
              borderRadius: "12px",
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
            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--card)",
              borderColor: "var(--border)",
              borderRadius: "12px",
              fontSize: "12px",
            }}
          />
          <Legend wrapperStyle={{ fontSize: "12px" }} />
          <Bar dataKey="planned" name="Planned tasks" fill="#94a3b8" radius={[6, 6, 0, 0]} />
          <Bar dataKey="done" name="Completed" fill="#4f46e5" radius={[6, 6, 0, 0]} />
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
            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          />
          <YAxis
            domain={[0, 100]}
            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--card)",
              borderColor: "var(--border)",
              borderRadius: "12px",
              fontSize: "12px",
            }}
          />
          <Line
            type="monotone"
            dataKey="readiness"
            name="Readiness %"
            stroke="#0d9488"
            strokeWidth={3}
            dot={{ r: 4, fill: "#0d9488" }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
