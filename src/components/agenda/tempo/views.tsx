"use client";

import { useMemo, useRef, useState, type PointerEvent } from "react";
import { addDays } from "date-fns";
import { BookOpen, ChevronLeft, ChevronRight, MapPin, StickyNote } from "lucide-react";
import {
  dayKey,
  daySegments,
  eventSpan,
  eventsOn,
  lastDay,
  viewDays,
  weekNumber,
} from "@/lib/agenda/tempo";
import { paint, useTempo, type Entry } from "./context";
import { readNote, useNow, writeNote } from "./store";
import { Marks } from "./time-grid";

/** The entries of every day they touch. */
export function byDay(entries: Entry[]): Map<string, Entry[]> {
  const days = new Map<string, Entry[]>();
  for (const entry of entries) {
    const last = lastDay(entry);
    let day = eventSpan(entry).start;
    for (let i = 0; i < 370 && dayKey(day) <= last; i++, day = addDays(day, 1))
      days.set(dayKey(day), [...(days.get(dayKey(day)) ?? []), entry]);
  }
  return days;
}
export function useWeekdays(width: "short" | "narrow") {
  const { settings, date } = useTempo();
  return viewDays("week", new Date(2024, 0, 3), settings.weekStart).map((day) =>
    date(day, { weekday: width }),
  );
}

