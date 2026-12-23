"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { addDays } from "date-fns";
import { ArrowRight, CalendarSearch, Search, X } from "lucide-react";
import { fetchAgendaRange } from "@/server/actions/agenda";
import type { AgendaEvent } from "@/server/queries/agenda";
import { scheduleMatches } from "@/lib/agenda/tempo-family";
import { dayKey, parseDayQuery } from "@/lib/agenda/tempo";
import { paint, useTempo } from "./context";

/** Finds a day ("next friday", "28 sep") or an event within half a year. */
export function GlobalSearch({
  value,
  revision,
  onChange,
  onPick,
}: {
  value: string;
  /** Changes when events change, so results stay current. */
  revision: number;
  onChange: (value: string) => void;
  onPick: (event: AgendaEvent) => void;
}) {
  const { t, locale, date, time, colorOf, goTo } = useTempo();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [found, setFound] = useState<{ revision: number; events: AgendaEvent[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const query = value.trim();
  const wanted = query.length > 1;

  useEffect(() => {
    if (!wanted || found?.revision === revision) return;
    let current = true;
    const now = new Date();
    fetchAgendaRange(addDays(now, -180).toISOString(), addDays(now, 185).toISOString())
      .then((events) => {
        if (!current) return;
        setFound({ revision, events });
        setFailed(false);
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [wanted, revision, found?.revision]);
  useEffect(() => {
    const outside = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, []);

  const day = parseDayQuery(query, locale, {
    today: t("Today"),
    tomorrow: t("Tomorrow"),
    yesterday: t("Yesterday"),
  });
  const now = new Date();
  const seen = new Set<string>();
  // Coming events first, and each repeating event once.
  const events = wanted
    ? (found?.events ?? [])
        .filter((event) => scheduleMatches(event, query))
        .sort(
          (a, b) =>
            Number(new Date(a.endAt) < now) - Number(new Date(b.endAt) < now) ||
            Date.parse(a.startAt) - Date.parse(b.startAt),
        )
        .filter((event) => !seen.has(event.id) && seen.add(event.id))
        .slice(0, 8)
    : [];
  const choices = [
    ...(day ? [() => goTo(dayKey(day))] : []),
    ...events.map((event) => () => onPick(event)),
  ];
  const choose = (index: number) => {
    setOpen(false);
    choices[index]?.();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      event.currentTarget.blur();
    }
    if (event.key === "Enter") choose(active);
    const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!by || !choices.length) return;
    event.preventDefault();
    setActive((active + by + choices.length) % choices.length);
  };
  const shown = open && (wanted || !!day);
  const row = (index: number) => ({
    type: "button" as const,
    role: "option",
    "aria-selected": active === index,
    className: `gsearch-row${active === index ? " active" : ""}`,
    onMouseEnter: () => setActive(index),
    onClick: () => choose(index),
  });
  return (
    <div className="gsearch" ref={box}>
      <label className="search">
        <Search size={16} />
        <input
          id="tempo-search"
          role="combobox"
          aria-expanded={shown}
          aria-controls="tempo-search-results"
          aria-label={t("Search events and days")}
          placeholder={t("Search events and days")}
          autoComplete="off"
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            onChange(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
        />
        {value && (
          <button type="button" className="gsearch-clear" aria-label={t("Clear search")} onClick={() => onChange("")}>
            <X size={13} />
          </button>
        )}
      </label>
      {shown && (
        <div className="gsearch-drop" id="tempo-search-results" role="listbox" aria-label={t("Search results")}>
          {day && (
            <div className="gsearch-section">
              <div className="gsearch-label">{t("Days")}</div>
              <button {...row(0)}>
                <CalendarSearch size={16} />
                <span className="gsearch-title" style={{ flex: 1 }}>{date(day, { dateStyle: "full" })}</span>
                <ArrowRight size={14} />
              </button>
            </div>
          )}
          {wanted && (
            <div className="gsearch-section">
              <div className="gsearch-label">{t("Events")}</div>
              {!events.length && (
                <p className="gsearch-empty" role="status">
                  {failed
                    ? t("Could not load Family Tempo events.")
                    : found
                      ? t("No matching events.")
                      : t("Searching…")}
                </p>
              )}
              {events.map((event, index) => (
                <button key={event.id} {...row(index + Number(!!day))} style={paint(colorOf(event))}>
                  <span className="gsearch-dot" />
                  <span className="gsearch-col">
                    <span className="gsearch-title">{event.title}</span>
                    <span className="gsearch-sub">
                      {date(event.startAt, { weekday: "short", day: "numeric", month: "short" })} ·{" "}
                      {event.allDay ? t("All day") : time(event.startAt)}
                      {event.location && ` · ${event.location}`}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
