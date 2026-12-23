import { describe, expect, it } from "vitest";
import {
  buildRepeat,
  dayKey,
  daySegments,
  eventsOn,
  freeTimes,
  hoursBy,
  lastDay,
  parseDayQuery,
  parseRepeat,
  printDays,
  shiftSeries,
  stepView,
  viewDays,
  weekNumber,
} from "./tempo";

// Local times: this code draws the reader's own calendar.
const at = (day: number, hour = 0, minute = 0) => new Date(2026, 11, day, hour, minute);
const event = (start: Date, end: Date, more = {}) => ({
  startAt: start.toISOString(),
  endAt: end.toISOString(),
  allDay: false,
  createdByMemberId: "ana",
  attendees: [] as { memberId: string }[],
  ...more,
});

describe("days", () => {
  it("gives an event every day it touches, without the midnight it ends at", () => {
    const trip = event(at(9, 18), at(12));
    expect(["2026-12-08", "2026-12-09", "2026-12-11", "2026-12-12"].map((day) => eventsOn([trip], day).length)).toEqual([0, 1, 1, 0]);
    expect(lastDay(trip)).toBe("2026-12-11");
  });
  it("puts overlapping events side by side and cuts long ones at midnight", () => {
    const list = [event(at(9, 10), at(9, 12)), event(at(9, 11), at(9, 13)), event(at(9, 14), at(10, 2))];
    const day = daySegments(list, "2026-12-09");
    expect(day.map(({ start, end, column, columns }) => [start, end, column, columns])).toEqual([
      [600, 720, 0, 2],
      [660, 780, 1, 2],
      [840, 1440, 0, 1],
    ]);
    expect(day[2].after).toBe(true);
    expect(daySegments(list, "2026-12-10")[0]).toMatchObject({ start: 0, end: 120, before: true });
  });
});

describe("views", () => {
  it("starts weeks on the chosen day and can leave out weekends", () => {
    expect(dayKey(viewDays("week", at(23), "monday")[0])).toBe("2026-12-21");
    expect(dayKey(viewDays("week", at(23), "sunday")[0])).toBe("2026-12-20");
    expect(viewDays("week", at(23), "monday", false)).toHaveLength(5);
    expect(viewDays("month", at(23), "monday")).toHaveLength(42);
  });
  it("steps a month without skipping a short one", () => {
    expect(stepView("month", new Date(2027, 0, 31), 1).getMonth()).toBe(1);
  });
  it("numbers weeks as calendars do", () => {
    expect(weekNumber(new Date(2026, 0, 1))).toBe(1);
    expect(weekNumber(new Date(2027, 0, 1))).toBe(53);
  });
  it("prints at most 62 days, in either order", () => {
    expect(printDays("range", "2026-12-10", "2026-12-08", "monday")).toHaveLength(3);
    expect(printDays("range", "2026-01-01", "2026-12-31", "monday")).toHaveLength(62);
  });
});

describe("planning", () => {
  const list = [event(at(9, 9), at(9, 10)), event(at(9, 9), at(9, 11), { createdByMemberId: "ben" })];
  it("offers only times when everyone chosen is free", () => {
    const first = (people: string[]) =>
      freeTimes(list, { day: "2026-12-09", from: 540, to: 720, duration: 60, people })[0].start;
    expect(first(["ana"]).getHours()).toBe(10);
    expect(first(["ana", "ben"]).getHours()).toBe(11);
    expect(first(["eva"]).getHours()).toBe(9);
  });
  it("adds up each person's hours inside the range", () => {
    const hours = hoursBy(list, at(9), at(9, 10), (entry) => [entry.createdByMemberId]);
    expect([hours.get("ana"), hours.get("ben")]).toEqual([1, 1]);
  });
});

describe("day search", () => {
  const words = { today: "Heute", tomorrow: "Morgen", yesterday: "Gestern" };
  const find = (query: string, locale = "de") => {
    const day = parseDayQuery(query, locale, words, at(23, 12));
    return day && dayKey(day);
  };
  it("reads days in the reader's language", () => {
    expect(find("morgen")).toBe("2026-12-24");
    expect(find("freitag")).toBe("2026-12-25");
    expect(find("2027-02-03")).toBe("2027-02-03");
    expect(find("Zahnarzt")).toBeNull();
  });
});

describe("repeats", () => {
  it("keeps the parts of a rule the form does not show", () => {
    const rule = "FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=15;COUNT=4";
    expect(parseRepeat(rule)).toMatchObject({ freq: "MONTHLY", interval: 2, count: 4, rest: ["BYMONTHDAY=15"] });
    expect(buildRepeat(parseRepeat(rule))).toBe(rule);
    expect(buildRepeat(parseRepeat(null))).toBeNull();
  });
  const series = (recurrenceRule: string) => ({
    startAt: at(21, 17).toISOString(),
    seriesStartAt: at(7, 17).toISOString(),
    recurrenceRule,
  });
  it("moves a whole series by what changed on one day, with its weekdays", () => {
    const moved = shiftSeries(series("FREQ=WEEKLY;BYDAY=MO,SU"), at(22, 18), at(22, 19))!;
    expect(moved.start).toEqual(at(8, 18));
    expect(moved.end).toEqual(at(8, 19));
    expect(moved.rule).toBe("FREQ=WEEKLY;BYDAY=MO,TU");
  });
  it("only changes the hour of a series on fixed dates", () => {
    const fixed = series("FREQ=MONTHLY;BYMONTHDAY=21");
    expect(shiftSeries(fixed, at(22, 17), at(22, 18))).toBeNull();
    expect(shiftSeries(fixed, at(21, 9), at(21, 10))?.start).toEqual(at(7, 9));
  });
});
