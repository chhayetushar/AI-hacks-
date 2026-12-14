import { consumeRateLimit, type RateLimitResult } from "@/lib/rate-limit";

const AI_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const AI_MAX_REQUESTS = 20;

export async function checkAiRateLimit(userId: string): Promise<RateLimitResult> {
  return consumeRateLimit({
    key: `ai:${userId}`,
    maxRequests: AI_MAX_REQUESTS,
    windowMs: AI_WINDOW_MS,
  });
}
