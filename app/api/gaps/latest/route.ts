import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/auth";
import { apiError, handleApiError } from "@/lib/api-response";
import { withApiContext } from "@/lib/request-context";
import {
  buildSimulatorAndComparison,
  loadUserRoleGapInputs,
} from "@/lib/gap-service";

export const GET = withApiContext(async function GET(request: Request) {
  try {
    const session = await requireSessionUser();
    const { searchParams } = new URL(request.url);
    const compareRoleId = searchParams.get("compareRoleId");

    const inputs = await loadUserRoleGapInputs(session.userId);
    if (!inputs.targetRole) {
      return apiError("NOT_FOUND", "No roles configured.", 404);
    }

    const latest = await prisma.gapReport.findFirst({
      where: { userId: session.userId, roleId: inputs.targetRole.id },
      orderBy: { createdAt: "desc" },
    });

    const extras = await buildSimulatorAndComparison({
      userId: session.userId,
      targetRole: inputs.targetRole,
      roles: inputs.roles,
      skillCoverage: inputs.skillCoverage,
      toRequirements: inputs.toRequirements,
      compareRoleId,
      profile: inputs.profile,
    });

    return NextResponse.json({
      role: {
        id: inputs.targetRole.id,
        name: inputs.targetRole.name,
        slug: inputs.targetRole.slug,
      },
      hasReport: Boolean(latest),
      analysis: latest?.data ?? null,
      simulation: extras.simulation,
      simulatorInputs: extras.simulatorInputs,
      comparison: extras.comparison,
      roles: inputs.roles.map((r) => ({ id: r.id, name: r.name, slug: r.slug })),
    });
  } catch (err) {
    return handleApiError(err);
  }
});
