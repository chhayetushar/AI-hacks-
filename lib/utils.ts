import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function formatHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  return `${rounded}h`;
}

export function scoreToLevelLabel(score: number): "None" | "Beginner" | "Intermediate" | "Advanced" {
  if (score < 25) return "None";
  if (score < 50) return "Beginner";
  if (score < 75) return "Intermediate";
  return "Advanced";
}

export function selfLevelToScore(selfLevel: number): number {
  switch (selfLevel) {
    case 1:
      return 30;
    case 2:
      return 60;
    case 3:
      return 85;
    default:
      return 0;
  }
}

export function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
