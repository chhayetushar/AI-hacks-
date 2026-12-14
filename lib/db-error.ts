export interface DbConnectionHint {
  code: "P1000" | "P1001";
  message: string;
}

/**
 * Extract strictly host:port from DATABASE_URL without ever returning credentials or paths.
 */
export function extractSafeDbHostPort(databaseUrl?: string): string {
  const raw = databaseUrl?.trim();
  if (!raw) return "configured host";
  try {
    const u = new URL(raw);
    if (u.hostname) {
      return `${u.hostname}:${u.port || "5432"}`;
    }
  } catch {
    // Fallback regex avoids leaking credentials if URL was malformed
    const atMatch = raw.match(/@([^/?#]+)/);
    if (atMatch?.[1]) {
      return atMatch[1].includes(":") ? atMatch[1] : `${atMatch[1]}:5432`;
    }
  }
  return "configured host";
}

/**
 * Detect Prisma connection/authentication error codes (P1000 / P1001) across
 * PrismaClientInitializationError (errorCode) and PrismaClientKnownRequestError (code).
 */
export function classifyPrismaConnectionError(
  err: unknown,
  databaseUrl?: string
): DbConnectionHint | null {
  if (!err || typeof err !== "object") return null;

  const candidate = err as {
    code?: unknown;
    errorCode?: unknown;
    message?: unknown;
  };
  const code =
    typeof candidate.errorCode === "string"
      ? candidate.errorCode
      : typeof candidate.code === "string"
        ? candidate.code
        : "";
  const msg = typeof candidate.message === "string" ? candidate.message : "";

  if (
    code === "P1000" ||
    /Authentication failed against database server|provided database credentials .* are not valid|\bP1000\b/i.test(
      msg
    )
  ) {
    return {
      code: "P1000",
      message:
        "Database authentication failed: check DATABASE_URL user/password and URL-encoding",
    };
  }

  if (
    code === "P1001" ||
    /Can't reach database server|\bP1001\b/i.test(msg)
  ) {
    const hostPort = extractSafeDbHostPort(databaseUrl);
    return {
      code: "P1001",
      message: `Database unreachable at ${hostPort}: check PostgreSQL service, host, and port`,
    };
  }

  return null;
}
