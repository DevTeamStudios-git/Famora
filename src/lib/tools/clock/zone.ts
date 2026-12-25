/**
 * Wall clocks and moments. A moment is milliseconds since 1970; a wall time is
 * what a clock in some time zone shows. Everything else in the Clock is built
 * on this file, so nothing in it depends on the zone of the device.
 */
export type Day = { year: number; month: number; day: number };
export type Wall = Day & { hour: number; minute: number; second: number };

const DAY = 86_400_000;
const formats = new Map<string, Intl.DateTimeFormat>();
function format(zone: string) {
  let found = formats.get(zone);
  if (!found) {
    found = new Intl.DateTimeFormat("en-US-u-ca-gregory-nu-latn", {
      timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric",
    });
    formats.set(zone, found);
  }
  return found;
}

export function isZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone || zone.length > 64) return false;
  try {
    format(zone);
    return true;
  } catch {
    return false;
  }
}
/** The zone this device is in right now; ask again, it changes on a journey. */
export function deviceZone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return isZone(zone) ? zone : "UTC";
}

/** What a clock on the wall shows in `zone`. */
export function wallAt(at: number, zone: string): Wall {
  const parts: Record<string, number> = {};
  for (const { type, value } of format(zone).formatToParts(at)) parts[type] = Number(value);
  return {
    year: parts.year, month: parts.month, day: parts.day,
    hour: parts.hour % 24, minute: parts.minute, second: parts.second,
  };
}
const asUtc = (wall: Day & Partial<Wall>) =>
  Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour ?? 0, wall.minute ?? 0, wall.second ?? 0);

/** Milliseconds to add to UTC to get the time in `zone`. */
export const offsetAt = (at: number, zone: string) => asUtc(wallAt(at, zone)) - Math.floor(at / 1000) * 1000;

/**
 * When a wall time happens. In spring some times do not exist: 02:30 then
 * means 03:30, an hour after 01:30. In autumn some happen twice: the first one
 * counts. ClockTime.kt on the phone follows the same rules.
 */
export function momentOf(wall: Day & Partial<Wall>, zone: string): number {
  const utc = asUtc(wall);
  const before = offsetAt(utc - DAY, zone);
  if (offsetAt(utc - before, zone) === before) return utc - before;
  const after = offsetAt(utc + DAY, zone);
  if (offsetAt(utc - after, zone) === after) return utc - after;
  return utc - before;
}

/* -------------------------------------------------- days, without a zone */
export const addDays = (day: Day, days: number): Day => {
  const date = new Date(asUtc({ year: day.year, month: day.month, day: day.day }) + days * DAY);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
};
/** 0 is Sunday. */
export const weekday = (day: Day) => new Date(asUtc({ year: day.year, month: day.month, day: day.day })).getUTCDay();
export const dayKey = ({ year, month, day }: Day) =>
  `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
/** Reads "2026-12-25"; null when there is no such day. */
export function parseDay(key: unknown): Day | null {
  const match = typeof key === "string" ? /^(\d{4})-(\d\d)-(\d\d)$/.exec(key) : null;
  if (!match) return null;
  const day = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  return day.year >= 1970 && dayKey(addDays(day, 0)) === key ? day : null;
}
export const daysBetween = (from: Day, to: Day) => Math.round((asUtc({ ...to }) - asUtc({ ...from })) / DAY);

/* --------------------------------------------------------- world clock */
export type ZoneTime = {
  wall: Wall;
  /** Minutes ahead of `home`; negative when behind. */
  ahead: number;
  /** -1 yesterday, 0 today, 1 tomorrow, seen from `home`. */
  dayShift: number;
  daytime: boolean;
};
export function zoneTime(at: number, zone: string, home: string): ZoneTime {
  const wall = wallAt(at, zone);
  return {
    wall,
    ahead: Math.round((offsetAt(at, zone) - offsetAt(at, home)) / 60_000),
    dayShift: daysBetween(dayOf(wallAt(at, home)), dayOf(wall)),
    daytime: wall.hour >= 6 && wall.hour < 20,
  };
}
const dayOf = ({ year, month, day }: Day): Day => ({ year, month, day });
/** "UTC+05:30" */
export function offsetLabel(at: number, zone: string) {
  const minutes = Math.round(offsetAt(at, zone) / 60_000);
  const size = Math.abs(minutes);
  return `UTC${minutes < 0 ? "−" : "+"}${String(Math.floor(size / 60)).padStart(2, "0")}:${String(size % 60).padStart(2, "0")}`;
}
export type Greeting = "morning" | "afternoon" | "evening" | "night";
export const greetingAt = (hour: number): Greeting =>
  hour < 6 || hour >= 21 ? "night" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";

/** 12-hour and 24-hour forms of an hour, and back. */
export const to12 = (hour: number) => ({ hour: hour % 12 || 12, pm: hour >= 12 });
export const to24 = (hour: number, pm: boolean) => (hour % 12) + (pm ? 12 : 0);
