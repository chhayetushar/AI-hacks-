import crypto from "node:crypto";
import { getEnv } from "@/lib/env";
import { redactLogData, redactString } from "@/lib/logger";

interface ParsedSentryDsn {
  endpoint: string;
  publicKey: string;
}

let cachedDsnSource: string | undefined;
let cachedParsedDsn: ParsedSentryDsn | null = null;

function parseSentryDsn(rawDsn: string | undefined): ParsedSentryDsn | null {
  if (!rawDsn) return null;
  if (cachedDsnSource === rawDsn) return cachedParsedDsn;

  cachedDsnSource = rawDsn;
  try {
    const u = new URL(rawDsn);
    const publicKey = u.username;
    const projectId = u.pathname.replace(/^\/+/, "");
    if (!publicKey || !projectId) {
      cachedParsedDsn = null;
      return null;
    }
    const basePath = u.pathname.split("/").slice(0, -1).join("/");
    cachedParsedDsn = {
      endpoint: `${u.protocol}//${u.host}${basePath}/api/${projectId}/envelope/`,
      publicKey,
    };
    return cachedParsedDsn;
  } catch {
    cachedParsedDsn = null;
    return null;
  }
}

/**
 * Lazy optional Sentry exception reporter.
 * Does nothing when SENTRY_DSN is unset; avoids heavy SDK bundling overhead.
 */
export async function captureException(
  err: unknown,
  context?: Record<string, unknown>
): Promise<boolean> {
  let rawDsn: string | undefined;
  try {
    rawDsn = getEnv().SENTRY_DSN;
  } catch {
    rawDsn = process.env.SENTRY_DSN?.trim() || undefined;
  }

  const parsed = parseSentryDsn(rawDsn);
  if (!parsed) return false;

  const eventId = crypto.randomUUID().replace(/-/g, "");
  const sentAt = new Date().toISOString();
  const errorName = err instanceof Error ? err.name : "Error";
  const errorMessage = redactString(
    err instanceof Error ? err.message : String(err ?? "Unknown error")
  );

  const envelopeHeader = JSON.stringify({
    event_id: eventId,
    sent_at: sentAt,
  });
  const itemHeader = JSON.stringify({ type: "event" });
  const payload = JSON.stringify({
    event_id: eventId,
    timestamp: Math.floor(Date.now() / 1000),
    platform: "node",
    level: "error",
    environment: process.env.NODE_ENV ?? "development",
    exception: {
      values: [{ type: errorName, value: errorMessage }],
    },
    extra: context ? redactLogData(context) : undefined,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(parsed.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=pathfinder-ai/0.1.0`,
      },
      body: `${envelopeHeader}\n${itemHeader}\n${payload}\n`,
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
