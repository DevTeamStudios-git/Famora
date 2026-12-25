"use client";

import * as React from "react";
import { useLocale, useT } from "@/lib/i18n/client";
import { addToDate, dateDifference, dateText, dayOfYear, parseDate, today, weekOfYear, type CalendarDate, type DateUnit } from "@/lib/tools/calculator/dates";
import { attempt } from "@/lib/tools/calculator/errors";
import { formatDate } from "@/lib/tools/settings";
import { useSuiteSettings } from "@/components/tools/provider";
import { Button, Segmented } from "@/components/tools/ui";
import { useCalculator, useKept } from "@/components/tools/calculator/state";

const UNITS = [["days", "Days"], ["weeks", "Weeks"], ["months", "Months"], ["years", "Years"]] as const;
/** Midnight in UTC, only to hand the date to Intl, which is told to stay in UTC. */
function moment({ year, month, day }: CalendarDate) {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
}

export function Dates() {
  const t = useT();
  const locale = useLocale();
  const { settings, explain } = useCalculator();
  const { values: suite } = useSuiteSettings();
  const now = () => dateText(today());
  const [part, setPart] = useKept<"difference" | "add">("date.part", () => "difference");
  const [from, setFrom] = useKept("date.from", now);
  const [to, setTo] = useKept("date.to", now);
  const [start, setStart] = useKept("date.start", now);
  const [amount, setAmount] = useKept("date.amount", () => "30");
  const [unit, setUnit] = useKept<DateUnit>("date.unit", () => "days");
  const [direction, setDirection] = useKept<"add" | "subtract">("date.direction", () => "add");

  const number = new Intl.NumberFormat(locale);
  /** "3 days" in the member's language, with the right plural. */
  const count = (value: number, name: "year" | "month" | "week" | "day" | "hour" | "minute") =>
    new Intl.NumberFormat(locale, { style: "unit", unit: name, unitDisplay: "long" }).format(value);
  const list = (parts: string[]) => new Intl.ListFormat(locale, { style: "long", type: "unit" }).format(parts);
  const long = (date: CalendarDate) => `${new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(moment(date))}, ${suite.dateFormat === "auto"
    ? new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(moment(date))
    : formatDate(moment(date), suite, locale, "UTC")}`;
  const about = (date: CalendarDate) => {
    const week = weekOfYear(date, settings["calculator.weeks"]);
    return `${t("Day {day} of {year}", { day: dayOfYear(date), year: date.year })} · ${t("Week {week} of {year}", { week: week.week, year: week.year })}`;
  };

  const answer = attempt(() => {
    if (part === "difference") {
      const [first, last] = [parseDate(from), parseDate(to)];
      const { days, weeks, calendar } = dateDifference(first, last);
      const total = Math.abs(days);
      const pieces = [calendar.years && count(calendar.years, "year"), calendar.months && count(calendar.months, "month"), calendar.days && count(calendar.days, "day")].filter(Boolean) as string[];
      return {
        title: `${days < 0 ? "−" : ""}${count(total, "day")}`,
        lines: [
          ...(pieces.length && total > 27 ? [list(pieces)] : []),
          ...(total >= 7 ? [list([count(weeks.weeks, "week"), ...(weeks.days ? [count(weeks.days, "day")] : [])])] : []),
          `${count(total * 24, "hour")} · ${count(total * 1440, "minute")}`,
          `${long(last)}`, about(last),
        ],
      };
    }
    const steps = /^\d{1,7}$/.test(amount.trim()) ? Number(amount) : NaN;
    const result = addToDate(parseDate(start), direction === "add" ? steps : -steps, unit, settings["calculator.overflow"]);
    return { title: long(result), lines: [about(result), t("Days from today: {count}", { count: number.format(dateDifference(today(), result).days) })] };
  });

  const field = (label: string, value: string, change: (value: string) => void) => (
    <div className="t-group c-field">
      <span className="t-row-label" aria-hidden>{label}</span>
      <span className="c-with">
        <input className="t-field" type="date" aria-label={label} min="0001-01-01" max="9999-12-31" value={value} onChange={(event) => change(event.target.value)} />
        <Button onClick={() => change(now())}>{t("Today")}</Button>
      </span>
    </div>
  );
  return (
    <div className="c-stack">
      <Segmented label={t("Date")} value={part} options={[["difference", t("Difference")], ["add", t("Add or subtract")]]} onChange={setPart} />
      <div className="t-card t-group">
        {part === "difference" ? (
          <div className="c-pair">{field(t("From"), from, setFrom)}{field(t("To"), to, setTo)}</div>
        ) : (
          <>
            {field(t("Start date"), start, setStart)}
            <Segmented label={t("Add or subtract")} value={direction} options={[["add", t("Add")], ["subtract", t("Subtract")]]} onChange={setDirection} />
            <div className="c-pair">
              <label className="t-group c-field"><span className="t-row-label">{t("How many")}</span><input className="t-field" type="text" inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
              <label className="t-group c-field"><span className="t-row-label">{t("Unit")}</span>
                <select className="t-field" aria-label={t("Unit")} value={unit} onChange={(event) => setUnit(event.target.value as DateUnit)}>{UNITS.map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}</select>
              </label>
            </div>
          </>
        )}
      </div>
      <div className="t-card t-group" role="status">
        {answer.ok
          ? <><p className="c-headline t-swap" key={answer.value.title}>{answer.value.title}</p>{answer.value.lines.map((line) => <p key={line} className="t-muted">{line}</p>)}</>
          : <p className="c-error">{answer.error.code === "wholeNumber" ? t("Type a whole number.") : explain(answer.error)}</p>}
      </div>
    </div>
  );
}
