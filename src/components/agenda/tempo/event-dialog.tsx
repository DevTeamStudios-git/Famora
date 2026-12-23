"use client";

import { useState, type FormEvent } from "react";
import { addDays } from "date-fns";
import { CalendarDays, Lock, MapPin, Repeat, StickyNote, Trash2, Users, Video, X } from "lucide-react";
import {
  createAgendaEvent,
  updateAgendaEvent,
  updateRsvp,
} from "@/server/actions/agenda";
import type { AgendaEvent } from "@/server/queries/agenda";
import {
  FREQUENCIES,
  WEEKDAY_CODES,
  atMinutes,
  buildRepeat,
  dayFromKey,
  dayKey,
  lastDay,
  parseRepeat,
  type Repeat as RepeatRule,
} from "@/lib/agenda/tempo";
import { EventDetails } from "@/components/agenda/event-details";
import { attempt } from "./attempt";
import { paint, useTempo } from "./context";
import { Dialog } from "./layers";

export type Draft = {
  event?: AgendaEvent;
  start: Date;
  end: Date;
  allDay: boolean;
};
const FREQUENCY_LABELS = {
  DAILY: { label: "Every day" },
  WEEKLY: { label: "Every week" },
  MONTHLY: { label: "Every month" },
  YEARLY: { label: "Every year" },
};
const REMINDERS: Record<number, { label: string }> = {
  5: { label: "5 minutes before" },
  10: { label: "10 minutes before" },
  15: { label: "15 minutes before" },
  30: { label: "30 minutes before" },
  60: { label: "1 hour before" },
  1440: { label: "1 day before" },
  10080: { label: "1 week before" },
};
const ANSWERS = [
  { id: "YES", label: "Going" },
  { id: "MAYBE", label: "Maybe" },
  { id: "NO", label: "Can't go" },
  { id: "NONE", label: "No answer" },
] as const;

