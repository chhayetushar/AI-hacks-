import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { logger, redactLogData, redactString } from "@/lib/logger";
import { REQUEST_ID_HEADER, withApiContext } from "@/lib/request-context";

const { mockQueryRaw } = vi.hoisted(() => ({
  mockQueryRaw: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    $queryRaw: mockQueryRaw,
  },
}));

import { GET as getHealth } from "@/app/api/health/route";
import { proxy } from "@/proxy";
import { captureException } from "@/lib/sentry";

describe("PHASE 3 structured logger & redaction (lib/logger.ts)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("redacts passwords, tokens, cookies, API keys, DSNs, Postgres URLs, and emails", () => {
    const rawJwt =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzEifQ.signaturepart123";
    const sensitiveText =
      `Failed connect postgres://admin:superpass@db.example.com:5432/app for user student@college.edu with Bearer secretToken123 Cookie: pathfinder_session=${rawJwt} AIzaSyTestKey12345678901234567 ghp_AbCdEf1234567890123456 https://abc123@o10.ingest.sentry.io/42`;

    const cleanStr = redactString(sensitiveText);
    expect(cleanStr).not.toContain("superpass");
    expect(cleanStr).not.toContain("student@college.edu");
    expect(cleanStr).not.toContain("secretToken123");
    expect(cleanStr).not.toContain(rawJwt);
    expect(cleanStr).not.toContain("AIzaSyTestKey");
    expect(cleanStr).not.toContain("ghp_AbCdEf");
    expect(cleanStr).not.toContain("abc123@o10");
    expect(cleanStr).toContain("[REDACTED_DATABASE_URL]");
    expect(cleanStr).toContain("[REDACTED_EMAIL]");
    expect(cleanStr).toContain("Bearer [REDACTED]");
    expect(cleanStr).toContain("[REDACTED_KEY]");
    expect(cleanStr).toContain("[REDACTED_DSN]");

    const redactedObj = redactLogData({
      userId: "user_1",
      sessionId: "sess_123",
      email: "aarav@nit.edu",
      password: "MyPassword!2026",
      passwordHash: "$2b$10$abcdef",
      authorization: "Bearer topsecret",
      cookie: "pathfinder_session=xyz",
      apiKey: "gemini-secret-key",
      token: "jwt-token-val",
      nested: {
        direct_url: "postgresql://postgres:pw@localhost:5432/db",
      },
    }) as Record<string, unknown>;

    expect(redactedObj.userId).toBe("user_1");
    expect(redactedObj.sessionId).toBe("sess_123");
    expect(redactedObj.email).toBe("[REDACTED_EMAIL]");
    expect(redactedObj.password).toBe("[REDACTED]");
    expect(redactedObj.passwordHash).toBe("[REDACTED]");
    expect(redactedObj.authorization).toBe("[REDACTED]");
    expect(redactedObj.cookie).toBe("[REDACTED]");
    expect(redactedObj.apiKey).toBe("[REDACTED]");
    expect(redactedObj.token).toBe("[REDACTED]");
    expect((redactedObj.nested as Record<string, unknown>).direct_url).toBe(
      "[REDACTED]"
    );
  });

  it("outputs valid JSON in production and readable text in development", () => {
    vi.stubEnv("NODE_ENV", "production");
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    logger.info("auth.login", {
      userId: "u1",
      email: "user@example.edu",
      password: "secret-password",
    });

    expect(infoSpy).toHaveBeenCalledTimes(1);
    const jsonLine = String(infoSpy.mock.calls[0][0]);
    const parsed = JSON.parse(jsonLine) as Record<string, unknown>;
    expect(parsed.level).toBe("info");
    expect(parsed.message).toBe("auth.login");
    expect(parsed.userId).toBe("u1");
    expect(parsed.email).toBe("[REDACTED_EMAIL]");
    expect(parsed.password).toBe("[REDACTED]");
    expect(typeof parsed.timestamp).toBe("string");

    infoSpy.mockClear();
    vi.stubEnv("NODE_ENV", "development");
    logger.info("dev.event", { step: 2, token: "abc123" });
    const devLine = String(infoSpy.mock.calls[0][0]);
    expect(devLine).toContain("[INFO]");
    expect(devLine).toContain("dev.event");
    expect(devLine).toContain("step=2");
    expect(devLine).toContain("token=[REDACTED]");
    expect(devLine).not.toContain("abc123");
  });

  it("propagates x-request-id in AsyncLocalStorage and response headers via withApiContext", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const handler = withApiContext(async () => {
      logger.info("inside.handler", { ok: true });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const resWithClientReqId = await handler(
      new Request("https://pathfinder.local/api/test", {
        headers: { "x-request-id": "req_valid_12345" },
      })
    );
    expect(resWithClientReqId.headers.get(REQUEST_ID_HEADER)).toBe(
      "req_valid_12345"
    );
    expect(String(infoSpy.mock.calls[0][0])).toContain("req_vali");

    // Malformed incoming header is replaced with a fresh UUID
    const resInvalidHeader = await handler(
      new Request("https://pathfinder.local/api/test", {
        headers: { "x-request-id": "bad header/!" },
      })
    );
    const assigned = resInvalidHeader.headers.get(REQUEST_ID_HEADER);
    expect(assigned).toBeTruthy();
    expect(assigned).not.toContain("bad");
  });
});

