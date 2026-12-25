import { to12, to24 } from "./zone";

/**
 * Typing and stepping a time. An hour is always 0 to 23 in here; only what is
 * shown differs, so changing the format never moves an alarm.
 */
export const shownHour = (hour: number, twelve: boolean) => (twelve ? to12(hour).hour : hour);
/** What someone typed as an hour. With a 12-hour clock, 18 still means 6 in the evening. */
export function typedHour(text: string, twelve: boolean, current: number): number | null {
  const number = typedNumber(text, 23);
  if (number === null || !twelve || number === 0 || number > 12) return number;
  return to24(number, current >= 12);
}
export function typedNumber(text: string, max: number): number | null {
  if (!/^\s*\d{1,3}\s*$/.test(text)) return null;
  const number = Number(text);
  return number <= max ? number : null;
}
export const step = (value: number, by: number, max: number) => (((value + by) % (max + 1)) + max + 1) % (max + 1);
export const withHalf = (hour: number, pm: boolean) => (hour % 12) + (pm ? 12 : 0);

export const toParts = (ms: number) => {
  const seconds = Math.round(ms / 1000);
  return { hours: Math.floor(seconds / 3600), minutes: Math.floor(seconds / 60) % 60, seconds: seconds % 60 };
};
export const fromParts = ({ hours, minutes, seconds }: { hours: number; minutes: number; seconds: number }) =>
  (hours * 3600 + minutes * 60 + seconds) * 1000;
/** Days, hours and minutes to go; a started minute counts, so it is never "0 min". */
export function until(ms: number) {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  return { days: Math.floor(minutes / 1440), hours: Math.floor(minutes / 60) % 24, minutes: minutes % 60 };
}
