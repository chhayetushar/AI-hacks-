import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";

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
  details?: unknown
) {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
    { status }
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
  console.error("[API_ERROR]", err instanceof Error ? err.message : "Unknown error");
  return apiError("INTERNAL_ERROR", "An unexpected error occurred.", 500);
}

export class AuthError extends Error {
  constructor(message = "Authentication required") {
    super(message);
    this.name = "AuthError";
  }
}
