// The calendar arithmetic behind Family Tempo. Everything works in the
// browser's time zone, like the rest of Famora's agenda, and event ends are
// exclusive: an all-day event ends at midnight after its last day.
import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  differenceInCalendarDays,
  startOfDay,
  startOfMonth,
  startOfWeek,
  startOfYear,
} from "date-fns";
import { packIntervals, type Placed } from "@/lib/agenda/layout";

export const TEMPO_VIEWS = [
  "day",
  "week",
  "month",
  "agenda",
  "book",
  "year",
  "notebook",
] as const;
export type TempoView = (typeof TEMPO_VIEWS)[number];
export type WeekStart = "monday" | "sunday";

type Span = {
  startAt: string;
  endAt: string;
  allDay: boolean;
  seriesStartAt?: string;
};
type Peopled = { createdByMemberId: string; attendees: { memberId: string }[] };

const DAY_MINUTES = 1440;
const pad = (n: number) => String(n).padStart(2, "0");

/* ------------------------------------------------------------------ days */

export function dayKey(value: Date | string): string {
  const d = typeof value === "string" ? new Date(value) : value;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function dayFromKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}
/** The instant at a clock time on a day. Minutes past 1440 run into the next. */
export function atMinutes(key: string, minutes: number): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d, 0, minutes);
}
export const minutesOfDay = (value: Date | string): number => {
  const d = new Date(value);
  return d.getHours() * 60 + d.getMinutes();
};

/** When an event really starts and ends on this calendar. */
export function eventSpan(event: Span): { start: Date; end: Date } {
  const start = new Date(event.startAt);
  const end = new Date(event.endAt);
  if (!event.allDay || !event.seriesStartAt) return { start, end };
  // The server repeats all-day events every 24 hours exactly, so past a clock
  // change they would begin an hour before midnight and cover two days.
  const drift =
    (start.getTimezoneOffset() -
      new Date(event.seriesStartAt).getTimezoneOffset()) *
    60_000;
  return {
    start: new Date(start.getTime() + drift),
    end: new Date(end.getTime() + drift),
  };
}
export function onDay(event: Span, key: string): boolean {
  const day = dayFromKey(key);
  const { start, end } = eventSpan(event);
  return start < addDays(day, 1) && end > day;
}
/** The last day an event covers. */
export function lastDay(event: Span): string {
  const { start, end } = eventSpan(event);
  return dayKey(new Date(Math.max(start.getTime(), end.getTime() - 1)));
}
/** Events of a day: all-day ones first, then by start. */
export function eventsOn<T extends Span>(events: T[], key: string): T[] {
  return events
    .filter((event) => onDay(event, key))
    .sort(
      (a, b) =>
        Number(b.allDay) - Number(a.allDay) ||
        Date.parse(a.startAt) - Date.parse(b.startAt),
    );
}

export type Segment<T> = Placed<T> & { before: boolean; after: boolean };
/** The timed events of a day, in minutes, side by side where they overlap. */
export function daySegments<T extends Span>(events: T[], key: string): Segment<T>[] {
  const day = dayFromKey(key);
  const next = addDays(day, 1);
  const timed = events.filter((event) => !event.allDay && onDay(event, key));
  return packIntervals(
    timed,
    (event) => {
      const start = new Date(event.startAt);
      const end = new Date(event.endAt);
      return {
        start: start < day ? 0 : minutesOfDay(start),
        end: end >= next ? DAY_MINUTES : minutesOfDay(end),
      };
    },
    24,
  ).map((placed) => ({
    ...placed,
    before: new Date(placed.item.startAt) < day,
    after: new Date(placed.item.endAt) > next,
  }));
}

/* ----------------------------------------------------------------- views */

const starts = (weekStart: WeekStart) =>
  ({ weekStartsOn: weekStart === "monday" ? 1 : 0 }) as const;
const run = (from: Date, count: number) =>
  Array.from({ length: count }, (_, i) => addDays(from, i));

/** The days a view shows. */
export function viewDays(
  view: TempoView,
  anchor: Date,
  weekStart: WeekStart,
  weekends = true,
): Date[] {
  const day = startOfDay(anchor);
  switch (view) {
    case "day":
      return [day];
    case "book":
      return run(day, 2);
    case "agenda":
      return run(day, 30);
    case "month":
      return run(startOfWeek(startOfMonth(day), starts(weekStart)), 42);
    case "year": {
      const first = startOfYear(day);
      return run(first, differenceInCalendarDays(addYears(first, 1), first));
    }
    case "notebook":
      return run(startOfWeek(day, starts(weekStart)), 7);
    case "week": {
      const days = run(startOfWeek(day, starts(weekStart)), 7);
      return weekends ? days : days.filter((d) => d.getDay() % 6 !== 0);
    }
  }
}
export function stepView(view: TempoView, anchor: Date, by: 1 | -1): Date {
  switch (view) {
    case "day":
      return addDays(anchor, by);
    case "book":
      return addDays(anchor, 2 * by);
    case "month":
      return addMonths(anchor, by);
    case "year":
      return addYears(anchor, by);
    default:
      return addWeeks(anchor, by);
  }
}
export function viewTitle(
  view: TempoView,
  anchor: Date,
  weekStart: WeekStart,
  locale: string,
): string {
  const label = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, options);
  const full = { day: "numeric", month: "short", year: "numeric" } as const;
  switch (view) {
    case "day":
      return label({ ...full, weekday: "short" }).format(anchor);
    case "month":
      return label({ month: "long", year: "numeric" }).format(anchor);
    case "year":
      return String(anchor.getFullYear());
    case "week":
    case "notebook":
    case "book":
    case "agenda": {
      const days = viewDays(view, anchor, weekStart);
      return label(full).formatRange(days[0], days[days.length - 1]);
    }
  }
}
export function weekNumber(date: Date): number {
  // ISO 8601: the week belongs to the year of its Thursday.
  const thursday = addDays(startOfWeek(date, { weekStartsOn: 1 }), 3);
  return (
    1 +
    Math.floor(
      differenceInCalendarDays(thursday, startOfYear(thursday)) / 7,
    )
  );
}

