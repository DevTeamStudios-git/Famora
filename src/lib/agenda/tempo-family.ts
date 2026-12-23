import { addDays, endOfDay, startOfDay } from "date-fns";

export type ScheduleEntry = {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  startAt: string;
  endAt: string;
  allDay: boolean;
  occurrenceKey?: string;
};

// Tempo's two-page planner and availability search, adapted to Famora's
// authorized event projection. End instants are exclusive, including midnight.
export function entriesForDay<T extends ScheduleEntry>(events: T[], day: Date): T[] {
  const start = startOfDay(day).getTime();
  const end = startOfDay(addDays(day, 1)).getTime();
  return events.filter((event) => Date.parse(event.startAt) < end && Date.parse(event.endAt) > start)
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || Date.parse(a.startAt) - Date.parse(b.startAt));
}

export function availableFamilyTimes(events: ScheduleEntry[], day: Date, duration: number) {
  if (![30, 60, 90, 120].includes(duration) || Number.isNaN(day.getTime())) return [];
  const busy = entriesForDay(events, day);
  const slots: { start: Date; end: Date }[] = [];
  for (let minute = 9 * 60; minute + duration <= 20 * 60; minute += 30) {
    const start = startOfDay(day);
    start.setMinutes(minute);
    const end = new Date(start.getTime() + duration * 60_000);
    if (end > endOfDay(day)) continue;
    if (!busy.some((event) => event.allDay || Date.parse(event.startAt) < end.getTime() && Date.parse(event.endAt) > start.getTime())) slots.push({ start, end });
  }
  return slots;
}

export function scheduleMatches(event: ScheduleEntry, query: string) {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const text = [event.title, event.description, event.location].filter(Boolean).join(" ").toLocaleLowerCase();
  return words.every((word) => text.includes(word));
}

const escapeIcs = (value: string) => value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
const day = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("");
const stamp = (date: string | Date) => new Date(date).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

export function exportSchedule(events: ScheduleEntry[], createdAt = new Date()) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Famora//Family Agenda//EN", "CALSCALE:GREGORIAN"];
  for (const event of events) {
    lines.push("BEGIN:VEVENT", `UID:${escapeIcs(event.occurrenceKey ?? event.id)}@famora`, `DTSTAMP:${stamp(createdAt)}`,
      ...(event.allDay
        // Whole days have no time zone, and the last day is not included.
        ? [`DTSTART;VALUE=DATE:${day(new Date(event.startAt))}`, `DTEND;VALUE=DATE:${day(addDays(new Date(Date.parse(event.endAt) - 1), 1))}`]
        : [`DTSTART:${stamp(event.startAt)}`, `DTEND:${stamp(event.endAt)}`]), `SUMMARY:${escapeIcs(event.title)}`);
    if (event.description) lines.push(`DESCRIPTION:${escapeIcs(event.description)}`);
    if (event.location) lines.push(`LOCATION:${escapeIcs(event.location)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  // RFC 5545 requires folding at 75 UTF-8 octets; avoid splitting a code point.
  return lines.map((line) => {
    let folded = "", bytes = 0;
    for (const character of line) {
      const size = new TextEncoder().encode(character).length;
      if (bytes + size > 75) { folded += "\r\n "; bytes = 1; }
      folded += character; bytes += size;
    }
    return folded;
  }).join("\r\n") + "\r\n";
}
