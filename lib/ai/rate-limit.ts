const WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_REQUESTS = 20;

const globalRateStore = globalThis as unknown as {
  aiRateLimiter?: Map<string, number[]>;
};

function getStore(): Map<string, number[]> {
  if (!globalRateStore.aiRateLimiter) {
    globalRateStore.aiRateLimiter = new Map<string, number[]>();
  }
  return globalRateStore.aiRateLimiter;
}

export function checkAiRateLimit(userId: string): {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
} {
  const store = getStore();
  const now = Date.now();
  const cutoff = now - WINDOW_MS;
  const timestamps = (store.get(userId) ?? []).filter((ts) => ts > cutoff);

  if (timestamps.length >= MAX_REQUESTS) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    store.set(userId, timestamps);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  timestamps.push(now);
  store.set(userId, timestamps);
  return {
    allowed: true,
    remaining: MAX_REQUESTS - timestamps.length,
    retryAfterSeconds: 0,
  };
}