export function MonthView({ anchor, entries }: { anchor: Date; entries: Entry[] }) {
  const { t, settings, date, time, open, create, goTo, entryMenu, dayMenu } = useTempo();
  const weekdays = useWeekdays("short");
  const today = dayKey(useNow(60_000));
  const days = viewDays("month", anchor, settings.weekStart);
  return (
    <div className="month">
      <div className="mrow">
        {weekdays.map((weekday) => (
          <div key={weekday} className="mh">{weekday}</div>
        ))}
      </div>
      {[0, 1, 2, 3, 4, 5].map((week) => (
        <div key={week} className="mrow">
          {days.slice(week * 7, week * 7 + 7).map((cell) => {
            const day = dayKey(cell);
            const list = eventsOn(entries, day);
            const out = cell.getMonth() !== anchor.getMonth();
            return (
              <div
                key={day}
                className={`mcell${out ? " out" : ""}${day === today ? " today" : ""}`}
                onClick={(event) => {
                  // On a phone the events are only dots, so open the day.
                  const dots = event.currentTarget.querySelector(".dots");
                  if (dots && getComputedStyle(dots).display !== "none") goTo(day);
                  else create(day, 9 * 60);
                }}
                onContextMenu={(event) => dayMenu(event, day, 9 * 60)}
              >
                <button
                  type="button"
                  className="num"
                  aria-label={t(list.length === 1 ? "{date}, 1 event" : "{date}, {count} events", {
                    date: date(cell, { weekday: "long", day: "numeric", month: "long" }),
                    count: list.length,
                  })}
                  onClick={(event) => {
                    event.stopPropagation();
                    goTo(day);
                  }}
                >
                  {cell.getDate()}
                </button>
                {list.slice(0, 3).map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    className="chip"
                    style={paint(entry.color)}
                    onClick={(event) => {
                      event.stopPropagation();
                      open(entry);
                    }}
                    onContextMenu={(event) => entryMenu(event, entry)}
                  >
                    {!entry.allDay && <b>{time(entry.startAt)}</b>}
                    <Marks entry={entry} />
                    {entry.title}
                  </button>
                ))}
                {list.length > 3 && (
                  <button
                    type="button"
                    className="more"
                    onClick={(event) => {
                      event.stopPropagation();
                      goTo(day);
                    }}
                  >
                    {t("+{count} more", { count: list.length - 3 })}
                  </button>
                )}
                <div className="dots" aria-hidden>
                  {list.slice(0, 5).map((entry) => (
                    <i key={entry.key} style={paint(entry.color)} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function AgendaList({ days, entries }: { days: Date[]; entries: Entry[] }) {
  const { t, date, time, canCreate, open, entryMenu, dayMenu } = useTempo();
  const today = dayKey(useNow(60_000));
  const seen = new Set<string>();
  // An event of several days is listed once, on the first day shown.
  const groups = days
    .map((day) => ({
      day,
      list: eventsOn(entries, dayKey(day)).filter(
        (entry) => !seen.has(entry.key) && seen.add(entry.key),
      ),
    }))
    .filter(({ list }) => list.length);
  return (
    <div className="agenda" onContextMenu={(event) => dayMenu(event, dayKey(days[0]), 9 * 60)}>
      {!groups.length && (
        <div className="empty">
          <b>{t("Nothing planned")}</b>
          {canCreate && t("Press C or choose Create to add an event.")}
        </div>
      )}
      {groups.map(({ day, list }) => (
        <div key={dayKey(day)} className={`day${dayKey(day) === today ? " today" : ""}`}>
          <div>
            <div className="dnum">{day.getDate()}</div>
            <div className="dwk">{date(day, { weekday: "short" })} · {date(day, { month: "short" })}</div>
          </div>
          <div>
            {list.map((entry) => (
              <button
                key={entry.key}
                type="button"
                className="arow"
                style={paint(entry.color)}
                onClick={() => open(entry)}
                onContextMenu={(event) => entryMenu(event, entry)}
              >
                <span className="sw" />
                <span className="tm">
                  {entry.allDay
                    ? t("All day")
                    : `${time(entry.startAt)} – ${time(entry.endAt)}`}
                </span>
                <span>
                  <span className="ti">
                    {entry.title} <Marks entry={entry} />
                  </span>
                  {entry.location && (
                    <span className="lo"><MapPin size={12} />{entry.location}</span>
                  )}
                </span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function YearView({ anchor, entries }: { anchor: Date; entries: Entry[] }) {
  const { t, settings, date, goTo } = useTempo();
  const weekdays = useWeekdays("narrow");
  const today = dayKey(useNow(60_000));
  const year = anchor.getFullYear();
  const days = useMemo(() => byDay(entries), [entries]);
  return (
    <div className="year">
      <div className="year-grid">
        {Array.from({ length: 12 }, (_, index) => {
          const first = new Date(year, index, 1);
          return (
            <div key={index} className="year-month">
              <div className="year-month-name">{date(first, { month: "long" })}</div>
              <div className="year-weekdays" aria-hidden>
                {weekdays.map((weekday, i) => <span key={i}>{weekday}</span>)}
              </div>
              <div className="year-cells">
                {viewDays("month", first, settings.weekStart).map((cell) => {
                  const day = dayKey(cell);
                  if (cell.getMonth() !== index) return <span key={day} />;
                  const list = days.get(day) ?? [];
                  const level = Math.min(3, Math.ceil(list.length / 2) + Number(list.length > 1));
                  return (
                    <button
                      key={day}
                      type="button"
                      className={`year-cell dens-${level}${day === today ? " today" : ""}`}
                      style={list.length ? paint(list[0].color) : undefined}
                      aria-label={t(list.length === 1 ? "{date}, 1 event" : "{date}, {count} events", {
                    date: date(cell, { day: "numeric", month: "long" }),
                    count: list.length,
                  })}
                      onClick={() => goTo(day)}
                    >
                      <span>{cell.getDate()}</span>
                      {list.length > 0 && <i />}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const BOOK_HOUR = 48;
export function BookView({
  days,
  entries,
  onStep,
  onToday,
}: {
  days: Date[];
  entries: Entry[];
  onStep: (by: 1 | -1) => void;
  onToday: () => void;
}) {
  const { t, date, time, open, create, goTo, entryMenu } = useTempo();
  const [turning, setTurning] = useState<"" | "left" | "right">("");
  const [pull, setPull] = useState(0);
  const from = useRef<number | null>(null);
  const today = dayKey(useNow(60_000));

  const turn = (by: 1 | -1) => {
    setTurning(by > 0 ? "right" : "left");
    window.setTimeout(() => {
      setTurning("");
      onStep(by);
    }, 220);
  };
  const down = (event: PointerEvent) => {
    if ((event.target as HTMLElement).closest("button, input")) return;
    from.current = event.clientX;
  };
  const up = (event: PointerEvent) => {
    const distance = from.current === null ? 0 : event.clientX - from.current;
    from.current = null;
    setPull(0);
    if (Math.abs(distance) > 60) turn(distance < 0 ? 1 : -1);
  };
  return (
    <div className="book-wrap">
      <div className="book-nav">
        <button type="button" className="book-nav-btn" aria-label={t("Previous page")} onClick={() => turn(-1)}>
          <ChevronLeft size={16} />
        </button>
        <button type="button" className="btn ghost" onClick={onToday}>{t("Today")}</button>
        <label className="book-jump">
          <input
            type="date"
            aria-label={t("Jump to date")}
            value={dayKey(days[0])}
            onChange={(event) => event.target.value && goTo(event.target.value)}
          />
        </label>
        <button type="button" className="book-nav-btn" aria-label={t("Next page")} onClick={() => turn(1)}>
          <ChevronRight size={16} />
        </button>
      </div>
      <div
        className={`book-spread${turning && ` turning-${turning}`}`}
        style={pull ? { transform: `translateX(${pull * 0.3}px)` } : undefined}
        onPointerDown={down}
        onPointerMove={(event) => {
          if (from.current !== null)
            setPull(Math.max(-120, Math.min(120, event.clientX - from.current)));
        }}
        onPointerUp={up}
        onPointerCancel={() => {
          from.current = null;
          setPull(0);
        }}
      >
        <div className="book-spine" />
        {days.map((page) => {
          const day = dayKey(page);
          return (
            <div key={day} className={`book-page${day === today ? " today" : ""}`}>
              <div className="book-page-head">
                <span className="book-dayname">{date(page, { weekday: "long" })}</span>
                <span className="book-datename">{date(page, { dateStyle: "long" })}</span>
                {day === today && <span className="book-today-badge">{t("Today")}</span>}
                {eventsOn(entries, day)
                  .filter((entry) => entry.allDay)
                  .map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      className="chip"
                      style={paint(entry.color)}
                      onClick={() => open(entry)}
                    >
                      {entry.title}
                    </button>
                  ))}
              </div>
              <div
                className="book-timeline"
                onClick={(event) => {
                  const box = event.currentTarget.getBoundingClientRect();
                  const minute = ((event.clientY - box.top) / box.height) * 1440;
                  create(day, Math.max(0, Math.min(1425, Math.floor(minute / 30) * 30)));
                }}
              >
                {Array.from({ length: 11 }, (_, i) => (i + 1) * 2).map((hour) => (
                  <div key={hour} className="book-hour" style={{ top: hour * BOOK_HOUR }}>
                    <span>{time(new Date(2024, 0, 1, hour))}</span>
                    <i />
                  </div>
                ))}
                {daySegments(entries, day).map(({ item: entry, start, end, column, columns }) => {
                  const height = Math.max(22, ((end - start) * BOOK_HOUR) / 60 - 2);
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      className="book-ev"
                      style={{
                        ...paint(entry.color),
                        top: (start * BOOK_HOUR) / 60,
                        height,
                        left: `calc(72px + (100% - 80px) * ${column / columns})`,
                        right: "auto",
                        width: `calc((100% - 80px) / ${columns} - 2px)`,
                      }}
                      onClick={(event) => {
                        event.stopPropagation();
                        open(entry);
                      }}
                      onContextMenu={(event) => entryMenu(event, entry)}
                    >
                      {height > 34 && (
                        <span className="book-ev-time">
                          {time(entry.startAt)} – {time(entry.endAt)}
                        </span>
                      )}
                      <span className="book-ev-title">{entry.title}</span>
                      {entry.location && height > 58 && (
                        <span className="book-ev-loc">{entry.location}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <div className="book-hint">{t("Drag or swipe to turn the page.")}</div>
    </div>
  );
}

function NotebookPage({ day, index, entries }: { day: Date; index: number; entries: Entry[] }) {
  const { t, date, time, familyId, open } = useTempo();
  const key = dayKey(day);
  const list = eventsOn(entries, key);
  return (
    <div className="nb-page">
      <div className="nb-page-top">
        <div>
          <div className="nb-day">{date(day, { weekday: "long" })}</div>
          <div className="nb-date">{date(day, { dateStyle: "long" })}</div>
        </div>
        <span className="nb-week">{t("Week {number}", { number: weekNumber(day) })}</span>
      </div>
      <div className="nb-events">
        {!list.length && <p className="nb-empty">{t("No events.")}</p>}
        {list.map((entry) => (
          <button
            key={entry.key}
            type="button"
            className="nb-ev"
            style={paint(entry.color)}
            onClick={() => open(entry)}
          >
            <span className="nb-time">{entry.allDay ? t("All day") : time(entry.startAt)}</span>
            <span className="nb-dot" />
            <span className="nb-evtext">
              <b>{entry.title}</b>
              {entry.location && <small>{entry.location}</small>}
            </span>
          </button>
        ))}
      </div>
      <label className="nb-notes">
        <span className="nb-notes-h">
          <StickyNote size={14} /> {t("My notes, on this device only")}
        </span>
        <textarea
          defaultValue={readNote(familyId, key)}
          placeholder={t("Add a note for this day…")}
          onChange={(event) => writeNote(familyId, key, event.target.value)}
        />
      </label>
      <div className="nb-pagenum">{index + 1} / 7</div>
    </div>
  );
}

export function NotebookView({
  days,
  anchor,
  entries,
}: {
  days: Date[];
  anchor: Date;
  entries: Entry[];
}) {
  const { t } = useTempo();
  const [page, setPage] = useState(() => {
    const at = days.findIndex((day) => dayKey(day) === dayKey(anchor));
    return at - (at % 2);
  });
  const turn = (by: number, label: string, icon: React.ReactNode) => (
    <div className="nb-navcol">
      <button
        type="button"
        className="nb-navbtn"
        aria-label={label}
        disabled={page + by < 0 || page + by >= days.length}
        onClick={() => setPage(page + by)}
      >
        {icon}
      </button>
      <span aria-hidden>{label}</span>
    </div>
  );
  return (
    <div className="notebook">
      <div className="nb-head">
        <div className="nb-badge"><BookOpen size={22} /></div>
        <div>
          <h2>{t("Family notebook")}</h2>
          <p>{t("Your family's week, page after page.")}</p>
        </div>
      </div>
      <div className="nb-stage">
        {turn(-2, t("Previous page"), <ChevronLeft />)}
        <div className="nb-book">
          <div className="nb-stack s3" />
          <div className="nb-stack s2" />
          <div className="nb-stack s1" />
          <div className="nb-spread" key={page}>
            {days.slice(page, page + 2).map((day, index) => (
              <NotebookPage key={dayKey(day)} day={day} index={page + index} entries={entries} />
            ))}
          </div>
        </div>
        {turn(2, t("Next page"), <ChevronRight />)}
      </div>
    </div>
  );
}