/* ---------------------------------------------------------------- people */

/** Everyone an event is about: who was invited and who made it. */
export const peopleOf = (event: Peopled): string[] => [
  ...new Set([
    ...event.attendees.map((attendee) => attendee.memberId),
    event.createdByMemberId,
  ]),
];

/** Free times on a day when none of the chosen people are busy. */
export function freeTimes<T extends Span & Peopled>(
  events: T[],
  {
    day,
    from,
    to,
    duration,
    people,
  }: { day: string; from: number; to: number; duration: number; people: string[] },
): { start: Date; end: Date }[] {
  const busy = events.filter(
    (event) =>
      onDay(event, day) && peopleOf(event).some((id) => people.includes(id)),
  );
  const slots: { start: Date; end: Date }[] = [];
  if (duration <= 0 || !people.length) return slots;
  for (let minute = from; minute + duration <= to; minute += 15) {
    const start = atMinutes(day, minute);
    const end = atMinutes(day, minute + duration);
    // A clock change can make the slot shorter than asked for.
    if (end.getTime() - start.getTime() !== duration * 60_000) continue;
    if (
      !busy.some(
        (event) =>
          event.allDay ||
          (new Date(event.startAt) < end && new Date(event.endAt) > start),
      )
    )
      slots.push({ start, end });
  }
  return slots;
}

/** Hours of timed events between two instants, added up per group. */
export function hoursBy<T extends Span>(
  events: T[],
  from: Date,
  to: Date,
  groups: (event: T) => string[],
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const event of events) {
    if (event.allDay) continue;
    const ms =
      Math.min(Date.parse(event.endAt), to.getTime()) -
      Math.max(Date.parse(event.startAt), from.getTime());
    if (ms <= 0) continue;
    for (const group of groups(event))
      totals.set(group, (totals.get(group) ?? 0) + ms / 3_600_000);
  }
  return totals;
}

/* ---------------------------------------------------------------- search */

const plain = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\.$/, "");

/** The day somebody means by "tomorrow", "next friday", "28 sep" or "9/28". */
export function parseDayQuery(
  raw: string,
  locale: string,
  words: { today: string; tomorrow: string; yesterday: string },
  now = new Date(),
): Date | null {
  const q = plain(raw.trim());
  if (q.length < 3) return null;
  const today = startOfDay(now);
  const named: [string, number][] = [
    ["today", 0],
    [plain(words.today), 0],
    ["tomorrow", 1],
    [plain(words.tomorrow), 1],
    ["yesterday", -1],
    [plain(words.yesterday), -1],
  ];
  const offset = named.find(([word]) => word === q)?.[1];
  if (offset !== undefined) return addDays(today, offset);

  const real = (y: number, m: number, d: number) => {
    const date = new Date(y, m - 1, d);
    return date.getMonth() === m - 1 && date.getDate() === d ? date : null;
  };
  const year = (value?: string) =>
    !value
      ? today.getFullYear()
      : value.length === 2
        ? 2000 + Number(value)
        : Number(value);

  const iso = q.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (iso) return real(+iso[1], +iso[2], +iso[3]);
  const numeric = q.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}|\d{2}))?$/);
  if (numeric) {
    const monthFirst =
      new Intl.DateTimeFormat(locale)
        .formatToParts(today)
        .find((part) => part.type === "month" || part.type === "day")?.type ===
      "month";
    const [month, day] = monthFirst
      ? [+numeric[1], +numeric[2]]
      : [+numeric[2], +numeric[1]];
    return real(year(numeric[3]), month, day);
  }

  const names = (options: Intl.DateTimeFormatOptions, dates: Date[]) =>
    dates.map((date) =>
      ["en", locale].map((l) => plain(new Intl.DateTimeFormat(l, options).format(date))),
    );
  const find = (list: string[][], word: string) =>
    word.length < 3
      ? -1
      : list.findIndex((options) => options.some((name) => name.startsWith(word)));

  const [, modifier, word] = q.match(/^(next |last )?(\p{L}+)$/u) ?? [];
  if (word) {
    // 2024 began on a Monday.
    const weekday = find(
      names({ weekday: "long" }, run(new Date(2024, 0, 1), 7)),
      word,
    );
    if (weekday >= 0) {
      const day = addDays(startOfWeek(today, { weekStartsOn: 1 }), weekday);
      if (modifier === "next ") return addDays(day, 7);
      if (modifier === "last ") return addDays(day, -7);
      return day <= today ? addDays(day, 7) : day;
    }
  }
  const written =
    q.match(/^(\p{L}+)\.? (\d{1,2})(?:st|nd|rd|th)?,?(?: (\d{4}))?$/u) ??
    q.match(/^(\d{1,2})(?:st|nd|rd|th|\.|er)?(?: de| di)? (\p{L}+)\.?(?: de)?,?(?: (\d{4}))?$/u);
  if (written) {
    const dayFirst = /^\d/.test(written[1]);
    const month = find(
      names(
        { month: "long" },
        Array.from({ length: 12 }, (_, i) => new Date(2024, i, 1)),
      ),
      dayFirst ? written[2] : written[1],
    );
    if (month >= 0)
      return real(
        year(written[3]),
        month + 1,
        Number(dayFirst ? written[1] : written[2]),
      );
  }
  return null;
}

