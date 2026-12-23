import { describe, expect, it } from "vitest";
import { parseCsv, parseIcs } from "./calendar-file";
import { exportSchedule } from "./tempo-family";

const ics = (...lines: string[]) =>
  ["BEGIN:VCALENDAR", "BEGIN:VEVENT", ...lines, "END:VEVENT", "END:VCALENDAR"].join("\r\n");

describe("calendar files", () => {
  it("reads times in the file's time zone, folded lines and escaped text", () => {
    const { events } = parseIcs(
      ics("SUMMARY:Dinner\\, at", "  Rose's", "DTSTART;TZID=Europe/Paris:20261224T190000", "DTEND;TZID=Europe/Paris:20261224T210000", "RRULE:FREQ=WEEKLY"),
      "America/Toronto",
    );
    expect(events).toEqual([
      expect.objectContaining({
        title: "Dinner, at Rose's",
        startAt: "2026-12-24T18:00:00.000Z",
        endAt: "2026-12-24T20:00:00.000Z",
        recurrenceRule: "FREQ=WEEKLY",
        allDay: false,
      }),
    ]);
  });
  it("skips what it can't use and says how much", () => {
    const { events, problems } = parseIcs(ics("DTSTART:20261224T190000Z") + "\r\n" + ics("SUMMARY:No date"));
    expect(events).toHaveLength(0);
    expect(problems).toMatchObject({ untitled: 1, date: 1 });
  });
  it("brings exported events back unchanged, all-day ones included", () => {
    const day = new Date(2026, 11, 24);
    const list = [
      { title: "Holidays; at last", description: "Line 1\nLine 2", location: null, startAt: day.toISOString(), endAt: new Date(2026, 11, 27).toISOString(), allDay: true },
      { title: "Train", description: null, location: "Gare, quai 2", startAt: "2026-12-24T18:00:00.000Z", endAt: "2026-12-24T20:00:00.000Z", allDay: false },
    ];
    const back = parseIcs(exportSchedule(list.map((entry, index) => ({ ...entry, id: String(index) })))).events;
    expect(back).toHaveLength(2);
    expect(back).toMatchObject(list);
  });
  it("reads a Google CSV, where all-day events end on their last day", () => {
    const { events, problems } = parseCsv(
      'Subject,Start Date,Start Time,End Date,End Time,All Day Event,Location\n"Lunch, all",12/24/2026,12:30 PM,12/24/2026,1:30 PM,False,Home\nTrip,12/26/2026,,12/27/2026,,True,\n,12/28/2026,,,,,',
      "UTC",
    );
    expect(events.map(({ title, startAt, endAt, allDay }) => [title, startAt, endAt, allDay])).toEqual([
      ["Lunch, all", "2026-12-24T12:30:00.000Z", "2026-12-24T13:30:00.000Z", false],
      ["Trip", "2026-12-26T00:00:00.000Z", "2026-12-28T00:00:00.000Z", true],
    ]);
    expect(problems.row).toBe(1);
  });
  it("refuses a CSV without the columns it needs", () => {
    expect(() => parseCsv("a,b\n1,2")).toThrow();
  });
});
