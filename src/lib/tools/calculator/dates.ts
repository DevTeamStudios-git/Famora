/**
 * Calendar dates: a year, a month and a day, with no time and no time zone, so
 * nothing can move them to the day before.
 */
import { CalcError } from "./errors";

export type CalendarDate = { year: number; month: number; day: number };
export type DateUnit = "days" | "weeks" | "months" | "years";
/** 31 January + 1 month: "clamp" is the last day of February, "overflow" counts on into March. */
export type MonthOverflow = "clamp" | "overflow";

const LAST_YEAR = 9999;
export const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
export const daysInMonth = (year: number, month: number) =>
  month === 2 ? (isLeapYear(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;

/** Reads what a date field gives: "2026-01-31". */
export function parseDate(text: string): CalendarDate {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!parts) throw new CalcError("badDate");
  const [year, month, day] = parts.slice(1).map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) throw new CalcError("badDate");
  return { year, month, day };
}
export const dateText = ({ year, month, day }: CalendarDate) =>
  `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
/** The date on this device's calendar. */
export const today = (now = new Date()): CalendarDate => ({
  year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate(),
});

/** Days since 1 January of year 1, which is day 0 and a Monday. */
export function dayNumber({ year, month, day }: CalendarDate): number {
  const y = year - 1;
  let days = y * 365 + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400);
  for (let m = 1; m < month; m++) days += daysInMonth(year, m);
  return days + day - 1;
}
const LAST_DAY = dayNumber({ year: LAST_YEAR, month: 12, day: 31 });
export function fromDayNumber(days: number): CalendarDate {
  if (!Number.isInteger(days) || days < 0 || days > LAST_DAY) throw new CalcError("dateRange");
  let year = Math.floor(days / 365.2425) + 1;
  while (dayNumber({ year, month: 1, day: 1 }) > days) year--;
  while (dayNumber({ year: year + 1, month: 1, day: 1 }) <= days) year++;
  let day = days - dayNumber({ year, month: 1, day: 1 }) + 1;
  let month = 1;
  while (day > daysInMonth(year, month)) day -= daysInMonth(year, month++);
  return { year, month, day };
}

export function addToDate(date: CalendarDate, amount: number, unit: DateUnit, overflow: MonthOverflow = "clamp"): CalendarDate {
  if (!Number.isInteger(amount)) throw new CalcError("wholeNumber", { text: unit });
  if (unit === "days") return fromDayNumber(dayNumber(date) + amount);
  if (unit === "weeks") return fromDayNumber(dayNumber(date) + amount * 7);
  const months = date.year * 12 + date.month - 1 + (unit === "years" ? amount * 12 : amount);
  const year = Math.floor(months / 12);
  const month = months - year * 12 + 1;
  if (year < 1 || year > LAST_YEAR) throw new CalcError("dateRange");
  const last = daysInMonth(year, month);
  if (date.day <= last) return { year, month, day: date.day };
  const end = { year, month, day: last };
  return overflow === "clamp" ? end : fromDayNumber(dayNumber(end) + date.day - last);
}

export type DateDifference = {
  /** Negative when `to` is the earlier date. */
  days: number;
  /** The same distance as weeks and days, and as years, months and days. Never negative. */
  weeks: { weeks: number; days: number };
  calendar: { years: number; months: number; days: number };
};
export function dateDifference(from: CalendarDate, to: CalendarDate): DateDifference {
  const days = dayNumber(to) - dayNumber(from);
  const [first, last] = days < 0 ? [to, from] : [from, to];
  let months = (last.year - first.year) * 12 + last.month - first.month;
  if (dayNumber(addToDate(first, months, "months")) > dayNumber(last)) months--;
  const rest = dayNumber(last) - dayNumber(addToDate(first, months, "months"));
  const distance = Math.abs(days);
  return {
    days,
    weeks: { weeks: Math.floor(distance / 7), days: distance % 7 },
    calendar: { years: Math.floor(months / 12), months: months % 12, days: rest },
  };
}

/** 1 is Monday, 7 is Sunday. */
export const weekday = (date: CalendarDate) => (dayNumber(date) % 7) + 1;
export const dayOfYear = (date: CalendarDate) => dayNumber(date) - dayNumber({ ...date, month: 1, day: 1 }) + 1;

export type WeekRule = "iso" | "us";
/**
 * ISO weeks start on Monday and week 1 has the first Thursday, so early January
 * may belong to last year. US weeks start on Sunday and week 1 has 1 January.
 */
export function weekOfYear(date: CalendarDate, rule: WeekRule = "iso"): { year: number; week: number } {
  if (rule === "us") {
    const offset = weekday({ ...date, month: 1, day: 1 }) % 7;
    return { year: date.year, week: Math.floor((dayOfYear(date) - 1 + offset) / 7) + 1 };
  }
  const thursday = dayOfYear(date) + 4 - weekday(date);
  const length = isLeapYear(date.year) ? 366 : 365;
  if (thursday < 1) return weekOfYear({ year: date.year - 1, month: 12, day: 31 });
  if (thursday > length) return { year: date.year + 1, week: 1 };
  return { year: date.year, week: Math.ceil(thursday / 7) };
}