describe("PHASE 3 health endpoint & lazy optional Sentry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("returns 200 with strict safe schema and x-request-id when DB is up", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("GEMINI_MODEL", "secret-model-name");
    vi.stubEnv("DATABASE_URL", "postgresql://user:supersecret@localhost:5432/app");
    mockQueryRaw.mockResolvedValueOnce([{ "?column?": 1 }]);

    const res = await getHealth(
      new Request("https://pathfinder.local/api/health")
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBeTruthy();

    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["aiMode", "db", "status", "version"]);
    expect(body.status).toBe("ok");
    expect(body.db).toBe("up");
    expect(body.aiMode).toBe("fallback");
    expect(typeof body.version).toBe("string");

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("supersecret");
    expect(serialized).not.toContain("secret-model-name");
  });

  it("reports aiMode=live when GEMINI_API_KEY is present without revealing the key", async () => {
    vi.stubEnv("GEMINI_API_KEY", "AIzaSyFakeKeyDoNotExpose123456");
    mockQueryRaw.mockResolvedValueOnce([{ "?column?": 1 }]);

    const res = await getHealth(
      new Request("https://pathfinder.local/api/health")
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.aiMode).toBe("live");
    expect(JSON.stringify(body)).not.toContain("AIzaSyFakeKey");
  });

  it("returns 503 degraded without exposing DB error details when query fails", async () => {
    mockQueryRaw.mockRejectedValueOnce(
      new Error("connect ECONNREFUSED postgres://admin:pw@db.internal:5432/prod")
    );

    const res = await getHealth(
      new Request("https://pathfinder.local/api/health")
    );
    expect(res.status).toBe(503);
    expect(res.headers.get("x-request-id")).toBeTruthy();

    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe("degraded");
    expect(body.db).toBe("down");
    expect(Object.keys(body).sort()).toEqual(["aiMode", "db", "status", "version"]);
    expect(JSON.stringify(body)).not.toContain("ECONNREFUSED");
    expect(JSON.stringify(body)).not.toContain("postgres://");
  });

  it("allows unauthenticated GET /api/health through proxy with x-request-id header", async () => {
    const req = new NextRequest("http://localhost:3000/api/health");
    const res = await proxy(req);
    expect(res.status).not.toBe(401);
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });

  it("skips Sentry silently when SENTRY_DSN is unset and redacts errors when set", async () => {
    vi.stubEnv("SENTRY_DSN", "");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await captureException(new Error("boom"))).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    vi.stubEnv("SENTRY_DSN", "https://pubkey123@o1.ingest.sentry.io/999");
    fetchSpy.mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const sent = await captureException(
      new Error("Crash for test@student.edu on postgres://u:p@host/db"),
      { email: "test@student.edu" }
    );
    expect(sent).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const bodyText = String(fetchSpy.mock.calls[0][1]?.body ?? "");
    expect(bodyText).not.toContain("test@student.edu");
    expect(bodyText).not.toContain("postgres://u:p@host/db");
    expect(bodyText).toContain("[REDACTED_EMAIL]");
    expect(bodyText).toContain("[REDACTED_DATABASE_URL]");
  });
});