const clock = (date: Date) =>
  `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
const minutesFrom = (value: string) =>
  Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));

export function EventDialog({
  draft,
  onClose,
  onSaved,
  onDelete,
}: {
  draft: Draft;
  onClose: () => void;
  onSaved: () => void;
  onDelete: (event: AgendaEvent) => void;
}) {
  const { canEdit } = useTempo();
  const { event } = draft;
  return event && !canEdit(event) ? (
    <EventCard event={event} onClose={onClose} onSaved={onSaved} onDelete={onDelete} />
  ) : (
    <EventForm draft={draft} onClose={onClose} onSaved={onSaved} onDelete={onDelete} />
  );
}

/** Who is invited, what they said, and this member's own answer. */
function Answers({ event, onSaved }: { event: AgendaEvent; onSaved: () => void }) {
  const { t, memberId } = useTempo();
  const [mine, setMine] = useState(
    event.attendees.find((attendee) => attendee.memberId === memberId)?.rsvp ?? "NONE",
  );
  const [error, setError] = useState("");
  const others = event.attendees.filter((attendee) => attendee.memberId !== memberId);
  return (
    <>
      <div className="fld stack">
        <span className="k">{t("Your answer")}</span>
        <div className="picks">
          {ANSWERS.slice(0, 3).map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className="pick"
              aria-pressed={mine === id}
              onClick={async () => {
                const before = mine;
                setMine(id);
                setError("");
                const result = await attempt(t, () => updateRsvp(event.id, id));
                if (result.ok) return onSaved();
                setMine(before);
                setError(result.error);
              }}
            >
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      {others.length > 0 && (
        <p className="option-help">
          {others
            .map(
              ({ member, rsvp }) =>
                `${member.displayName}: ${t(ANSWERS.find(({ id }) => id === rsvp)!.label)}`,
            )
            .join(" · ")}
        </p>
      )}
      {error && <p className="err" role="alert">{error}</p>}
    </>
  );
}

function EventCard({
  event,
  onClose,
  onSaved,
  onDelete,
}: {
  event: AgendaEvent;
  onClose: () => void;
  onSaved: () => void;
  onDelete: (event: AgendaEvent) => void;
}) {
  const { t, date, time, people, canDelete, calendars } = useTempo();
  const first = date(event.startAt, { dateStyle: "full" });
  const last = date(dayFromKey(lastDay(event)), { dateStyle: "full" });
  const days = first === last ? first : `${first} – ${last}`;
  const name = people.find((person) => person.id === event.createdByMemberId)?.name;
  return (
    <Dialog title={event.title} onClose={onClose}>
      <div className="facts">
        <p>
          <CalendarDays size={16} />
          {days}
          {!event.allDay && `, ${time(event.startAt)} – ${time(event.endAt)}`}
        </p>
        {event.recurrenceRule && (
          <p>
            <Repeat size={16} />
            {t(FREQUENCY_LABELS[parseRepeat(event.recurrenceRule).freq || "DAILY"].label)}
          </p>
        )}
        {event.location && <p><MapPin size={16} />{event.location}</p>}
        {event.videoCallLink && (
          <p>
            <Video size={16} />
            <a href={event.videoCallLink} target="_blank" rel="noreferrer">
              {t("Join the video call")}
            </a>
          </p>
        )}
        {event.description && <p><StickyNote size={16} />{event.description}</p>}
        {event.visibility === "PRIVATE" && <p><Lock size={16} />{t("Only me")}</p>}
        <p>
          <Users size={16} />
          {[calendars.find((c) => c.id === (event.categoryId ?? ""))?.name, name]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <Answers event={event} onSaved={onSaved} />
      <div className="event-options">
        <EventDetails eventId={event.id} canEdit={false} />
      </div>
      <div className="acts" style={{ marginTop: 16 }}>
        {canDelete(event) && (
          <button type="button" className="btn danger" onClick={() => onDelete(event)}>
            <Trash2 size={16} />
            {event.recurrenceRule ? t("Delete entire series") : t("Delete event")}
          </button>
        )}
        <span style={{ flex: 1 }} />
        <button type="button" className="btn" onClick={onClose}>{t("Close")}</button>
      </div>
    </Dialog>
  );
}

function EventForm({
  draft,
  onClose,
  onSaved,
  onDelete,
}: {
  draft: Draft;
  onClose: () => void;
  onSaved: () => void;
  onDelete: (event: AgendaEvent) => void;
}) {
  const { t, date, settings, calendars, people, canDelete } = useTempo();
  const { event } = draft;
  const [form, setForm] = useState(() => {
    // A repeating event is edited as a whole, from its first day.
    const start = event?.seriesStartAt ? new Date(event.seriesStartAt) : draft.start;
    const end = event?.seriesEndAt ? new Date(event.seriesEndAt) : draft.end;
    const allDay = event?.allDay ?? draft.allDay;
    return {
      title: event?.title ?? "",
      calendar:
        event?.categoryId ??
        (event || !calendars.some((c) => c.id === settings.defaultCalendar)
          ? ""
          : settings.defaultCalendar),
      allDay,
      startDay: dayKey(start),
      startTime: allDay ? "09:00" : clock(start),
      endDay: allDay
        ? lastDay({ startAt: start.toISOString(), endAt: end.toISOString(), allDay })
        : dayKey(end),
      endTime: allDay ? "10:00" : clock(end),
      location: event?.location ?? "",
      description: event?.description ?? "",
      link: event?.videoCallLink ?? "",
      visibility: event?.visibility ?? ("FAMILY" as const),
      people: event?.attendees.map((attendee) => attendee.memberId) ?? [],
      reminders: event?.reminders.map((reminder) => reminder.minutesBefore) ?? [],
      repeat: parseRepeat(event?.recurrenceRule),
    };
  });
  const [ending, setEnding] = useState<"never" | "until" | "count">(
    form.repeat.until ? "until" : form.repeat.count ? "count" : "never",
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  const setRepeat = (patch: Partial<RepeatRule>) =>
    set({ repeat: { ...form.repeat, ...patch } });
  const toggle = <T,>(list: T[], item: T) =>
    list.includes(item) ? list.filter((other) => other !== item) : [...list, item];

  /** Keeps the length of the event when its start moves. */
  const moveStart = (startDay: string, startTime: string) => {
    if (!startDay || !startTime) return;
    const before = atMinutes(form.startDay, form.allDay ? 0 : minutesFrom(form.startTime));
    const end = atMinutes(form.endDay, form.allDay ? 0 : minutesFrom(form.endTime));
    const start = atMinutes(startDay, form.allDay ? 0 : minutesFrom(startTime));
    const moved = new Date(start.getTime() + Math.max(0, end.getTime() - before.getTime()));
    set({
      startDay,
      startTime,
      endDay: dayKey(moved),
      endTime: form.allDay ? form.endTime : clock(moved),
    });
  };

  const submit = async (submitted: FormEvent) => {
    submitted.preventDefault();
    const start = atMinutes(form.startDay, form.allDay ? 0 : minutesFrom(form.startTime));
    const end = form.allDay
      ? addDays(dayFromKey(form.endDay), 1)
      : atMinutes(form.endDay, minutesFrom(form.endTime));
    if (!(end > start)) return setError(t("The end must be after the start."));
    const repeat = {
      ...form.repeat,
      until: ending === "until" ? form.repeat.until : "",
      count: ending === "count" ? form.repeat.count : null,
    };
    if (repeat.until && repeat.until < form.startDay)
      return setError(t("The repeat must end after the event starts."));
    const input = {
      version: event?.version,
      title: form.title.trim(),
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      allDay: form.allDay,
      location: form.location.trim() || null,
      description: form.description.trim() || null,
      videoCallLink: form.link.trim() || null,
      visibility: form.visibility,
      categoryId: form.calendar || null,
      recurrenceRule: buildRepeat(repeat),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      attendeeIds: form.people,
      reminders: form.reminders.map((minutesBefore) => ({ minutesBefore })),
    };
    setSaving(true);
    setError("");
    const result = await attempt(t, () =>
      event ? updateAgendaEvent(event.id, input) : createAgendaEvent(input),
    );
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onSaved();
    onClose();
  };

  const reminderLabel = (minutes: number) =>
    REMINDERS[minutes]
      ? t(REMINDERS[minutes].label)
      : t("{count} minutes before", { count: minutes });

  return (
    <Dialog label={event ? t("Edit event") : t("New event")} onClose={onClose}>
      <form onSubmit={submit}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            data-autofocus
            className="ttl"
            aria-label={t("Title")}
            placeholder={t("Add title")}
            value={form.title}
            maxLength={200}
            required
            onChange={(e) => set({ title: e.target.value })}
          />
          <button type="button" className="icon" aria-label={t("Close")} onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {event?.recurrenceRule && (
          <p className="option-help">{t("Changes apply to the entire series.")}</p>
        )}
        <div className="fld">
          <span className="k">{t("Calendar")}</span>
          <div className="picks" role="radiogroup" aria-label={t("Calendar")}>
            {calendars.map((calendar) => (
              <button
                key={calendar.id}
                type="button"
                className="pick"
                role="radio"
                aria-checked={form.calendar === calendar.id}
                style={paint(calendar.color)}
                onClick={() => set({ calendar: calendar.id })}
              >
                <i />{calendar.name}
              </button>
            ))}
          </div>
        </div>
        <label className="fld">
          <span className="k">{t("All day")}</span>
          <input type="checkbox" checked={form.allDay} onChange={(e) => set({ allDay: e.target.checked })} />
        </label>
        <div className="fld">
          <span className="k">{t("Start")}</span>
          <input type="date" aria-label={t("Start date")} value={form.startDay} required onChange={(e) => moveStart(e.target.value, form.startTime)} />
          {!form.allDay && (
            <input type="time" aria-label={t("Start time")} value={form.startTime} required onChange={(e) => moveStart(form.startDay, e.target.value)} />
          )}
        </div>
        <div className="fld">
          <span className="k">{t("End")}</span>
          <input type="date" aria-label={t("End date")} value={form.endDay} min={form.startDay} required onChange={(e) => set({ endDay: e.target.value })} />
          {!form.allDay && (
            <input type="time" aria-label={t("End time")} value={form.endTime} required onChange={(e) => set({ endTime: e.target.value })} />
          )}
        </div>
        <label className="fld">
          <span className="k">{t("Location")}</span>
          <input type="text" value={form.location} maxLength={500} placeholder={t("Add location")} onChange={(e) => set({ location: e.target.value })} />
        </label>
        <label className="fld">
          <span className="k">{t("Notes")}</span>
          <textarea value={form.description} maxLength={5000} placeholder={t("Add notes")} onChange={(e) => set({ description: e.target.value })} />
        </label>
        <fieldset className="event-options" disabled={saving}>
          <legend>{t("Event options")}</legend>
          <div className="fld stack">
            <span className="k">{t("Invite family members")}</span>
            <div className="picks">
              {people.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  className="pick"
                  aria-pressed={form.people.includes(person.id)}
                  style={paint(person.color)}
                  onClick={() => set({ people: toggle(form.people, person.id) })}
                >
                  <i />{person.name}
                </button>
              ))}
            </div>
          </div>
          <label className="fld">
            <span className="k">{t("Repeats")}</span>
            <select
              value={form.repeat.freq}
              onChange={(e) =>
                setRepeat({ freq: e.target.value as RepeatRule["freq"], days: [], rest: [] })
              }
            >
              <option value="">{t("Does not repeat")}</option>
              {FREQUENCIES.map((frequency) => (
                <option key={frequency} value={frequency}>
                  {t(FREQUENCY_LABELS[frequency].label)}
                </option>
              ))}
            </select>
          </label>
          {form.repeat.freq && (
            <>
              <label className="fld">
                <span className="k">{t("Interval")}</span>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={form.repeat.interval}
                  onChange={(e) => setRepeat({ interval: Math.max(1, Number(e.target.value) || 1) })}
                />
              </label>
              {form.repeat.freq === "WEEKLY" && (
                <div className="fld stack">
                  <span className="k">{t("On these days")}</span>
                  <div className="picks">
                    {WEEKDAY_CODES.map((code, index) => (
                      <button
                        key={code}
                        type="button"
                        className="pick"
                        aria-pressed={form.repeat.days.includes(code)}
                        onClick={() => setRepeat({ days: toggle(form.repeat.days, code) })}
                      >
                        {date(new Date(2024, 0, 1 + index), { weekday: "short" })}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="fld">
                <span className="k">{t("Repeat ends")}</span>
                <select
                  aria-label={t("Repeat ends")}
                  value={ending}
                  onChange={(e) => {
                    const next = e.target.value as typeof ending;
                    setEnding(next);
                    if (next === "count" && !form.repeat.count) setRepeat({ count: 10 });
                    if (next === "until" && !form.repeat.until)
                      setRepeat({ until: dayKey(addDays(dayFromKey(form.startDay), 90)) });
                  }}
                >
                  <option value="never">{t("Never")}</option>
                  <option value="until">{t("On a date")}</option>
                  <option value="count">{t("After a number of times")}</option>
                </select>
                {ending === "until" && (
                  <input type="date" aria-label={t("Last day")} value={form.repeat.until} min={form.startDay} required onChange={(e) => setRepeat({ until: e.target.value })} />
                )}
                {ending === "count" && (
                  <input type="number" aria-label={t("Number of times")} min={1} max={999} value={form.repeat.count ?? 1} onChange={(e) => setRepeat({ count: Math.max(1, Number(e.target.value) || 1) })} />
                )}
              </div>
            </>
          )}
          <label className="fld">
            <span className="k">{t("Visibility")}</span>
            <select value={form.visibility} onChange={(e) => set({ visibility: e.target.value as "FAMILY" | "PRIVATE" })}>
              <option value="FAMILY">{t("The whole family")}</option>
              <option value="PRIVATE">{t("Only me and the people I invite")}</option>
            </select>
          </label>
          <label className="fld">
            <span className="k">{t("Video call")}</span>
            <input type="url" value={form.link} placeholder="https://" onChange={(e) => set({ link: e.target.value })} />
          </label>
          <div className="fld stack">
            <span className="k">{t("Reminders")}</span>
            <div className="picks">
              {[...new Set([...Object.keys(REMINDERS).map(Number), ...form.reminders])].sort((a, b) => a - b).map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  className="pick"
                  aria-pressed={form.reminders.includes(minutes)}
                  onClick={() => set({ reminders: toggle(form.reminders, minutes) })}
                >
                  {reminderLabel(minutes)}
                </button>
              ))}
            </div>
          </div>
        </fieldset>
        {error && <p className="err" role="alert">{error}</p>}
        <div className="acts" style={{ marginTop: 14, flexWrap: "wrap" }}>
          {event && canDelete(event) && (
            <button type="button" className="btn danger" disabled={saving} onClick={() => onDelete(event)}>
              <Trash2 size={16} />
              {event.recurrenceRule ? t("Delete entire series") : t("Delete event")}
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button type="button" className="btn ghost" onClick={onClose}>{t("Cancel")}</button>
          <button className="btn primary" disabled={saving}>
            {saving ? t("Saving…") : t("Save event")}
          </button>
        </div>
      </form>
      {event && (
        <div className="event-options">
          <Answers event={event} onSaved={onSaved} />
          <div style={{ marginTop: 16 }}>
            <EventDetails eventId={event.id} canEdit />
          </div>
        </div>
      )}
    </Dialog>
  );
}
