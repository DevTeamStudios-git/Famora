"use client";

import { useEffect, useMemo, useState } from "react";
import { addMonths, differenceInCalendarDays, startOfMonth } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { dayKey, viewDays } from "@/lib/agenda/tempo";
import { paint, useTempo, type Entry } from "./context";
import { useNow } from "./store";
import { byDay, useWeekdays } from "./views";

export function Clock() {
  const { settings, locale, date } = useTempo();
  const now = useNow(1000);
  const time = new Intl.DateTimeFormat(locale, {
    timeStyle: "medium",
    hour12: settings.timeFormat === "auto" ? undefined : settings.timeFormat === "12h",
  }).format(now);
  return (
    <div className="card clock">
      <div>
        <b>{time}</b>
        <span>{date(now, { weekday: "long", month: "short", day: "numeric" })}</span>
      </div>
      <i aria-hidden />
    </div>
  );
}

export function MiniCalendar({
  anchor,
  range,
  entries,
  onPick,
}: {
  anchor: Date;
  /** First and last day the main view shows. */
  range: [string, string];
  entries: Entry[];
  onPick: (day: string) => void;
}) {
  const { t, settings, date } = useTempo();
  const weekdays = useWeekdays("narrow");
  const [month, setMonth] = useState(() => startOfMonth(anchor));
  const today = dayKey(useNow(60_000));
  const busy = useMemo(() => byDay(entries), [entries]);
  return (
    <div className="mini">
      <div className="mini-h">
        <b>{date(month, { month: "long", year: "numeric" })}</b>
        <span style={{ display: "flex" }}>
          <button type="button" className="icon" aria-label={t("Previous month")} onClick={() => setMonth(addMonths(month, -1))}>
            <ChevronLeft size={16} />
          </button>
          <button type="button" className="icon" aria-label={t("Next month")} onClick={() => setMonth(addMonths(month, 1))}>
            <ChevronRight size={16} />
          </button>
        </span>
      </div>
      <div className="mgrid">
        {weekdays.map((weekday, index) => (
          <div key={index} className="wd" aria-hidden>{weekday}</div>
        ))}
        {viewDays("month", month, settings.weekStart).map((cell) => {
          const day = dayKey(cell);
          const selected = day === dayKey(anchor);
          return (
            <button
              key={day}
              type="button"
              className={[
                "md",
                cell.getMonth() !== month.getMonth() && "out",
                day === today && "today",
                day >= range[0] && day <= range[1] && "in",
                selected && "sel",
              ].filter(Boolean).join(" ")}
              aria-current={selected ? "date" : undefined}
              aria-label={date(cell, { dateStyle: "full" })}
              onClick={() => onPick(day)}
            >
              {cell.getDate()}
              {busy.has(day) && <i />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function UpNext({ entries }: { entries: Entry[] }) {
  const { t, date, time, open } = useTempo();
  const now = useNow(30_000);
  const next = entries
    .filter((entry) => !entry.allDay && new Date(entry.endAt) > now)
    .sort((a, b) => a.startAt.localeCompare(b.startAt))[0];
  if (!next)
    return (
      <div className="card">
        <small>{t("Up next")}</small>
        <div className="n">{t("Nothing coming up")}</div>
      </div>
    );
  const start = new Date(next.startAt);
  const minutes = Math.ceil((start.getTime() - now.getTime()) / 60_000);
  const days = differenceInCalendarDays(start, now);
  const when =
    minutes <= 0
      ? t("Happening now")
      : minutes < 60
        ? t("In {count} min", { count: minutes })
        : days === 0
          ? t("Today")
          : days === 1
            ? t("Tomorrow")
            : date(start, { weekday: "long", day: "numeric", month: "short" });
  return (
    <button
      type="button"
      className="card"
      style={{ ...paint(next.color), width: "100%", textAlign: "left" }}
      onClick={() => open(next)}
    >
      <div className="bar" />
      <small>{t("Up next")} · {when}</small>
      <div className="n">{next.title}</div>
      <div className="w">
        {time(start)} – {time(next.endAt)}
        {next.location && ` · ${next.location}`}
      </div>
    </button>
  );
}

const MODES = [
  { id: "work", label: "Focus" },
  { id: "short", label: "Break" },
  { id: "long", label: "Long break" },
] as const;
type Mode = (typeof MODES)[number]["id"];

export function Pomodoro() {
  const { t } = useTempo();
  const [lengths, setLengths] = useState<Record<Mode, number>>({ work: 25, short: 5, long: 15 });
  const [timer, setTimer] = useState({ mode: "work" as Mode, left: 25 * 60, done: 0 });
  /** When the running timer reaches zero. */
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const { mode, left, done } = timer;

  const select = (next: Mode, finished = done) => {
    setEndsAt(null);
    setTimer({ mode: next, left: lengths[next] * 60, done: finished });
  };
  useEffect(() => {
    if (endsAt === null) return;
    // Counting to a moment keeps time while the browser slows a hidden tab.
    const tick = window.setInterval(() => {
      const seconds = Math.ceil((endsAt - Date.now()) / 1000);
      if (seconds > 0) return setTimer((current) => ({ ...current, left: seconds }));
      setEndsAt(null);
      setTimer((current) => {
        const finished = current.done + Number(current.mode === "work");
        const next: Mode =
          current.mode !== "work" ? "work" : finished % 4 === 0 ? "long" : "short";
        return { mode: next, left: lengths[next] * 60, done: finished };
      });
      chime();
      notice(t("Time's up"), t("Your timer has finished."));
    }, 500);
    return () => window.clearInterval(tick);
  }, [endsAt, lengths, t]);

  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  return (
    <div className="card">
      <div className="pomo-h">
        {t("Pomodoro")}
        <small>{t("{count} done", { count: done })}</small>
      </div>
      <div className="pomo-modes">
        {MODES.map(({ id, label }) => (
          <button key={id} type="button" aria-pressed={mode === id} onClick={() => select(id)}>
            {t(label)}
          </button>
        ))}
      </div>
      <div className="pomo-time" role="timer">{clock}</div>
      <div className="pomo-bar" aria-hidden>
        <i style={{ width: `${100 - (left / (lengths[mode] * 60)) * 100}%` }} />
      </div>
      <div className="pomo-acts">
        <button
          type="button"
          className="btn primary"
          onClick={() => setEndsAt(endsAt === null ? Date.now() + left * 1000 : null)}
        >
          {endsAt === null ? t("Start") : t("Pause")}
        </button>
        <button type="button" className="btn" onClick={() => select(mode)}>{t("Reset")}</button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => select(mode !== "work" ? "work" : (done + 1) % 4 ? "short" : "long")}
        >
          {t("Skip")}
        </button>
      </div>
      <details style={{ marginTop: 10, fontSize: 12 }}>
        <summary>{t("Customize")}</summary>
        <div className="pomo-set">
          {MODES.map(({ id, label }) => (
            <label key={id}>
              {t(label)}
              <input
                type="number"
                min={1}
                max={90}
                value={lengths[id]}
                onChange={(event) => {
                  const minutes = Math.max(1, Math.min(90, Number(event.target.value) || 1));
                  setLengths({ ...lengths, [id]: minutes });
                  if (id === mode && endsAt === null) setTimer({ ...timer, left: minutes * 60 });
                }}
              />
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}

/** A short tone. Browsers may refuse until the page has been used. */
export function chime() {
  try {
    const audio = new AudioContext();
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = 880;
    tone.connect(volume).connect(audio.destination);
    volume.gain.setValueAtTime(0.2, audio.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.01, audio.currentTime + 0.6);
    tone.start();
    tone.stop(audio.currentTime + 0.6);
    tone.onended = () => void audio.close();
  } catch {
    // No sound is fine.
  }
}
export function notice(title: string, body: string) {
  try {
    if ("Notification" in window && Notification.permission === "granted")
      new Notification(title, { body });
  } catch {
    // Some phones only allow notifications from a service worker.
  }
}
