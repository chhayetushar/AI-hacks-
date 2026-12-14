export const studySessionKeys = {
  all: ["study-session"] as const,
  active: ["study-session", "active"] as const,
};

export const dashboardKeys = {
  all: ["dashboard"] as const,
  detail: ["dashboard", "detail"] as const,
  insight: ["dashboard", "weekly-insight"] as const,
};

export const roadmapKeys = {
  all: ["roadmap"] as const,
  active: (versionId?: string | null) =>
    ["roadmap", "active", versionId ?? "current"] as const,
};

export const gapsKeys = {
  all: ["gaps"] as const,
  latest: ["gaps", "latest"] as const,
};
