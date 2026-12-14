import { z } from "zod";
import {
  DEV_FALLBACK_JWT_SECRET,
  resetJwtWarningsForTests,
  resolveJwtSecret,
} from "@/lib/jwt-secret";
import { logger } from "@/lib/logger";

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
export { DEV_FALLBACK_JWT_SECRET, resolveJwtSecret };

export interface ValidatedEnv {
  NODE_ENV: "development" | "test" | "production";
  DATABASE_URL: string;
  DIRECT_URL: string;
  JWT_SECRET: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL: string;
  GITHUB_TOKEN?: string;
  ENABLE_DEMO_LOGIN: boolean;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
  NEXT_PUBLIC_APP_URL?: string;
  SENTRY_DSN?: string;
}

const warnedKeys = new Set<string>();

function warnOnce(key: string, message: string): void {
  if (process.env.NODE_ENV === "test") return;
  if (warnedKeys.has(key)) return;
  warnedKeys.add(key);
  logger.warn(message, { code: "ENV_WARN", warningKey: key });
}

export function resetEnvWarningsForTests(): void {
  warnedKeys.clear();
  resetJwtWarningsForTests();
}

function emptyToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function isPostgresUrl(value: string): boolean {
  return /^postgres(?:ql)?:\/\/.+/i.test(value);
}

function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

const baseEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().optional(),
  DIRECT_URL: z.string().optional(),
  JWT_SECRET: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
  GITHUB_TOKEN: z.string().optional(),
  ENABLE_DEMO_LOGIN: z.string().optional(),
  UPSTASH_REDIS_REST_URL: z.string().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  NEXT_PUBLIC_APP_URL: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
});

function parseEnableDemoLogin(
  raw: string | undefined,
  isProd: boolean
): { value: boolean; issue?: string } {
  const cleaned = emptyToUndefined(raw);
  if (!cleaned) return { value: true };
  const lower = cleaned.toLowerCase();
  if (lower === "true" || lower === "1" || lower === "yes") {
    return { value: true };
  }
  if (lower === "false" || lower === "0" || lower === "no") {
    return { value: false };
  }
  if (isProd) {
    return {
      value: true,
      issue: `ENABLE_DEMO_LOGIN must be "true" or "false" (got "${cleaned}").`,
    };
  }
  warnOnce(
    "ENABLE_DEMO_LOGIN_INVALID",
    `Invalid ENABLE_DEMO_LOGIN="${cleaned}"; defaulting to true in development.`
  );
  return { value: true };
}

/**
 * Validate server and NEXT_PUBLIC_* environment variables using Zod.
 * Fails fast in NODE_ENV=production; logs clear warnings and uses safe defaults in dev/test.
 */
