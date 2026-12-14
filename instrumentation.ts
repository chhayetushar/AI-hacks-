let startupDbCheckLogged = false;

export function resetStartupCheckForTests(): void {
  startupDbCheckLogged = false;
}

export async function runStartupChecks(): Promise<void> {
  if (process.env.NEXT_PHASE === "phase-production-build") {
    return;
  }

  await import("@/lib/request-context");
  const { getEnv } = await import("@/lib/env");
  const { logger } = await import("@/lib/logger");

  if (process.env.NODE_ENV !== "production") {
    const rawUrl = process.env.DATABASE_URL?.trim();
    if (rawUrl && rawUrl.toLowerCase().startsWith("file:")) {
      logger.warn(
        "DATABASE_URL starts with 'file:' (SQLite leftover). Update .env.local to a PostgreSQL postgresql:// URL.",
        { code: "SQLITE_URL_LEFTOVER" }
      );
    }
  }

  const env = getEnv();

  if (env.NODE_ENV === "production") {
    const { prisma } = await import("@/lib/db");
    const { classifyPrismaConnectionError } = await import("@/lib/db-error");
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch (err) {
      if (!startupDbCheckLogged) {
        startupDbCheckLogged = true;
        const hint = classifyPrismaConnectionError(err, env.DATABASE_URL);
        logger.error(
          hint
            ? `Startup database check failed: ${hint.message}`
            : "Startup database connectivity check failed; continuing without crashing process.",
          {
            code: hint?.code ?? "DB_STARTUP_CHECK_FAILED",
            error: err instanceof Error ? err.message : "Unknown database error",
          }
        );
      }
    }
  }
}

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await runStartupChecks();
  }
}
