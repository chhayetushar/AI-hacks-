import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleApiError } from "@/lib/api-response";
import { classifyPrismaConnectionError, extractSafeDbHostPort } from "@/lib/db-error";
import { getEnvLoadOrder, loadNextCompatibleEnv } from "@/lib/env-loader";
import { validateEnv } from "@/lib/env";

const { mockQueryRaw } = vi.hoisted(() => ({
  mockQueryRaw: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    $queryRaw: mockQueryRaw,
  },
}));

import { resetStartupCheckForTests, runStartupChecks } from "@/instrumentation";

describe("STEP 3 env precedence consistency (Next.js, prisma.config.ts, lib/env.ts)", () => {
  const createdDirs: string[] = [];

  afterEach(() => {
    while (createdDirs.length > 0) {
      const dir = createdDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("matches Next.js precedence order (.env.<mode>.local > .env.local > .env.<mode> > .env) and process.env override", () => {
    expect(getEnvLoadOrder("development")).toEqual([
      ".env.development.local",
      ".env.local",
      ".env.development",
      ".env",
    ]);
    expect(getEnvLoadOrder("production")).toEqual([
      ".env.production.local",
      ".env.local",
      ".env.production",
      ".env",
    ]);
    expect(getEnvLoadOrder("test")).toEqual([".env.test.local", ".env.test", ".env"]);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-env-"));
    createdDirs.push(tmpDir);

    fs.writeFileSync(
      path.join(tmpDir, ".env"),
      'DATABASE_URL="postgresql://u:fromenv@localhost:5432/db_env"\nDIRECT_URL="postgresql://u:fromenv@localhost:5432/db_env_direct"\n'
    );
    fs.writeFileSync(
      path.join(tmpDir, ".env.local"),
      'DATABASE_URL="postgresql://u:fromlocal@localhost:5432/db_local"\n'
    );
    fs.writeFileSync(
      path.join(tmpDir, ".env.production.local"),
      'DATABASE_URL="postgresql://u:fromprodlocal@localhost:5432/db_prodlocal"\n'
    );

    // Case 1: Production without process.env -> .env.production.local wins for DATABASE_URL, .env supplies DIRECT_URL
    const prodTarget: Record<string, string | undefined> = {
      NODE_ENV: "production",
      JWT_SECRET: "a-very-strong-production-secret-32chars!",
    };
    loadNextCompatibleEnv({ cwd: tmpDir, nodeEnv: "production", targetEnv: prodTarget });
    const validatedProd = validateEnv(prodTarget);
    expect(validatedProd.DATABASE_URL).toBe(
      "postgresql://u:fromprodlocal@localhost:5432/db_prodlocal"
    );
    expect(validatedProd.DIRECT_URL).toBe(
      "postgresql://u:fromenv@localhost:5432/db_env_direct"
    );

    // Case 2: Development -> .env.local wins over .env
    const devTarget: Record<string, string | undefined> = {
      NODE_ENV: "development",
      JWT_SECRET: "a-very-strong-development-secret-32chars",
    };
    loadNextCompatibleEnv({ cwd: tmpDir, nodeEnv: "development", targetEnv: devTarget });
    const validatedDev = validateEnv(devTarget);
    expect(validatedDev.DATABASE_URL).toBe(
      "postgresql://u:fromlocal@localhost:5432/db_local"
    );

    // Case 3: Existing process.env always wins over .env files
    const overrideTarget: Record<string, string | undefined> = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://override:pw@localhost:5432/override_db",
      JWT_SECRET: "a-very-strong-production-secret-32chars!",
    };
    loadNextCompatibleEnv({ cwd: tmpDir, nodeEnv: "production", targetEnv: overrideTarget });
    const validatedOverride = validateEnv(overrideTarget);
    expect(validatedOverride.DATABASE_URL).toBe(
      "postgresql://override:pw@localhost:5432/override_db"
    );
  });
});

describe("STEP 5 database P1000/P1001 error hardening and startup checks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStartupCheckForTests();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("extracts safe host:port without credentials", () => {
    expect(
      extractSafeDbHostPort("postgresql://postgres:TopSecret123@db.internal:6432/app?sslmode=require")
    ).toBe("db.internal:6432");
    expect(extractSafeDbHostPort("postgresql://user:pw@localhost/app")).toBe(
      "localhost:5432"
    );
  });

  it("logs actionable hints for Prisma P1000 & P1001 without leaking secrets and returns generic 500", async () => {
    vi.stubEnv(
      "DATABASE_URL",
      "postgresql://postgres:MySuperSecretPw@db.example.com:6543/pathfinder"
    );
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const authErr = new Prisma.PrismaClientInitializationError(
      "Authentication failed against database server at `db.example.com`, the provided database credentials for `postgres` are not valid.",
      "6.19.3",
      "P1000"
    );
    const res1000 = handleApiError(authErr);
    expect(res1000.status).toBe(500);
    const body1000 = (await res1000.json()) as { error: { code: string; message: string } };
    expect(body1000.error.code).toBe("INTERNAL_ERROR");
    expect(body1000.error.message).toBe("An unexpected error occurred.");
    expect(JSON.stringify(body1000)).not.toContain("P1000");
    expect(JSON.stringify(body1000)).not.toContain("MySuperSecretPw");

    const authLogLine = String(errSpy.mock.calls[0][0]);
    expect(authLogLine).toContain("Database authentication failed");
    expect(authLogLine).toContain("P1000");
    expect(authLogLine).not.toContain("MySuperSecretPw");

    errSpy.mockClear();

    const reachErr = new Prisma.PrismaClientKnownRequestError(
      "Can't reach database server at `db.example.com:6543`",
      { code: "P1001", clientVersion: "6.19.3" }
    );
    const res1001 = handleApiError(reachErr);
    expect(res1001.status).toBe(500);
    const body1001 = (await res1001.json()) as { error: { code: string; message: string } };
    expect(body1001.error.code).toBe("INTERNAL_ERROR");

    const reachLogLine = String(errSpy.mock.calls[0][0]);
    expect(reachLogLine).toContain("Database unreachable at db.example.com:6543");
    expect(reachLogLine).toContain("P1001");
    expect(reachLogLine).not.toContain("MySuperSecretPw");

    expect(classifyPrismaConnectionError(new Error("unrelated error"))).toBeNull();
  });

  it("warns on file: URL in non-production startup and logs once without crashing on production DB failure", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DATABASE_URL", "file:./dev.db");
    vi.stubEnv("NEXT_PHASE", "");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await runStartupChecks();
    expect(
      warnSpy.mock.calls.some((c) => String(c[0]).includes("SQLite leftover"))
    ).toBe(true);

    // Production startup DB check failure logs once and does not reject/crash
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "postgresql://postgres:secretpw@localhost:5432/pathfinder");
    vi.stubEnv("JWT_SECRET", "prod-secret-with-at-least-32-characters-long");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockQueryRaw.mockRejectedValue(
      new Prisma.PrismaClientInitializationError(
        "Authentication failed against database server",
        "6.19.3",
        "P1000"
      )
    );

    await expect(runStartupChecks()).resolves.toBeUndefined();
    await expect(runStartupChecks()).resolves.toBeUndefined();

    const dbFailLogs = errSpy.mock.calls.filter((c) =>
      String(c[0]).includes("Startup database check failed")
    );
    expect(dbFailLogs).toHaveLength(1);
    expect(String(dbFailLogs[0][0])).not.toContain("secretpw");
  });
});
