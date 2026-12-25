// @vitest-environment node
import { describe, expect, it } from "vitest";
import { addDays, daysBetween, dayKey, greetingAt, isZone, momentOf, offsetLabel, parseDay, to12, to24, wallAt, weekday, zoneTime } from "@/lib/tools/clock";

const at = (iso: string) => Date.parse(iso);

describe("moments and wall times", () => {
  it("go there and back in every kind of zone, all year", () => {
    for (const zone of ["UTC", "Europe/Paris", "America/New_York", "Asia/Kolkata", "Asia/Kathmandu", "Australia/Lord_Howe", "America/St_Johns", "Pacific/Kiritimati", "Pacific/Pago_Pago"])
      for (let moment = at("2028-01-01T00:17:00Z"); moment < at("2029-01-02T00:00:00Z"); moment += 61 * 3_600_000) {
        const wall = wallAt(moment, zone);
        const back = momentOf(wall, zone);
        // An hour that comes twice may give the first of the two.
        expect(wallAt(back, zone)).toEqual(wall);
        expect(moment - back === 0 || moment - back === 3_600_000 || moment - back === 1_800_000).toBe(true);
      }
  });
  it("shows midnight as 0, not 24", () => {
    expect(wallAt(at("2026-12-31T23:00:00Z"), "Europe/Paris")).toEqual({ year: 2027, month: 1, day: 1, hour: 0, minute: 0, second: 0 });
  });
  it("counts days without being fooled by a 23-hour day", () => {
    expect(dayKey(addDays({ year: 2028, month: 2, day: 28 }, 1))).toBe("2028-02-29");
    expect(dayKey(addDays({ year: 2026, month: 12, day: 31 }, 1))).toBe("2027-01-01");
    expect(daysBetween({ year: 2026, month: 3, day: 28 }, { year: 2026, month: 3, day: 30 })).toBe(2);
    expect(weekday({ year: 2026, month: 12, day: 25 })).toBe(5);
    expect(parseDay("2027-02-29")).toBeNull();
    expect(parseDay("2028-02-29")).toEqual({ year: 2028, month: 2, day: 29 });
  });
  it("knows a real zone from anything else", () => {
    expect(["Europe/Paris", "UTC"].every(isZone)).toBe(true);
    expect(["", "Mars/Base", "<b>", null, 5, "x".repeat(500)].some(isZone)).toBe(false);
  });
  it("turns 12-hour times into 24-hour ones and back", () => {
    for (let hour = 0; hour < 24; hour++) expect(to24(to12(hour).hour, to12(hour).pm)).toBe(hour);
    expect([to24(12, false), to24(12, true)]).toEqual([0, 12]);
  });
  it("greets by the hour", () => {
    expect([5, 6, 12, 18, 21].map(greetingAt)).toEqual(["night", "morning", "afternoon", "evening", "night"]);
  });
});

describe("the world clock", () => {
  // Old bug: the date of a city was only written when the list was built.
  it("moves the date on with the time", () => {
    const before = zoneTime(at("2026-12-31T14:59:59Z"), "Asia/Tokyo", "Europe/Paris");
    const after = zoneTime(at("2026-12-31T15:00:00Z"), "Asia/Tokyo", "Europe/Paris");
    expect([before.wall.day, before.dayShift, after.wall.year, after.wall.day, after.dayShift]).toEqual([31, 0, 2027, 1, 1]);
  });
  it("follows summer time, which does not start on the same day everywhere", () => {
    const ahead = (iso: string) => zoneTime(at(iso), "Europe/Paris", "America/New_York").ahead;
    expect([ahead("2026-03-01T12:00:00Z"), ahead("2026-03-15T12:00:00Z"), ahead("2026-04-01T12:00:00Z")]).toEqual([360, 300, 360]);
    expect(zoneTime(at("2026-12-25T00:00:00Z"), "Asia/Kathmandu", "Asia/Kolkata").ahead).toBe(15);
  });
  it("names offsets", () => {
    expect(offsetLabel(at("2026-07-01T00:00:00Z"), "Asia/Kolkata")).toBe("UTC+05:30");
    expect(offsetLabel(at("2026-07-01T00:00:00Z"), "America/St_Johns")).toBe("UTC−02:30");
  });
});
