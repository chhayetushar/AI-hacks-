import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session-token";

const REQUEST_ID_HEADER = "x-request-id";
const SAFE_REQUEST_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

const PROTECTED_PAGES = [
  "/dashboard",
  "/onboarding",
  "/careers",
  "/assessment",
  "/gaps",
  "/roadmap",
  "/projects",
  "/opportunities",
  "/profile",
];

const PUBLIC_API_PREFIXES = [
  "/api/auth/login",
  "/api/auth/signup",
  "/api/auth/demo",
  "/api/auth/logout",
  "/api/health",
];

function isProtectedPage(pathname: string): boolean {
  return PROTECTED_PAGES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function isPublicApi(pathname: string): boolean {
  return PUBLIC_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function getOrCreateRequestId(request: NextRequest): string {
  const incoming = request.headers.get(REQUEST_ID_HEADER)?.trim();
  if (incoming && SAFE_REQUEST_ID_RE.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID();
}

function withRequestId(response: NextResponse, requestId: string): NextResponse {
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const requestId = getOrCreateRequestId(request);

  const forwardedHeaders = new Headers(request.headers);
  forwardedHeaders.set(REQUEST_ID_HEADER, requestId);

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;

  if (pathname.startsWith("/api/")) {
    if (isPublicApi(pathname)) {
      return withRequestId(
        NextResponse.next({ request: { headers: forwardedHeaders } }),
        requestId
      );
    }
    if (!session) {
      return withRequestId(
        NextResponse.json(
          { error: { code: "UNAUTHORIZED", message: "Authentication required" } },
          { status: 401 }
        ),
        requestId
      );
    }
    return withRequestId(
      NextResponse.next({ request: { headers: forwardedHeaders } }),
      requestId
    );
  }

  if (isProtectedPage(pathname) && !session) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return withRequestId(NextResponse.redirect(loginUrl), requestId);
  }

  if ((pathname === "/login" || pathname === "/signup") && session) {
    return withRequestId(
      NextResponse.redirect(new URL("/dashboard", request.url)),
      requestId
    );
  }

  return withRequestId(
    NextResponse.next({ request: { headers: forwardedHeaders } }),
    requestId
  );
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
