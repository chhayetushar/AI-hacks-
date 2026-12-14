export type LogLevel = "debug" | "info" | "warn" | "error";

let requestIdResolver: (() => string | undefined) | null = null;

/**
 * Allows Node-only request-context module to supply AsyncLocalStorage requestId
 * while keeping lib/logger safe for Edge and browser bundles.
 */
export function registerRequestIdResolver(
  resolver: (() => string | undefined) | null
): void {
  requestIdResolver = resolver;
}

const SENSITIVE_KEY_RE =
  /(?:password|passhash|passwd|secret|jwt|token|cookie|set-cookie|authorization|apikey|api_key|privatekey|dsn|database_url|direct_url|connectionstring|credentials)/i;
const EMAIL_KEY_RE = /(?:^|_)email(?:s)?$/i;

const POSTGRES_URL_RE = /\bpostgres(?:ql)?:\/\/[^\s"'`]+/gi;
const SENTRY_DSN_RE = /\bhttps?:\/\/[^\s@"'`]+@[^\s"'`]+\/\d+/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const KEY_PREFIX_RE =
  /\b(?:AIza[0-9A-Za-z\-_]{16,}|gh[pousr]_[0-9A-Za-z_]{12,}|github_pat_[0-9A-Za-z_]{12,}|sk-[0-9A-Za-z]{16,}|xox[baprs]-[0-9A-Za-z-]{10,})\b/g;
const JWT_TOKEN_RE =
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const COOKIE_PAIR_RE =
  /\b(pathfinder_session|session|token|jwt|auth)=([^;\s,"']+)/gi;
const EMAIL_VALUE_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

export function redactString(input: string): string {
  return input
    .replace(POSTGRES_URL_RE, "[REDACTED_DATABASE_URL]")
    .replace(SENTRY_DSN_RE, "[REDACTED_DSN]")
    .replace(BEARER_RE, "Bearer [REDACTED]")
    .replace(KEY_PREFIX_RE, "[REDACTED_KEY]")
    .replace(JWT_TOKEN_RE, "[REDACTED_JWT]")
    .replace(COOKIE_PAIR_RE, "$1=[REDACTED]")
    .replace(EMAIL_VALUE_RE, "[REDACTED_EMAIL]");
}

export function redactLogData(
  value: unknown,
  seen: WeakSet<object> = new WeakSet(),
  depth = 0
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString();

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
    };
  }

  if (depth > 5) return "[TRUNCATED]";
  if (typeof value !== "object") return String(value);

  if (seen.has(value)) return "[CIRCULAR]";
  seen.add(value);

  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactLogData(item, seen, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      out[key] = "[REDACTED]";
    } else if (EMAIL_KEY_RE.test(key)) {
      out[key] = "[REDACTED_EMAIL]";
    } else {
      out[key] = redactLogData(val, seen, depth + 1);
    }
  }
  return out;
}

function formatReadable(
  level: LogLevel,
  message: string,
  meta: Record<string, unknown>
): string {
  const reqTag =
    typeof meta.requestId === "string" && meta.requestId
      ? ` [req:${meta.requestId.slice(0, 8)}]`
      : "";
  const extraEntries = Object.entries(meta)
    .filter(([k, v]) => k !== "requestId" && v !== undefined)
    .map(([k, v]) => {
      const rendered =
        typeof v === "string" ? v : JSON.stringify(v);
      return `${k}=${rendered}`;
    });
  const suffix = extraEntries.length > 0 ? ` ${extraEntries.join(" ")}` : "";
  return `[${level.toUpperCase()}]${reqTag} ${message}${suffix}`;
}

function emit(
  level: LogLevel,
  message: string,
  meta?: Record<string, unknown>
): void {
  const activeRequestId = requestIdResolver?.();
  const safeMessage = redactString(message);
  const baseMeta: Record<string, unknown> = {
    ...(activeRequestId ? { requestId: activeRequestId } : {}),
    ...(meta ?? {}),
  };
  const safeMeta = (redactLogData(baseMeta) ?? {}) as Record<string, unknown>;

  const isProd = process.env.NODE_ENV === "production";
  const output = isProd
    ? JSON.stringify({
        timestamp: new Date().toISOString(),
        level,
        message: safeMessage,
        ...safeMeta,
      })
    : formatReadable(level, safeMessage, safeMeta);

  if (level === "error") {
    console.error(output);
  } else if (level === "warn") {
    console.warn(output);
  } else if (level === "debug") {
    console.debug(output);
  } else {
    console.info(output);
  }
}

export interface Logger {
  debug: (message: string, meta?: Record<string, unknown>) => void;
  info: (message: string, meta?: Record<string, unknown>) => void;
  warn: (message: string, meta?: Record<string, unknown>) => void;
  error: (message: string, meta?: Record<string, unknown>) => void;
  child: (boundMeta: Record<string, unknown>) => Logger;
}

export function createLogger(boundMeta: Record<string, unknown> = {}): Logger {
  const merge = (meta?: Record<string, unknown>) =>
    Object.keys(boundMeta).length > 0 || meta
      ? { ...boundMeta, ...(meta ?? {}) }
      : undefined;

  return {
    debug: (message, meta) => emit("debug", message, merge(meta)),
    info: (message, meta) => emit("info", message, merge(meta)),
    warn: (message, meta) => emit("warn", message, merge(meta)),
    error: (message, meta) => emit("error", message, merge(meta)),
    child: (extra) => createLogger({ ...boundMeta, ...extra }),
  };
}

export const logger = createLogger();