export function validateEnv(
  rawEnv: Record<string, string | undefined> = process.env
): ValidatedEnv {
  const base = baseEnvSchema.parse({
    NODE_ENV: emptyToUndefined(rawEnv.NODE_ENV) ?? "development",
    DATABASE_URL: rawEnv.DATABASE_URL,
    DIRECT_URL: rawEnv.DIRECT_URL,
    JWT_SECRET: rawEnv.JWT_SECRET,
    GEMINI_API_KEY: rawEnv.GEMINI_API_KEY,
    GEMINI_MODEL: rawEnv.GEMINI_MODEL,
    GITHUB_TOKEN: rawEnv.GITHUB_TOKEN,
    ENABLE_DEMO_LOGIN: rawEnv.ENABLE_DEMO_LOGIN,
    UPSTASH_REDIS_REST_URL: rawEnv.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: rawEnv.UPSTASH_REDIS_REST_TOKEN,
    NEXT_PUBLIC_APP_URL: rawEnv.NEXT_PUBLIC_APP_URL,
    SENTRY_DSN: rawEnv.SENTRY_DSN,
  });

  const isProd = base.NODE_ENV === "production";
  const errors: string[] = [];

  const databaseUrlRaw = emptyToUndefined(base.DATABASE_URL);
  if (!databaseUrlRaw) {
    if (isProd) {
      errors.push("DATABASE_URL is required in production.");
    } else {
      warnOnce("DATABASE_URL_MISSING", "DATABASE_URL is not set.");
    }
  } else if (!isPostgresUrl(databaseUrlRaw)) {
    if (isProd) {
      errors.push("DATABASE_URL must be a valid postgresql:// or postgres:// connection string.");
    } else {
      warnOnce(
        "DATABASE_URL_SCHEME",
        "DATABASE_URL does not look like a PostgreSQL connection string (expected postgresql://...)."
      );
    }
  }

  const directUrlRaw = emptyToUndefined(base.DIRECT_URL);
  if (directUrlRaw && !isPostgresUrl(directUrlRaw)) {
    if (isProd) {
      errors.push("DIRECT_URL must be a valid postgresql:// or postgres:// connection string.");
    } else {
      warnOnce("DIRECT_URL_SCHEME", "DIRECT_URL does not look like a PostgreSQL URL.");
    }
  }

  let jwtSecret = DEV_FALLBACK_JWT_SECRET;
  try {
    jwtSecret = resolveJwtSecret(base.JWT_SECRET, base.NODE_ENV);
  } catch (err) {
    errors.push(
      err instanceof Error
        ? err.message.replace(/^Invalid environment configuration:\s*/, "")
        : "JWT_SECRET is invalid."
    );
  }

  const demoParsed = parseEnableDemoLogin(base.ENABLE_DEMO_LOGIN, isProd);
  if (demoParsed.issue) {
    errors.push(demoParsed.issue);
  }

  const upstashUrl = emptyToUndefined(base.UPSTASH_REDIS_REST_URL);
  const upstashToken = emptyToUndefined(base.UPSTASH_REDIS_REST_TOKEN);
  if (upstashUrl && !isHttpUrl(upstashUrl)) {
    if (isProd) {
      errors.push("UPSTASH_REDIS_REST_URL must be a valid http:// or https:// URL.");
    } else {
      warnOnce("UPSTASH_URL_INVALID", "UPSTASH_REDIS_REST_URL is not a valid HTTP(S) URL.");
    }
  }
  if (upstashUrl && !upstashToken) {
    if (isProd) {
      errors.push("UPSTASH_REDIS_REST_TOKEN is required when UPSTASH_REDIS_REST_URL is set.");
    } else {
      warnOnce(
        "UPSTASH_TOKEN_MISSING",
        "UPSTASH_REDIS_REST_URL is set without UPSTASH_REDIS_REST_TOKEN; falling back to in-memory rate limiting."
      );
    }
  }

  const nextPublicAppUrl = emptyToUndefined(base.NEXT_PUBLIC_APP_URL);
  if (nextPublicAppUrl && !isHttpUrl(nextPublicAppUrl)) {
    if (isProd) {
      errors.push("NEXT_PUBLIC_APP_URL must be a valid http:// or https:// URL.");
    } else {
      warnOnce("NEXT_PUBLIC_APP_URL_INVALID", "NEXT_PUBLIC_APP_URL is not a valid HTTP(S) URL.");
    }
  }

  const sentryDsn = emptyToUndefined(base.SENTRY_DSN);
  if (sentryDsn && !isHttpUrl(sentryDsn)) {
    if (isProd) {
      errors.push("SENTRY_DSN must be a valid http:// or https:// URL.");
    } else {
      warnOnce("SENTRY_DSN_INVALID", "SENTRY_DSN is not a valid HTTP(S) URL.");
    }
  }

  if (isProd && errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n- ${errors.join("\n- ")}`);
  }

  const geminiModel = emptyToUndefined(base.GEMINI_MODEL) ?? DEFAULT_GEMINI_MODEL;

  return {
    NODE_ENV: base.NODE_ENV,
    DATABASE_URL: databaseUrlRaw ?? "",
    DIRECT_URL: directUrlRaw ?? databaseUrlRaw ?? "",
    JWT_SECRET: jwtSecret,
    GEMINI_API_KEY: emptyToUndefined(base.GEMINI_API_KEY),
    GEMINI_MODEL: geminiModel,
    GITHUB_TOKEN: emptyToUndefined(base.GITHUB_TOKEN),
    ENABLE_DEMO_LOGIN: demoParsed.value,
    UPSTASH_REDIS_REST_URL:
      upstashUrl && isHttpUrl(upstashUrl) ? upstashUrl : undefined,
    UPSTASH_REDIS_REST_TOKEN: upstashToken,
    NEXT_PUBLIC_APP_URL:
      nextPublicAppUrl && isHttpUrl(nextPublicAppUrl) ? nextPublicAppUrl : undefined,
    SENTRY_DSN: sentryDsn && isHttpUrl(sentryDsn) ? sentryDsn : undefined,
  };
}

export function getEnv(): ValidatedEnv {
  return validateEnv(process.env);
}

export function isDemoLoginEnabled(): boolean {
  return getEnv().ENABLE_DEMO_LOGIN;
}
