"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { addDays } from "date-fns";
import { Printer } from "lucide-react";
import { fetchAgendaRange } from "@/server/actions/agenda";
import type { AgendaEvent } from "@/server/queries/agenda";
import { dayFromKey, dayKey, eventsOn, printDays, type PrintScope } from "@/lib/agenda/tempo";
import { paint, useTempo } from "./context";
import { Dialog } from "./layers";
import { useWeekdays } from "./views";

export type PrintJob = {
  scope: PrintScope;
  days: Date[];
  events: AgendaEvent[];
  calendars: string[];
  details: boolean;
};
const SCOPES: { id: PrintScope; label: string }[] = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "agenda", label: "Next 30 days" },
  { id: "range", label: "Choose dates" },
];

export function PrintDialog({
  anchor,
  onPrint,
  onClose,
}: {
  anchor: Date;
  onPrint: (job: PrintJob) => void;
  onClose: () => void;
}) {
  const { t, settings, calendars } = useTempo();
  const [scope, setScope] = useState<PrintScope>("week");
  const [from, setFrom] = useState(() => dayKey(anchor));
  const [to, setTo] = useState(() => dayKey(anchor));
  const [chosen, setChosen] = useState(() =>
    calendars.map(({ id }) => id).filter((id) => !settings.hiddenCalendars.includes(id)),
  );
  const [details, setDetails] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const print = async () => {
    setBusy(true);
    setError(false);
    const days = printDays(scope, from, to, settings.weekStart);
    try {
      const events = await fetchAgendaRange(
        days[0].toISOString(),
        addDays(days[days.length - 1], 1).toISOString(),
      );
      onClose();
      onPrint({
        scope,
        days,
        calendars: chosen,
        details,
        events: events.filter((event) => chosen.includes(event.categoryId ?? "")),
      });
    } catch {
      setBusy(false);
      setError(true);
    }
  };
  return (
    <Dialog title={t("Print")} onClose={onClose}>
      <div className="fld stack">
        <span className="k">{t("What to print")}</span>
        <div className="picks" role="radiogroup" aria-label={t("What to print")}>
          {SCOPES.map(({ id, label }) => (
            <button key={id} type="button" className="pick" role="radio" aria-checked={scope === id} onClick={() => setScope(id)}>
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      <div className="fld">
        <input type="date" aria-label={t("Start date")} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        {scope === "range" && (
          <input type="date" aria-label={t("End date")} value={to} onChange={(e) => e.target.value && setTo(e.target.value)} />
        )}
      </div>
      {scope === "range" && <p className="option-help">{t("Up to 62 days can be printed at once.")}</p>}
      <div className="fld stack">
        <span className="k">{t("Calendars")}</span>
        <div className="picks">
          {calendars.map(({ id, name, color }) => (
            <button
              key={id}
              type="button"
              className="pick"
              aria-pressed={chosen.includes(id)}
              style={paint(color)}
              onClick={() =>
                setChosen(chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id])
              }
            >
              <i />{name}
            </button>
          ))}
        </div>
      </div>
      <label className="fld">
        <input type="checkbox" checked={details} onChange={(e) => setDetails(e.target.checked)} />
        {t("Include places and notes")}
      </label>
      {error && <p className="err" role="alert">{t("Could not load Family Tempo events.")}</p>}
      <div className="acts" style={{ marginTop: 16 }}>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn ghost" onClick={onClose}>{t("Cancel")}</button>
        <button type="button" className="btn primary" disabled={busy || !chosen.length} onClick={print}>
          <Printer size={16} />{busy ? t("Preparing…") : t("Print")}
        </button>
      </div>
    </Dialog>
  );
}

/** The paper version. It is only visible while printing. */
export function PrintSheet({ job, onDone }: { job: PrintJob; onDone: () => void }) {
  const { t, date, time, calendars, colorOf } = useTempo();
  const weekdays = useWeekdays("short");
  const { scope, days, events, details } = job;
  useEffect(() => {
    window.addEventListener("afterprint", onDone, { once: true });
    const timer = window.setTimeout(() => window.print(), 50);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("afterprint", onDone);
    };
  }, [onDone]);

  const middle = days[Math.floor(days.length / 2)];
  const long = { dateStyle: "long" } as const;
  const heading =
    scope === "month"
      ? date(middle, { month: "long", year: "numeric" })
      : days.length === 1
        ? date(days[0], { dateStyle: "full" })
        : `${date(days[0], long)} – ${date(days[days.length - 1], long)}`;
  const lines = (day: Date) => {
    const list = eventsOn(events, dayKey(day));
    if (!list.length) return <p className="pr-empty">{t("No events.")}</p>;
    return list.map((event) => (
      <div key={event.occurrenceKey ?? event.id} className="pr-ev" style={{ borderLeftColor: colorOf(event) }}>
        <span className="pr-ev-time">{event.allDay ? t("All day") : time(event.startAt)}</span>
        <span className="pr-ev-body">
          <span className="pr-ev-title">{event.title}</span>
          {details && event.location && <span className="pr-ev-loc">{event.location}</span>}
          {details && event.description && <span className="pr-ev-desc">{event.description}</span>}
        </span>
      </div>
    ));
  };
  return createPortal(
    <div className="tempo tempo-print">
      <div className="pr-head">
        <div className="pr-mark" />
        <div>
          <h1>{heading}</h1>
          <p>{t("Family Tempo")} · {date(new Date(), long)}</p>
        </div>
      </div>
      <div className="pr-legend">
        {calendars.filter(({ id }) => job.calendars.includes(id)).map((calendar) => (
          <span key={calendar.id} className="pr-legend-item">
            <i style={{ background: calendar.color }} />{calendar.name}
          </span>
        ))}
      </div>
      {scope === "month" ? (
        <div className="pr-month">
          {weekdays.map((weekday) => <div key={weekday} className="pr-mh">{weekday}</div>)}
          {days.map((day) => (
            <div key={dayKey(day)} className={`pr-mcell${day.getMonth() !== middle.getMonth() ? " out" : ""}`}>
              <div className="pr-mnum">{day.getDate()}</div>
              {eventsOn(events, dayKey(day)).map((event) => (
                <div key={event.occurrenceKey ?? event.id} className="pr-chip" style={{ borderLeftColor: colorOf(event) }}>
                  {!event.allDay && <b>{time(event.startAt)} </b>}
                  {event.title}
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : scope === "week" ? (
        <div className="pr-week">
          {days.map((day) => (
            <div key={dayKey(day)} className="pr-weekcol">
              <div className="pr-day-h small">{date(day, { weekday: "short", day: "numeric" })}</div>
              {lines(day)}
            </div>
          ))}
        </div>
      ) : (
        <div className="pr-daylist">
          {days
            .filter((day) => scope === "day" || eventsOn(events, dayKey(day)).length)
            .map((day) => (
              <div key={dayKey(day)} className="pr-day">
                <div className="pr-day-h">{date(dayFromKey(dayKey(day)), { dateStyle: "full" })}</div>
                {lines(day)}
              </div>
            ))}
          {!events.length && scope !== "day" && <p>{t("No events.")}</p>}
        </div>
      )}
    </div>,
    document.body,
  );
}
