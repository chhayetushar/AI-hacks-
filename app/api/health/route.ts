import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({
      status: "ok",
      database: "connected",
      aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      aiModel: process.env.GEMINI_MODEL || "gemini-4-hydrogen",
    });
  } catch {
    return NextResponse.json(
      {
        status: "degraded",
        database: "error",
      },
      { status: 500 }
    );
  }
}
