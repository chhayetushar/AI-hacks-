export interface CalendarWeekInput {
  weekNumber: number;
  focus: string;
  milestone: string;
  hoursBudget: number;
  tasks: { title: string; estimatedHours: number }[];
}

function formatIcsUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeIcs(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/**
 * Generate an .ics calendar file scheduling weekly study blocks starting next Monday at 18:00 local-ish UTC.
 */
export function buildRoadmapIcs(params: {
  roadmapId: string;
  roadmapTitle: string;
  weeks: CalendarWeekInput[];
}): string {
  const startBase = new Date();
  const day = startBase.getUTCDay();
  const daysUntilMonday = (8 - day) % 7 || 7;
  startBase.setUTCDate(startBase.getUTCDate() + daysUntilMonday);
  startBase.setUTCHours(18, 0, 0, 0);

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PathFinder AI//Learning Roadmap//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcs(params.roadmapTitle)}`,
  ];

  const stamp = formatIcsUtc(new Date());

  for (const w of params.weeks) {
    // Split weekly hours into two study sessions per week (Monday & Thursday)
    const sessionOffsets = [0, 3];
    const hoursPerSession = Math.max(1, Math.round((w.hoursBudget / 2) * 10) / 10);

    sessionOffsets.forEach((offsetDays, idx) => {
      const start = new Date(startBase.getTime());
      start.setUTCDate(start.getUTCDate() + (w.weekNumber - 1) * 7 + offsetDays);
      const end = new Date(start.getTime() + hoursPerSession * 60 * 60 * 1000);

      const taskList = w.tasks
        .map((t) => `- ${t.title} (${t.estimatedHours}h)`)
        .join("\n");
      const description = `Focus: ${w.focus}\nMilestone: ${w.milestone}\n\nTasks:\n${taskList}`;

      lines.push(
        "BEGIN:VEVENT",
        `UID:${params.roadmapId}-w${w.weekNumber}-s${idx + 1}@pathfinder.ai`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${formatIcsUtc(start)}`,
        `DTEND:${formatIcsUtc(end)}`,
        `SUMMARY:${escapeIcs(`PathFinder W${w.weekNumber}: ${w.focus} (Session ${idx + 1})`)}`,
        `DESCRIPTION:${escapeIcs(description)}`,
        "END:VEVENT"
      );
    });
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}
