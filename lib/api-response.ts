import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { classifyPrismaConnectionError } from "@/lib/db-error";
import { logger } from "@/lib/logger";
import { getRequestId } from "@/lib/request-context";
import { captureException } from "@/lib/sentry";

export type ApiErrorCode =
  | "BAD_REQUEST"
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

export function apiError(
  code: ApiErrorCode,
  message: string,
  status: number,
  details?: unknown,
  headers?: HeadersInit
) {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
    { status, ...(headers ? { headers } : {}) }
  );
}

export function handleApiError(err: unknown) {
  unstable_rethrow(err);
  if (err instanceof ZodError) {
    const firstIssue = err.issues[0];
    return apiError(
      "VALIDATION_ERROR",
      firstIssue?.message ?? "Invalid request payload",
      400,
      err.issues.map((i) => ({ path: i.path.join("."), message: i.message }))
    );
  }
  if (err instanceof AuthError) {
    return apiError("UNAUTHORIZED", err.message, 401);
  }

  const dbHint = classifyPrismaConnectionError(err, process.env.DATABASE_URL);
  if (dbHint) {
    logger.error(dbHint.message, {
      code: dbHint.code,
      error: err instanceof Error ? err.message : "Database connection error",
    });
  } else {
    logger.error("api.unhandled_error", {
      error: err instanceof Error ? err.message : "Unknown error",
    });
  }

  void captureException(err, {
    requestId: getRequestId(),
    ...(dbHint ? { dbErrorCode: dbHint.code } : {}),
  });
  return apiError("INTERNAL_ERROR", "An unexpected error occurred.", 500);
}

export class AuthError extends Error {
  constructor(message = "Authentication required") {
    super(message);
    this.name = "AuthError";
  }
}
