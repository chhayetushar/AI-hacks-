export const MIN_STUDY_SESSION_SECONDS = 60;
export const MAX_STUDY_SESSION_SECONDS = 4 * 60 * 60; // 4 hours (14,400s)
export const DAILY_STUDY_XP_CAP = 60;

export type StudySessionStatus =
  | "running"
  | "paused"
  | "completed"
  | "discarded";

export interface StudySessionTimingInput {
  status: string;
  durationSeconds: number;
  startedAt: Date | string;
  lastResumedAt: Date | string | null;
}

/**
 * Compute authoritative elapsed seconds for a StudySession from server timestamps.
 * Never trusts client-supplied durations and caps output at MAX_STUDY_SESSION_SECONDS (4h).
 */
export function computeElapsedStudySeconds(
  session: StudySessionTimingInput,
  referenceDate: Date = new Date()
): number {
  const accumulated = Math.max(0, Math.floor(session.durationSeconds));
  if (session.status !== "running") {
    return Math.min(MAX_STUDY_SESSION_SECONDS, accumulated);
  }

  const resumeAnchor = session.lastResumedAt ?? session.startedAt;
  const resumeMs =
    resumeAnchor instanceof Date
      ? resumeAnchor.getTime()
      : new Date(resumeAnchor).getTime();

  const deltaSeconds = Number.isFinite(resumeMs)
    ? Math.max(0, Math.floor((referenceDate.getTime() - resumeMs) / 1000))
    : 0;

  return Math.min(MAX_STUDY_SESSION_SECONDS, accumulated + deltaSeconds);
}

/**
 * Compute capped daily XP for a finalized study session.
 * Sessions shorter than 60s are discarded and yield 0 XP.
 * Qualifying sessions earn 5 XP minimum, scaling up by 10 XP per 30 minutes,
 * capped per day at DAILY_STUDY_XP_CAP (60 XP).
 */
export function calculateStudySessionXp(params: {
  durationSeconds: number;
  xpEarnedToday: number;
}): {
  qualifies: boolean;
  cappedDurationSeconds: number;
  xpAwarded: number;
  hoursLogged: number;
} {
  const capped = Math.max(
    0,
    Math.min(MAX_STUDY_SESSION_SECONDS, Math.floor(params.durationSeconds))
  );
  if (capped < MIN_STUDY_SESSION_SECONDS) {
    return {
      qualifies: false,
      cappedDurationSeconds: capped,
      xpAwarded: 0,
      hoursLogged: 0,
    };
  }

  const rawXp = Math.max(5, Math.min(40, Math.round((capped / 1800) * 10)));
  const remainingDaily = Math.max(
    0,
    DAILY_STUDY_XP_CAP - Math.max(0, Math.floor(params.xpEarnedToday))
  );
  const xpAwarded = Math.min(rawXp, remainingDaily);
  const hoursLogged = Math.round((capped / 3600) * 100) / 100;

  return {
    qualifies: true,
    cappedDurationSeconds: capped,
    xpAwarded,
    hoursLogged,
  };
}

/**
 * Format duration in seconds into a compact human string ("1h 25m", "12m", or "45s").
 */
export function formatStudyDuration(totalSeconds: number): string {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  if (hours > 0) {
    return `${hours}h ${mins}m`;
  }
  if (mins > 0) {
    return `${mins}m`;
  }
  return `${secs}s`;
}

/**
 * Format duration into HH:MM:SS or MM:SS running timer clock.
 */
export function formatRunningClock(totalSeconds: number): string {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
