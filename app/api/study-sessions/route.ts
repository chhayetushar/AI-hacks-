import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import {
  finalizeStudySession,
  getActiveStudyState,
  pauseOrResumeStudySession,
  startStudySession,
} from "@/lib/study-session-service";

const startSchema = z
  .object({
    roadmapTaskId: z.string().min(1).optional().nullable(),
    skillId: z.string().min(1).optional().nullable(),
    tzOffset: z.coerce.number().int().min(-840).max(840).optional(),
  })
  .optional();

const patchSchema = z.object({
  sessionId: z.string().min(1).optional(),
  action: z.enum(["pause", "resume", "stop"]),
  tzOffset: z.coerce.number().int().min(-840).max(840).optional(),
});

function parseTzOffsetFromRequest(request: Request, bodyOffset?: number): number {
  if (typeof bodyOffset === "number" && Number.isFinite(bodyOffset)) {
    return Math.max(-840, Math.min(840, Math.trunc(bodyOffset)));
  }
  const param = Number(new URL(request.url).searchParams.get("tzOffset") ?? 0);
  return Number.isFinite(param)
    ? Math.max(-840, Math.min(840, Math.trunc(param)))
    : 0;
}

export const GET = withApiContext(async function GET(request: Request) {
  try {
    const session = await requireSessionUser();
    const tzOffsetMinutes = parseTzOffsetFromRequest(request);
    const state = await getActiveStudyState(session.userId, tzOffsetMinutes);
    return NextResponse.json(state);
  } catch (err) {
    return handleApiError(err);
  }
});

export const POST = withApiContext(async function POST(request: Request) {
  try {
    const session = await requireSessionUser();
    const raw = await request.json().catch(() => ({}));
    const body = startSchema.parse(raw) ?? {};
    const tzOffsetMinutes = parseTzOffsetFromRequest(request, body.tzOffset);

    if (body.roadmapTaskId) {
      const task = await prisma.roadmapTask.findFirst({
        where: {
          id: body.roadmapTaskId,
          roadmap: { userId: session.userId },
        },
        select: { id: true },
      });
      if (!task) {
        return apiError("NOT_FOUND", "Linked roadmap task not found.", 404);
      }
    }

    const result = await startStudySession({
      userId: session.userId,
      roadmapTaskId: body.roadmapTaskId ?? null,
      skillId: body.skillId ?? null,
      tzOffsetMinutes,
    });

    const summary = await getActiveStudyState(session.userId, tzOffsetMinutes);

    return NextResponse.json(
      {
        ...summary,
        session: result.session,
        alreadyActive: result.alreadyActive,
      },
      { status: result.alreadyActive ? 200 : 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
});

export const PATCH = withApiContext(async function PATCH(request: Request) {
  try {
    const session = await requireSessionUser();
    const body = await request.json();
    const input = patchSchema.parse(body);
    const tzOffsetMinutes = parseTzOffsetFromRequest(request, input.tzOffset);

    if (input.action === "stop") {
      let targetId = input.sessionId;
      if (!targetId) {
        const active = await prisma.studySession.findFirst({
          where: {
            userId: session.userId,
            status: { in: ["running", "paused"] },
          },
          orderBy: { startedAt: "desc" },
          select: { id: true },
        });
        if (!active) {
          return apiError("NOT_FOUND", "No active study session found.", 404);
        }
        targetId = active.id;
      }

      const stopped = await finalizeStudySession({
        userId: session.userId,
        sessionId: targetId,
        tzOffsetMinutes,
      });

      if (!stopped) {
        return apiError("NOT_FOUND", "Study session not found.", 404);
      }

      const summary = await getActiveStudyState(session.userId, tzOffsetMinutes);
      return NextResponse.json({
        ...summary,
        ...stopped,
      });
    }

    const updated = await pauseOrResumeStudySession({
      userId: session.userId,
      sessionId: input.sessionId,
      action: input.action,
      tzOffsetMinutes,
    });

    if ("error" in updated) {
      if (updated.error === "NOT_FOUND") {
        return apiError("NOT_FOUND", "Active study session not found.", 404);
      }
      if (updated.error === "AUTO_CLOSED_CAP") {
        const summary = await getActiveStudyState(session.userId, tzOffsetMinutes);
        return NextResponse.json({
          ...summary,
          autoClosedAtCap: true,
          ...(updated.finalized ?? {}),
        });
      }
      return apiError(
        "BAD_REQUEST",
        "Completed or discarded sessions cannot be paused or resumed.",
        400
      );
    }

    const summary = await getActiveStudyState(session.userId, tzOffsetMinutes);
    return NextResponse.json({
      ...summary,
      session: updated.session,
    });
  } catch (err) {
    return handleApiError(err);
  }
});
