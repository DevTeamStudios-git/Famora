"use client";

import * as React from "react";
import { useLocale, useT } from "@/lib/i18n/client";
import { formatDate, timeOptions } from "@/lib/tools/settings";
import { until } from "@/lib/tools/clock";
import { useSuiteSettings } from "@/components/tools/provider";

const STILL_UTC = "UTC";
/** Times and days the way this member writes them. */
export function useClockFormat() {
  const t = useT();
  const locale = useLocale();
  const { values } = useSuiteSettings();
  return React.useMemo(() => {
    const options = timeOptions(values);
    const made = new Map<string, Intl.DateTimeFormat>();
    const format = (zone: string | undefined, seconds: boolean) => {
      const key = `${zone}/${seconds}`;
      let found = made.get(key);
      if (!found) made.set(key, (found = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}), ...options, timeZone: zone })));
      return found;
    };
    const twelve = format(undefined, false).resolvedOptions().hour12 === true;
    const wall = (hour: number, minute: number) => Date.UTC(2026, 0, 1, hour, minute);
    const parts = (at: number, zone?: string, seconds = false) => {
      const all = format(zone, seconds).formatToParts(at);
      const half = all.find((part) => part.type === "dayPeriod")?.value ?? "";
      const digits = all.filter((part) => part.type !== "dayPeriod").map((part) => part.value).join("").trim();
      return { digits, half };
    };
    const first = (() => {
      try {
        const info = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
        return ((info.getWeekInfo?.() ?? info.weekInfo)?.firstDay ?? 1) % 7;
      } catch {
        return 1;
      }
    })();
    const dayName = (day: number, weekday: "long" | "short" | "narrow") =>
      new Intl.DateTimeFormat(locale, { weekday, timeZone: STILL_UTC }).format(Date.UTC(2026, 0, 4 + day)); // a Sunday
    return {
      locale, twelve, parts, dayName,
      time: (at: number, zone?: string) => format(zone, false).format(at),
      /** A time on an alarm, which belongs to no day or zone. */
      wallTime: (hour: number, minute: number) => format(STILL_UTC, false).format(wall(hour, minute)),
      wallParts: (hour: number, minute: number) => parts(wall(hour, minute), STILL_UTC),
      half: (pm: boolean) => parts(wall(pm ? 15 : 3, 0), STILL_UTC).half || (pm ? "PM" : "AM"),
      date: (at: number, zone?: string) =>
        values.dateFormat === "auto"
          ? new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: zone }).format(at)
          : `${new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: zone }).format(at)}, ${formatDate(new Date(at), values, locale, zone)}`,
      /** Weekdays from the first one of the week here; 0 is Sunday. */
      week: Array.from({ length: 7 }, (_, index) => (first + index) % 7),
      left: (ms: number) => {
        const { days, hours, minutes } = until(ms);
        if (days) return t("{days} d {hours} h", { days, hours });
        return hours ? t("{hours} h {minutes} min", { hours, minutes }) : t("{minutes} min", { minutes });
      },
    };
  }, [locale, t, values]);
}
export type ClockFormat = ReturnType<typeof useClockFormat>;

/** The moment a button was pressed. */
export const pressedAt = () => Date.now();

/** The time, renewed at every whole `every` milliseconds while the page shows. */
export function useNow(every = 1000, on = true) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!on) return;
    let timer: number;
    const tick = () => {
      setNow(Date.now());
      timer = window.setTimeout(tick, every - (Date.now() % every));
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [every, on]);
  return now;
}
