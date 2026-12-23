"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Lock, Repeat } from "lucide-react";
import { atMinutes, dayKey, daySegments, eventsOn, minutesOfDay } from "@/lib/agenda/tempo";
import { paint, useTempo, type Entry } from "./context";
import { useNow } from "./store";

const HOUR = 56;
const SNAP = 15;

type Drag = {
  key: string;
  mode: "move" | "resize";
  minutes: number;
  day: string;
  /** How far the column under the pointer is, in the grid's own pixels. */
  shift: number;
};

export const Marks = ({ entry }: { entry: Entry }) => (
  <>
    {entry.event?.visibility === "PRIVATE" && <Lock size={11} aria-hidden />}
    {entry.event?.recurrenceRule && <Repeat size={11} aria-hidden />}
  </>
);

/** Tempo's day and week view, with drag to move and resize. */
export function TimeGrid({
  days,
  entries,
  onMove,
}: {
  days: Date[];
  entries: Entry[];
  onMove: (entry: Entry, start: Date, end: Date) => void;
}) {
  const { t, date, time, open, create, goTo, entryMenu, dayMenu } = useTempo();
  const now = useNow(30_000);
  const today = dayKey(now);
  const scroll = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const from = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const [drag, setDrag] = useState<Drag | null>(null);

  // Open near the present hour, and on a narrow screen at today's column.
  useEffect(() => {
    if (!scroll.current) return;
    scroll.current.scrollTop = Math.max(0, new Date().getHours() - 2) * HOUR;
    const column = scroll.current.querySelector<HTMLElement>(".col.today");
    if (column) scroll.current.scrollLeft = column.offsetLeft - 56;
  }, []);

  const minutesAt = (column: HTMLElement, y: number, step: number) => {
    const box = column.getBoundingClientRect();
    const minute = ((y - box.top) / box.height) * 1440;
    return Math.max(0, Math.min(1440 - step, Math.floor(minute / step) * step));
  };

  const start = (
    event: PointerEvent<HTMLElement>,
    entry: Entry,
    day: string,
    mode: Drag["mode"],
  ) => {
    dragged.current = false;
    // Touch scrolls the calendar; the editor moves events there.
    if (!entry.movable || event.button !== 0 || event.pointerType === "touch") return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    from.current = { x: event.clientX, y: event.clientY };
    setDrag({ key: entry.key, mode, minutes: 0, day, shift: 0 });
  };
  const move = (event: PointerEvent<HTMLElement>, day: string) => {
    if (!drag || !from.current || !grid.current) return;
    const height = grid.current.getBoundingClientRect().height;
    const minutes =
      Math.round((((event.clientY - from.current.y) / height) * 1440) / SNAP) * SNAP;
    let target = drag.day;
    let shift = drag.shift;
    if (drag.mode === "move") {
      const columns = [...grid.current.querySelectorAll<HTMLElement>("[data-day]")];
      const over = columns.find((column) => {
        const box = column.getBoundingClientRect();
        return event.clientX >= box.left && event.clientX < box.right;
      });
      const origin = columns.find((column) => column.dataset.day === day);
      if (over && origin) {
        target = over.dataset.day!;
        shift =
          ((over.getBoundingClientRect().left - origin.getBoundingClientRect().left) *
            HOUR * 24) / height;
      }
    }
    if (minutes || target !== day) dragged.current = true;
    if (minutes !== drag.minutes || target !== drag.day)
      setDrag({ ...drag, minutes, day: target, shift });
  };
  const drop = (entry: Entry, day: string) => {
    from.current = null;
    setDrag(null);
    if (!drag || (!drag.minutes && drag.day === day)) return;
    const begin = new Date(entry.startAt);
    const length = Date.parse(entry.endAt) - begin.getTime();
    if (drag.mode === "move") {
      const first = dayKey(begin);
      const minute = first === day ? minutesOfDay(begin) : 0;
      const next = atMinutes(
        drag.day,
        Math.max(0, Math.min(1440 - SNAP, minute + drag.minutes)),
      );
      onMove(entry, next, new Date(next.getTime() + length));
    } else {
      const end = Math.min(1440, minutesOfDay(begin) + length / 60_000 + drag.minutes);
      onMove(entry, begin, atMinutes(day, Math.max(minutesOfDay(begin) + SNAP, end)));
    }
  };

  return (
    <div className="tg-wrap" ref={scroll}>
      <div className="tg-inner" style={{ "--n": days.length } as React.CSSProperties}>
        <div className="tg-head">
          <div />
          {days.map((day) => (
            <button
              key={dayKey(day)}
              type="button"
              className={`dh${dayKey(day) === today ? " today" : ""}`}
              aria-label={date(day, { weekday: "long", day: "numeric", month: "long" })}
              onClick={() => goTo(dayKey(day))}
            >
              <span>{date(day, { weekday: "short" })}</span>
              <span className="dd">{day.getDate()}</span>
            </button>
          ))}
        </div>
        <div className="tg-all">
          <div className="lbl">{t("All day")}</div>
          {days.map((day) => (
            <div key={dayKey(day)} className="ac">
              {eventsOn(entries, dayKey(day))
                .filter((entry) => entry.allDay)
                .map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    className="chip"
                    style={paint(entry.color)}
                    onClick={() => open(entry)}
                    onContextMenu={(event) => entryMenu(event, entry)}
                  >
                    <Marks entry={entry} />
                    {entry.title}
                  </button>
                ))}
            </div>
          ))}
        </div>
        <div className="tg-body" ref={grid} style={{ height: HOUR * 24 }}>
          <div className="gutter">
            {Array.from({ length: 23 }, (_, hour) => (
              <span key={hour} style={{ top: (hour + 1) * HOUR }}>
                {time(new Date(2024, 0, 1, hour + 1))}
              </span>
            ))}
          </div>
          {days.map((date) => {
            const day = dayKey(date);
            return (
              <div
                key={day}
                className={`col${day === today ? " today" : ""}`}
                data-day={day}
                onClick={(event) =>
                  create(day, minutesAt(event.currentTarget, event.clientY, 30))
                }
                onContextMenu={(event) =>
                  dayMenu(event, day, minutesAt(event.currentTarget, event.clientY, SNAP))
                }
              >
                {daySegments(entries, day).map(
                  ({ item: entry, start: top, end, column, columns, before, after }) => {
                    const active = drag?.key === entry.key && drag;
                    const extra = active && active.mode === "resize" ? active.minutes : 0;
                    const height = Math.max(22, ((end - top + extra) * HOUR) / 60 - 2);
                    const range = `${time(entry.startAt)} – ${time(entry.endAt)}`;
                    return (
                      <div
                        key={entry.key}
                        className={`ev${active ? " drag" : ""}${entry.movable ? "" : " locked"}`}
                        role="button"
                        tabIndex={0}
                        aria-label={`${entry.title}, ${range}`}
                        style={{
                          ...paint(entry.color),
                          top: (top * HOUR) / 60,
                          height,
                          left: `calc(${(column / columns) * 100}% + 2px)`,
                          width: `calc(${100 / columns}% - 4px)`,
                          transform:
                            active && active.mode === "move"
                              ? `translate(${active.shift}px, ${(active.minutes * HOUR) / 60}px)`
                              : undefined,
                        }}
                        onPointerDown={(event) => start(event, entry, day, "move")}
                        onPointerMove={(event) => move(event, day)}
                        onPointerUp={() => drop(entry, day)}
                        onPointerCancel={() => setDrag(null)}
                        onClick={(event) => {
                          event.stopPropagation();
                          // The click that ends a drag doesn't open the event.
                          if (!dragged.current) open(entry);
                          dragged.current = false;
                        }}
                        onKeyDown={(event) => {
                          if (event.key !== "Enter" && event.key !== " ") return;
                          event.preventDefault();
                          open(entry);
                        }}
                        onContextMenu={(event) => entryMenu(event, entry)}
                      >
                        <div className="t">
                          {before && "← "}
                          <Marks entry={entry} />
                          {entry.title}
                          {after && " →"}
                        </div>
                        {height >= 40 && (
                          <div className="s">
                            {range}
                            {entry.location && height >= 58 && ` · ${entry.location}`}
                          </div>
                        )}
                        {entry.movable && !before && !after && (
                          <div
                            className="rz"
                            onPointerDown={(event) => start(event, entry, day, "resize")}
                          />
                        )}
                      </div>
                    );
                  },
                )}
                {day === today && (
                  <div className="now" style={{ top: (minutesOfDay(now) * HOUR) / 60 }} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