/* --------------------------------------------------------------- repeats */

export const FREQUENCIES = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export const WEEKDAY_CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
export type Repeat = {
  freq: Frequency | "";
  interval: number;
  /** Weekly only. Empty means the weekday the event starts on. */
  days: string[];
  /** The last day, or empty. */
  until: string;
  count: number | null;
  /** Parts of the rule this form doesn't show, kept as they are. */
  rest: string[];
};
export const NO_REPEAT: Repeat = {
  freq: "",
  interval: 1,
  days: [],
  until: "",
  count: null,
  rest: [],
};

export function parseRepeat(rule: string | null | undefined): Repeat {
  if (!rule) return NO_REPEAT;
  const repeat: Repeat = { ...NO_REPEAT, rest: [] };
  for (const part of rule.replace(/^RRULE:/i, "").split(";")) {
    const [key, value = ""] = part.split("=");
    if (key === "FREQ") repeat.freq = value as Frequency;
    else if (key === "INTERVAL") repeat.interval = Number(value) || 1;
    else if (key === "COUNT") repeat.count = Number(value) || null;
    else if (key === "UNTIL" && /^\d{8}/.test(value))
      repeat.until = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
    else if (
      key === "BYDAY" &&
      value.split(",").every((day) => (WEEKDAY_CODES as readonly string[]).includes(day))
    )
      repeat.days = value.split(",");
    else if (part) repeat.rest.push(part);
  }
  return repeat;
}
export function buildRepeat(repeat: Repeat): string | null {
  if (!repeat.freq) return null;
  return [
    `FREQ=${repeat.freq}`,
    repeat.interval > 1 && `INTERVAL=${repeat.interval}`,
    repeat.days.length > 0 && `BYDAY=${repeat.days.join(",")}`,
    ...repeat.rest,
    repeat.until
      ? `UNTIL=${repeat.until.replaceAll("-", "")}T235959Z`
      : repeat.count && `COUNT=${repeat.count}`,
  ]
    .filter(Boolean)
    .join(";");
}

/**
 * Moves a whole series by what changed on one of its days. Null when it repeats
 * on fixed dates ("the 2nd Tuesday"), which moving it by some days can't express.
 */
export function shiftSeries(
  event: { startAt: string; seriesStartAt?: string; recurrenceRule: string | null },
  start: Date,
  end: Date,
): { start: Date; end: Date; rule: string | null } | null {
  const by = differenceInCalendarDays(start, new Date(event.startAt));
  const repeat = parseRepeat(event.recurrenceRule);
  if (by && repeat.rest.some((part) => /^BY/.test(part))) return null;
  const first = new Date(event.seriesStartAt ?? event.startAt);
  const moved = addDays(first, by);
  moved.setHours(start.getHours(), start.getMinutes(), 0, 0);
  const days = WEEKDAY_CODES.filter((_, index) =>
    repeat.days.includes(WEEKDAY_CODES[(((index - by) % 7) + 7) % 7]),
  );
  return {
    start: moved,
    end: new Date(moved.getTime() + end.getTime() - start.getTime()),
    rule: by && days.length ? buildRepeat({ ...repeat, days: [...days] }) : event.recurrenceRule,
  };
}

/* ----------------------------------------------------------------- print */

export const PRINT_SCOPES = ["day", "week", "month", "agenda", "range"] as const;
export type PrintScope = (typeof PRINT_SCOPES)[number];
export function printDays(
  scope: PrintScope,
  from: string,
  to: string,
  weekStart: WeekStart,
): Date[] {
  if (scope !== "range") return viewDays(scope, dayFromKey(from), weekStart);
  const [a, b] = [from, to || from].sort();
  const count = differenceInCalendarDays(dayFromKey(b), dayFromKey(a)) + 1;
  return run(dayFromKey(a), Math.min(count, 62));
}
