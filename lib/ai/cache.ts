import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { DEFAULT_AI_CACHE_TTL_MS, scheduleLazyCleanup } from "@/lib/cleanup";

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

export function isAiCacheEntryExpired(
  entry: { createdAt: Date; expiresAt?: Date | null },
  now: Date = new Date(),
  fallbackTtlMs: number = DEFAULT_AI_CACHE_TTL_MS
): boolean {
  if (entry.expiresAt) {
    return entry.expiresAt.getTime() <= now.getTime();
  }
  return now.getTime() - entry.createdAt.getTime() >= fallbackTtlMs;
}

export async function getCachedAiOutput<T>(
  key: string,
  schema: z.ZodType<T>,
  fallbackTtlMs: number = DEFAULT_AI_CACHE_TTL_MS
): Promise<T | null> {
  scheduleLazyCleanup();
  try {
    const entry = await prisma.aiCache.findUnique({ where: { key } });
    if (!entry) return null;
    if (isAiCacheEntryExpired(entry, new Date(), fallbackTtlMs)) {
      void prisma.aiCache.delete({ where: { key } }).catch(() => {});
      return null;
    }
    const parsed = schema.safeParse(entry.output);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function setCachedAiOutput(
  key: string,
  feature: string,
  output: unknown,
  ttlMs: number = DEFAULT_AI_CACHE_TTL_MS
): Promise<void> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);
  scheduleLazyCleanup();
  try {
    await prisma.aiCache.upsert({
      where: { key },
      update: {
        output: output as Prisma.InputJsonValue,
        createdAt: now,
        expiresAt,
      },
      create: {
        key,
        feature,
        output: output as Prisma.InputJsonValue,
        createdAt: now,
        expiresAt,
      },
    });
  } catch (err) {
    logger.warn("[AI_CACHE_WRITE_FAILED]", {
      error: err instanceof Error ? err.message : "error",
    });
  }
}
