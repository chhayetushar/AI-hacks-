import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimitAdapter {
  consume(
    key: string,
    maxRequests: number,
    windowMs: number,
    nowMs?: number
  ): Promise<RateLimitResult>;
}

const globalRateStore = globalThis as unknown as {
  pathfinderRateBuckets?: Map<string, number[]>;
  pathfinderRateLimiter?: RateLimitAdapter;
  pathfinderUpstashWarned?: boolean;
};

function getBuckets(): Map<string, number[]> {
  if (!globalRateStore.pathfinderRateBuckets) {
    globalRateStore.pathfinderRateBuckets = new Map<string, number[]>();
  }
  return globalRateStore.pathfinderRateBuckets;
}

/**
 * Default in-memory sliding-window rate limiter with stale-bucket pruning.
 */
export class InMemoryRateLimitAdapter implements RateLimitAdapter {
  private readonly buckets: Map<string, number[]>;

  constructor(buckets?: Map<string, number[]>) {
    this.buckets = buckets ?? getBuckets();
  }

  async consume(
    key: string,
    maxRequests: number,
    windowMs: number,
    nowMs: number = Date.now()
  ): Promise<RateLimitResult> {
    const cutoff = nowMs - windowMs;
    const timestamps = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);

    // Occasional sweep when map grows to keep long-lived processes bounded
    if (this.buckets.size > 5000) {
      for (const [bucketKey, list] of this.buckets.entries()) {
        if (list.length === 0 || list[list.length - 1] <= cutoff) {
          this.buckets.delete(bucketKey);
        }
      }
    }

    if (timestamps.length >= maxRequests) {
      const oldest = timestamps[0] ?? nowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + windowMs - nowMs) / 1000)
      );
      this.buckets.set(key, timestamps);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    timestamps.push(nowMs);
    this.buckets.set(key, timestamps);
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - timestamps.length),
      retryAfterSeconds: 0,
    };
  }
}

/**
 * Distributed Upstash Redis REST sliding/fixed-window rate limiter (zero extra npm dependencies).
 * Falls back transparently to the in-memory limiter if Upstash REST calls fail.
 */
export class UpstashRedisRateLimitAdapter implements RateLimitAdapter {
  private readonly restUrl: string;
  private readonly restToken: string;
  private readonly fallback: InMemoryRateLimitAdapter;

  constructor(
    restUrl: string,
    restToken: string,
    fallback: InMemoryRateLimitAdapter = new InMemoryRateLimitAdapter()
  ) {
    this.restUrl = restUrl.replace(/\/+$/, "");
    this.restToken = restToken;
    this.fallback = fallback;
  }

  async consume(
    key: string,
    maxRequests: number,
    windowMs: number,
    nowMs: number = Date.now()
  ): Promise<RateLimitResult> {
    try {
      const redisKey = `rl:${key}`;
      const res = await fetch(`${this.restUrl}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.restToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", redisKey],
          ["PEXPIRE", redisKey, windowMs, "NX"],
          ["PTTL", redisKey],
        ]),
      });

      if (!res.ok) {
        throw new Error(`Upstash REST status ${res.status}`);
      }

      const data = (await res.json()) as { result?: unknown }[];
      const count = Number(data?.[0]?.result ?? 1);
      const pttl = Number(data?.[2]?.result ?? windowMs);
      const safePttlMs = pttl > 0 ? pttl : windowMs;

      if (count > maxRequests) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.max(1, Math.ceil(safePttlMs / 1000)),
        };
      }

      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - count),
        retryAfterSeconds: 0,
      };
    } catch (err) {
      if (!globalRateStore.pathfinderUpstashWarned) {
        globalRateStore.pathfinderUpstashWarned = true;
        logger.warn("[RATE_LIMIT_UPSTASH_FALLBACK]", {
          error: err instanceof Error ? err.message : "Upstash unavailable",
        });
      }
      return this.fallback.consume(key, maxRequests, windowMs, nowMs);
    }
  }
}

export function getRateLimitAdapter(): RateLimitAdapter {
  const env = getEnv();
  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) {
    return new UpstashRedisRateLimitAdapter(
      env.UPSTASH_REDIS_REST_URL,
      env.UPSTASH_REDIS_REST_TOKEN
    );
  }
  if (!globalRateStore.pathfinderRateLimiter) {
    globalRateStore.pathfinderRateLimiter = new InMemoryRateLimitAdapter();
  }
  return globalRateStore.pathfinderRateLimiter;
}

export function resetRateLimitsForTests(): void {
  globalRateStore.pathfinderRateBuckets?.clear();
  globalRateStore.pathfinderRateLimiter = undefined;
  globalRateStore.pathfinderUpstashWarned = false;
}

export function extractClientIp(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  return "unknown";
}

export async function consumeRateLimit(params: {
  key: string;
  maxRequests: number;
  windowMs: number;
  nowMs?: number;
  adapter?: RateLimitAdapter;
}): Promise<RateLimitResult> {
  const adapter = params.adapter ?? getRateLimitAdapter();
  return adapter.consume(
    params.key,
    params.maxRequests,
    params.windowMs,
    params.nowMs
  );
}

const AUTH_RATE_LIMITS: Record<
  "login" | "signup" | "demo",
  { maxRequests: number; windowMs: number }
> = {
  login: { maxRequests: 10, windowMs: 15 * 60 * 1000 },
  signup: { maxRequests: 5, windowMs: 15 * 60 * 1000 },
  demo: { maxRequests: 10, windowMs: 15 * 60 * 1000 },
};

export async function checkAuthRateLimit(
  request: Request,
  action: "login" | "signup" | "demo"
): Promise<RateLimitResult> {
  const ip = extractClientIp(request);
  const cfg = AUTH_RATE_LIMITS[action];
  return consumeRateLimit({
    key: `auth:${action}:${ip}`,
    maxRequests: cfg.maxRequests,
    windowMs: cfg.windowMs,
  });
}
