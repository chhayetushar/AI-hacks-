import { logger } from "@/lib/logger";

export const DEV_FALLBACK_JWT_SECRET = "pathfinder-ai-local-dev-secret-key-2026";

const warnedJwtKeys = new Set<string>();

function warnJwtOnce(key: string, message: string): void {
  if (process.env.NODE_ENV === "test") return;
  if (warnedJwtKeys.has(key)) return;
  warnedJwtKeys.add(key);
  logger.warn(message, { code: "ENV_WARN", warningKey: key });
}

export function resetJwtWarningsForTests(): void {
  warnedJwtKeys.clear();
}

/**
 * Validate JWT_SECRET using the production 32-character minimum while keeping
 * module imports free of Node fs APIs so Edge/proxy bundles stay warning-free.
 */
export function resolveJwtSecret(
  rawSecret: string | undefined,
  nodeEnv: string = "development"
): string {
  const secret = rawSecret?.trim() || undefined;
  if (nodeEnv === "production") {
    if (!secret || secret.length < 32) {
      throw new Error(
        "Invalid environment configuration: JWT_SECRET must be at least 32 characters in production."
      );
    }
    return secret;
  }

  if (!secret) {
    warnJwtOnce(
      "JWT_SECRET_MISSING",
      "JWT_SECRET is not set; using local development fallback secret. Set a 32+ character secret before deploying."
    );
    return DEV_FALLBACK_JWT_SECRET;
  }

  if (secret.length < 32) {
    warnJwtOnce(
      "JWT_SECRET_SHORT",
      "JWT_SECRET is under 32 characters (production requires 32+ characters)."
    );
  }

  return secret.length >= 16 ? secret : DEV_FALLBACK_JWT_SECRET;
}
