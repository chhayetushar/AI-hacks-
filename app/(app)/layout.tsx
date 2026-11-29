import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppShell } from "@/components/layout/app-shell";

async function AuthenticatedLayoutContent({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSessionUser();
  if (!session) {
    redirect("/login");
  }

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    include: {
      profile: {
        include: {
          targetRole: {
            select: { name: true },
          },
        },
      },
    },
  });

  if (!user) {
    redirect("/login");
  }

  const [assessmentCount, gapCount, roadmapCount, projectCount] = await Promise.all([
    prisma.assessmentAttempt.count({ where: { userId: user.id } }),
    prisma.gapReport.count({ where: { userId: user.id } }),
    prisma.roadmap.count({ where: { userId: user.id, active: true } }),
    prisma.userProject.count({ where: { userId: user.id } }),
  ]);

  return (
    <AppShell
      user={{
        id: user.id,
        name: user.name,
        email: user.email,
        xp: user.xp,
        isDemo: user.isDemo,
      }}
      targetRoleName={user.profile?.targetRole?.name ?? null}
      journey={{
        hasProfile: Boolean(user.profile?.completed),
        hasCareerGoal: Boolean(user.profile?.targetRoleId),
        hasAssessment: assessmentCount > 0,
        hasGapReport: gapCount > 0,
        hasRoadmap: roadmapCount > 0,
        hasProjects: projectCount > 0,
      }}
    >
      {children}
    </AppShell>
  );
}

export default function ProtectedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--background)]">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-[var(--primary)] border-t-transparent" />
        </div>
      }
    >
      <AuthenticatedLayoutContent>{children}</AuthenticatedLayoutContent>
    </Suspense>
  );
}
