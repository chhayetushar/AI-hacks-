import { NextResponse } from "next/server";
import pkg from "@/package.json";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { withApiContext } from "@/lib/request-context";

const APP_VERSION = pkg.version || "0.1.0";

function getAiMode(): "live" | "fallback" {
  try {
    return getEnv().GEMINI_API_KEY ? "live" : "fallback";
  } catch {
    return process.env.GEMINI_API_KEY?.trim() ? "live" : "fallback";
  }
}

export const GET = withApiContext(async () => {
  const aiMode = getAiMode();

  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json(
      {
        status: "ok",
        db: "up",
        version: APP_VERSION,
        aiMode,
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      {
        status: "degraded",
        db: "down",
        version: APP_VERSION,
        aiMode,
      },
      { status: 503 }
    );
  }
});
