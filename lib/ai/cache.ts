import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalize(v)}`).join(",")}}`;
}

export function buildAiCacheKey(feature: string, normalizedInput: unknown): string {
  const payload = `${feature}:${canonicalize(normalizedInput)}`;
  return crypto.createHash("sha256").update(payload).digest("hex");
}

export async function getCachedAiOutput<T>(
  key: string,
  schema: z.ZodType<T>
): Promise<T | null> {
  try {
    const entry = await prisma.aiCache.findUnique({ where: { key } });
    if (!entry) return null;
    const parsed = schema.safeParse(entry.output);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function setCachedAiOutput(
  key: string,
  feature: string,
  output: unknown
): Promise<void> {
  try {
    await prisma.aiCache.upsert({
      where: { key },
      update: {
        output: output as Prisma.InputJsonValue,
        createdAt: new Date(),
      },
      create: {
        key,
        feature,
        output: output as Prisma.InputJsonValue,
      },
    });
  } catch (err) {
    console.warn("[AI_CACHE_WRITE_FAILED]", err instanceof Error ? err.message : "error");
  }
}
