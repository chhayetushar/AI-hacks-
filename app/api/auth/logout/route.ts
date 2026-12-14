import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/auth";
import { withApiContext } from "@/lib/request-context";

export const POST = withApiContext(async () => {
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
});
