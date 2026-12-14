import { NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import { getActiveRoadmapPayload } from "@/lib/roadmap-service";

export const GET = withApiContext(async function GET(request: Request) {
  try {
    const session = await requireSessionUser();
    const { searchParams } = new URL(request.url);
    const versionId = searchParams.get("versionId");
    const payload = await getActiveRoadmapPayload(session.userId, versionId);
    return NextResponse.json(payload);
  } catch (err) {
    return handleApiError(err);
  }
});
