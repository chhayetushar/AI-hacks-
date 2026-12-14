import { prisma } from "@/lib/db";

export const DEFAULT_AI_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const QUIZ_SESSION_FALLBACK_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const ACTIVITY_RETENTION_DAYS = 400; // preserves > 365-day study heatmap
export const CLEANUP_INTERVAL_MS = 15 * 60 * 1000; // run at most once per 15m lazily

let lastCleanupAtMs = 0;
let cleanupInFlight: Promise<CleanupSummary> | null = null;

export interface CleanupSummary {
  skipped: boolean;
  aiCacheDeleted: number;
  quizSessionsDeleted: number;
  activitiesDeleted: number;
}

export function resetCleanupScheduleForTests(): void {
  lastCleanupAtMs = 0;
  cleanupInFlight = null;
}

/**
 * Delete expired AiCache entries, expired QuizSessions, and old Activity rows beyond retention.
 * Throttled by default so request hot paths incur minimal DB overhead.
 */
export async function pruneExpiredRecords(opts?: {
  now?: Date;
  force?: boolean;
  aiCacheFallbackTtlMs?: number;
  activityRetentionDays?: number;
}): Promise<CleanupSummary> {
  const now = opts?.now ?? new Date();
  const nowMs = now.getTime();

  if (!opts?.force) {
    if (cleanupInFlight) return cleanupInFlight;
    if (nowMs - lastCleanupAtMs < CLEANUP_INTERVAL_MS) {
      return {
        skipped: true,
        aiCacheDeleted: 0,
        quizSessionsDeleted: 0,
        activitiesDeleted: 0,
      };
    }
  }

  lastCleanupAtMs = nowMs;

  const aiCutoff = new Date(
    nowMs - (opts?.aiCacheFallbackTtlMs ?? DEFAULT_AI_CACHE_TTL_MS)
  );
  const quizFallbackCutoff = new Date(nowMs - QUIZ_SESSION_FALLBACK_TTL_MS);
  const activityCutoff = new Date(
    nowMs -
      (opts?.activityRetentionDays ?? ACTIVITY_RETENTION_DAYS) *
        24 *
        60 *
        60 *
        1000
  );

  const run = (async (): Promise<CleanupSummary> => {
    const [aiRes, quizRes, actRes] = await Promise.all([
      prisma.aiCache
        .deleteMany({
          where: {
            OR: [
              { expiresAt: { lt: now } },
              { expiresAt: null, createdAt: { lt: aiCutoff } },
            ],
          },
        })
        .catch(() => ({ count: 0 })),
      prisma.quizSession
        .deleteMany({
          where: {
            OR: [
              { expiresAt: { lt: now } },
              { expiresAt: null, createdAt: { lt: quizFallbackCutoff } },
            ],
          },
        })
        .catch(() => ({ count: 0 })),
      prisma.activity
        .deleteMany({
          where: {
            createdAt: { lt: activityCutoff },
          },
        })
        .catch(() => ({ count: 0 })),
    ]);

    return {
      skipped: false,
      aiCacheDeleted: aiRes.count,
      quizSessionsDeleted: quizRes.count,
      activitiesDeleted: actRes.count,
    };
  })();

  if (!opts?.force) {
    cleanupInFlight = run.finally(() => {
      cleanupInFlight = null;
    });
    return cleanupInFlight;
  }

  return run;
}

/**
 * Trigger opportunistic non-blocking background pruning with built-in cooldown.
 */
export function scheduleLazyCleanup(): void {
  const nowMs = Date.now();
  if (cleanupInFlight || nowMs - lastCleanupAtMs < CLEANUP_INTERVAL_MS) {
    return;
  }
  void pruneExpiredRecords().catch(() => {
    // Non-fatal lazy maintenance
  });
}
