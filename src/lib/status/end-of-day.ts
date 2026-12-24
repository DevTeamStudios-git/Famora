/**
 * The next midnight in a time zone. Searching for the moment the date changes
 * also gets the 23 and 25 hour days right.
 */
export function endOfDay(now: Date, timeZone: string): Date {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const today = format.format(now);
  let before = now.getTime();
  let after = before + 26 * 3_600_000;
  while (after - before > 1000) {
    const middle = (before + after) / 2;
    if (format.format(middle) === today) before = middle;
    else after = middle;
  }
  return new Date(Math.floor(after / 60_000) * 60_000);
}
