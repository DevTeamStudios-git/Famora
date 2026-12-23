"use client";

// Tempo's tools: finding a time, tasks, moving calendars in and out,
// managing calendars, settings and jumping to a date.
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { addDays, addMonths } from "date-fns";
import { useTheme } from "next-themes";
import { Download, Pencil, Trash2 } from "lucide-react";
import {
  createAgendaEvent,
  createEventCategory,
  deleteEventCategory,
  fetchAgendaRange,
  updateEventCategory,
} from "@/server/actions/agenda";
import { deleteWorkspaceItem, saveWorkspaceItem } from "@/server/actions/workspace";
import type { AgendaEvent } from "@/server/queries/agenda";
import { exportSchedule } from "@/lib/agenda/tempo-family";
import {
  MAX_FILE,
  parseCsv,
  parseIcs,
  type ImportProblem,
  type ImportResult,
} from "@/lib/agenda/calendar-file";
import { dayFromKey, dayKey, freeTimes, hoursBy, peopleOf } from "@/lib/agenda/tempo";
import { attempt } from "./attempt";
import { paint, useTempo, type Calendar, type TempoTask, type TempoTasks } from "./context";
import { Dialog } from "./layers";

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const minutesFrom = (value: string) =>
  Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));

function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="fld stack">
      <span className="k">{label}</span>
      <div className="picks" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            className="pick"
            role="radio"
            aria-checked={value === option.id}
            onClick={() => onChange(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- find a time */

export function PlanningDialog({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (start: Date, end: Date, people: string[]) => void;
}) {
  const { t, people, settings, update, time, locale } = useTempo();
  const [day, setDay] = useState(() => dayKey(new Date()));
  const [duration, setDuration] = useState(30);
  const [chosen, setChosen] = useState(() => people.map((person) => person.id));
  const [week, setWeek] = useState<{ day: string; events: AgendaEvent[] } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let current = true;
    const from = dayFromKey(day);
    fetchAgendaRange(from.toISOString(), addDays(from, 7).toISOString())
      .then((events) => {
        if (!current) return;
        setWeek({ day, events });
        setError(false);
      })
      .catch(() => current && setError(true));
    return () => {
      current = false;
    };
  }, [day]);

  const ready = week?.day === day;
  const slots = ready
    ? freeTimes(week.events, {
        day,
        from: settings.workFrom,
        to: settings.workTo,
        duration,
        people: chosen,
      })
    : [];
  const from = dayFromKey(day);
  const hours = ready ? hoursBy(week.events, from, addDays(from, 7), peopleOf) : new Map();
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return (
    <Dialog title={t("Find a time and insights")} className="dlg wide" onClose={onClose}>
      <p className="option-help">
        {t("Free times when nobody you choose is busy. Private events you can't see are not counted.")}
      </p>
      <label className="fld">
        <span className="k">{t("Date")}</span>
        <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
      </label>
      <div className="fld">
        <span className="k">{t("Between")}</span>
        <input type="time" aria-label={t("Earliest time")} value={clock(settings.workFrom)} onChange={(e) => e.target.value && update({ workFrom: minutesFrom(e.target.value) })} />
        <input type="time" aria-label={t("Latest time")} value={clock(settings.workTo)} onChange={(e) => e.target.value && update({ workTo: minutesFrom(e.target.value) })} />
      </div>
      <label className="fld">
        <span className="k">{t("Duration")}</span>
        <select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
          {[15, 30, 45, 60, 90, 120].map((minutes) => (
            <option key={minutes} value={minutes}>{t("{count} min", { count: minutes })}</option>
          ))}
        </select>
      </label>
      <div className="fld stack">
        <span className="k">{t("People")}</span>
        <div className="picks">
          {people.map((person) => (
            <button
              key={person.id}
              type="button"
              className="pick"
              style={paint(person.color)}
              aria-pressed={chosen.includes(person.id)}
              onClick={() =>
                setChosen(
                  chosen.includes(person.id)
                    ? chosen.filter((id) => id !== person.id)
                    : [...chosen, person.id],
                )
              }
            >
              <i />{person.name}
            </button>
          ))}
        </div>
      </div>
      <h3>{t("Available times")}</h3>
      {error && <p className="err" role="alert">{t("Could not load Family Tempo events.")}</p>}
      {!ready && !error && <p role="status">{t("Loading…")}</p>}
      {ready && !slots.length && <p>{t("No free time in these hours.")}</p>}
      <div className="slot-list">
        {slots.map((slot) => (
          <button
            key={slot.start.toISOString()}
            type="button"
            className="btn"
            onClick={() => {
              onClose();
              onCreate(slot.start, slot.end, chosen);
            }}
          >
            {time(slot.start)}
          </button>
        ))}
      </div>
      <h3>{t("Time planned in the next 7 days")}</h3>
      {people.map((person) => (
        <p key={person.id} style={{ margin: "4px 0" }}>
          {person.name}: <b>{t("{count} h", { count: number.format(hours.get(person.id) ?? 0) })}</b>
        </p>
      ))}
    </Dialog>
  );
}

/* ---------------------------------------------------------------- tasks */

const PRIORITIES = {
  LOW: { label: "Low" },
  MEDIUM: { label: "Medium" },
  HIGH: { label: "High" },
  URGENT: { label: "Urgent" },
};
const NEW_TASK: TempoTask = {
  id: "",
  title: "",
  description: "",
  status: "TODO",
  priority: "MEDIUM",
  dueAt: "",
  assigneeId: "",
};

export function TasksDialog({
  tasks,
  editing,
  onClose,
}: {
  tasks: TempoTasks;
  editing?: TempoTask;
  onClose: () => void;
}) {
  const { t, date } = useTempo();
  const router = useRouter();
  const [form, setForm] = useState(editing ?? NEW_TASK);
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (action: () => Promise<{ error?: string }>) => {
    setBusy(true);
    setError("");
    const problem = await action()
      .then((result) => result.error && t(result.error))
      .catch(() => t("Something went wrong. Check your connection and try again."));
    setBusy(false);
    if (problem) setError(problem);
    else router.refresh();
    return !problem;
  };
  const save = (task: TempoTask) =>
    run(() => {
      const data = new FormData();
      data.set("title", task.title.trim());
      data.set("description", task.description);
      data.set("status", task.status);
      data.set("priority", task.priority);
      data.set("dueAt", task.dueAt);
      // Only members who may assign tasks can send this.
      if (tasks.members.length) data.set("assigneeId", task.assigneeId);
      return saveWorkspaceItem("tasks", task.id || null, data);
    });
  const canSave = form.id ? tasks.canEdit : tasks.canCreate;
  const shown = tasks.items.filter((task) => showDone || task.status !== "COMPLETED");
  return (
    <Dialog title={t("Family tasks")} className="dlg wide" onClose={onClose}>
      {canSave && (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (await save(form)) setForm(NEW_TASK);
          }}
        >
          <label className="fld">
            <span className="k">{t("Title")}</span>
            <input type="text" required maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="fld">
            <span className="k">{t("Notes")}</span>
            <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <label className="fld">
            <span className="k">{t("Due date")}</span>
            <input
              type="date"
              value={form.dueAt ? dayKey(form.dueAt) : ""}
              onChange={(e) =>
                setForm({
                  ...form,
                  // Noon, so the day stays the same for family in other time zones.
                  dueAt: e.target.value
                    ? new Date(dayFromKey(e.target.value).setHours(12)).toISOString()
                    : "",
                })
              }
            />
          </label>
          <label className="fld">
            <span className="k">{t("Priority")}</span>
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
              {Object.entries(PRIORITIES).map(([id, { label }]) => (
                <option key={id} value={id}>{t(label)}</option>
              ))}
            </select>
          </label>
          {tasks.members.length > 0 && (
            <label className="fld">
              <span className="k">{t("Assigned to")}</span>
              <select value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}>
                <option value="">{t("Nobody yet")}</option>
                {tasks.members.map((member) => (
                  <option key={member.id} value={member.id}>{member.name}</option>
                ))}
              </select>
            </label>
          )}
          <div className="acts" style={{ marginTop: 12 }}>
            <button className="btn primary" disabled={busy}>
              {form.id ? t("Save task") : t("Add task")}
            </button>
            {form.id && (
              <button type="button" className="btn ghost" onClick={() => setForm(NEW_TASK)}>
                {t("Cancel")}
              </button>
            )}
          </div>
        </form>
      )}
      {error && <p className="err" role="alert">{error}</p>}
      <label className="fld">
        <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
        {t("Show completed tasks")}
      </label>
      <div className="data-list">
        {!shown.length && <p>{t("No tasks to show.")}</p>}
        {shown.map((task) => {
          const done = task.status === "COMPLETED";
          return (
            <div key={task.id} className="trash-row">
              <input
                type="checkbox"
                aria-label={t("Complete {name}", { name: task.title })}
                checked={done}
                disabled={busy || !tasks.canEdit}
                onChange={() => void save({ ...task, status: done ? "TODO" : "COMPLETED" })}
              />
              <span>
                <b style={done ? { textDecoration: "line-through" } : undefined}>{task.title}</b>
                {task.dueAt && <small>{date(task.dueAt, { dateStyle: "medium" })}</small>}
              </span>
              {tasks.canEdit && (
                <button type="button" className="icon" aria-label={t("Edit {name}", { name: task.title })} onClick={() => setForm(task)}>
                  <Pencil size={16} />
                </button>
              )}
              {tasks.canDelete && (
                <Confirm
                  label={t("Delete {name}", { name: task.title })}
                  disabled={busy}
                  onConfirm={() => void run(() => deleteWorkspaceItem("tasks", task.id))}
                />
              )}
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}

/** A delete button that asks once more. */
function Confirm({ label, disabled, onConfirm }: { label: string; disabled: boolean; onConfirm: () => void }) {
  const { t } = useTempo();
  const [asked, setAsked] = useState(false);
  return asked ? (
    <button type="button" className="btn danger" disabled={disabled} onBlur={() => setAsked(false)} onClick={onConfirm} autoFocus>
      {t("Confirm delete")}
    </button>
  ) : (
    <button type="button" className="icon" aria-label={label} disabled={disabled} onClick={() => setAsked(true)}>
      <Trash2 size={16} />
    </button>
  );
}

/* ------------------------------------------------------ import and export */

const PROBLEMS: Record<ImportProblem, { label: string }> = {
  row: { label: "Rows skipped because a title, date or time is missing: {count}" },
  untitled: { label: "Events skipped because they have no title: {count}" },
  date: { label: "Events skipped because their date can't be read: {count}" },
  repeat: { label: "Repeats that Famora doesn't support, imported once: {count}" },
  exception: { label: "Repeating events whose skipped days will show again: {count}" },
  guests: { label: "Events whose guests were not invited: {count}" },
  alarms: { label: "Alarms that were not imported: {count}" },
};

export function DataDialog({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const { t, date, calendars, canCreate } = useTempo();
  const [from, setFrom] = useState(() => dayKey(new Date()));
  const [to, setTo] = useState(() => dayKey(addMonths(new Date(), 3)));
  const [found, setFound] = useState<ImportResult | null>(null);
  const [calendar, setCalendar] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const download = async () => {
    setBusy(true);
    setError("");
    try {
      const events = await fetchAgendaRange(
        dayFromKey(from).toISOString(),
        addDays(dayFromKey(to), 1).toISOString(),
      );
      const url = URL.createObjectURL(
        new Blob([exportSchedule(events)], { type: "text/calendar;charset=utf-8" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "family-tempo.ics";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError(t("Choose dates less than a year apart and try again."));
    }
    setBusy(false);
  };
  const read = async (file: File) => {
    setError("");
    setMessage("");
    setFound(null);
    const csv = /\.csv$/i.test(file.name);
    if (file.size > MAX_FILE) return setError(t("Choose a calendar file under 5 MB."));
    try {
      const text = await file.text();
      const result = csv ? parseCsv(text) : parseIcs(text);
      if (result.events.length) setFound(result);
      else setError(t("No events were found in this file."));
    } catch {
      setError(
        csv
          ? t("The CSV file needs Subject and Start Date columns.")
          : t("This calendar file could not be read."),
      );
    }
  };
  const load = async () => {
    if (!found) return;
    setBusy(true);
    setError("");
    const left = [...found.events];
    let problem = "";
    // One at a time, stopping at the first that fails, so none is added twice.
    while (left.length && !problem) {
      const { isPrivate, ...event } = left[0];
      const result = await attempt(t, () =>
        createAgendaEvent({
          ...event,
          visibility: isPrivate ? "PRIVATE" : "FAMILY",
          categoryId: calendar || null,
        }),
      );
      if (result.ok) left.shift();
      else problem = result.error;
    }
    setBusy(false);
    setMessage(t(found.events.length - left.length === 1 ? "1 event imported." : "{count} events imported.", { count: found.events.length - left.length }));
    setFound(left.length ? { ...found, events: left } : null);
    if (problem) setError(`${left[0].title}: ${problem}`);
    onImported();
  };
  return (
    <Dialog title={t("Import and export")} className="dlg wide" onClose={onClose}>
      <h3>{t("Export")}</h3>
      <p className="option-help">{t("Download the events you can see as a calendar file.")}</p>
      <div className="fld">
        <span className="k">{t("Dates")}</span>
        <input type="date" aria-label={t("Start date")} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        <input type="date" aria-label={t("End date")} value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
      </div>
      <button type="button" className="btn" style={{ marginTop: 12 }} disabled={busy} onClick={download}>
        <Download size={16} />{t("Download calendar file")}
      </button>
      {canCreate && (
        <>
          <h3>{t("Import")}</h3>
          <p className="option-help">
            {t("Choose a calendar file (.ics or .csv) from Google Calendar, Apple Calendar, Outlook or Tempo. You will see the events before they are added.")}
          </p>
          <input
            type="file"
            aria-label={t("Calendar file")}
            accept=".ics,.csv,text/calendar,text/csv"
            disabled={busy}
            onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])}
          />
          {found && (
            <>
              <label className="fld">
                <span className="k">{t("Calendar")}</span>
                <select value={calendar} onChange={(e) => setCalendar(e.target.value)}>
                  {calendars.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
              {Object.entries(found.problems).map(([problem, count]) => (
                <p key={problem} className="option-help">
                  {t(PROBLEMS[problem as ImportProblem].label, { count })}
                </p>
              ))}
              <div className="data-list">
                {found.events.slice(0, 50).map((event, index) => (
                  <p key={index} style={{ margin: "4px 0" }}>
                    <b>{event.title}</b> · {date(event.startAt, { dateStyle: "medium" })}
                  </p>
                ))}
                {found.events.length > 50 && <p>{t("+{count} more", { count: found.events.length - 50 })}</p>}
              </div>
              <button type="button" className="btn primary" disabled={busy} onClick={load}>
                {busy ? t("Importing…") : t(found.events.length === 1 ? "Import 1 event" : "Import {count} events", { count: found.events.length })}
              </button>
            </>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p className="err" role="alert">{error}</p>}
    </Dialog>
  );
}

/* ------------------------------------------------------------ calendars */

const NEW_CALENDAR: Calendar = { id: "", name: "", color: "#4285F4" };
export function CalendarsDialog({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const { t, calendars } = useTempo();
  const router = useRouter();
  const [form, setForm] = useState(NEW_CALENDAR);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (action: Parameters<typeof attempt>[1]) => {
    setBusy(true);
    setError("");
    const result = await attempt(t, action);
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setForm(NEW_CALENDAR);
    router.refresh();
    onChanged();
  };
  return (
    <Dialog title={t("Family calendars")} className="dlg wide" onClose={onClose}>
      <p className="option-help">
        {t("Everyone in the family sees these calendars. A calendar can be deleted once it has no events.")}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const { id, name, color } = form;
          void run(() =>
            id ? updateEventCategory(id, name.trim(), color) : createEventCategory(name.trim(), color),
          );
        }}
      >
        <div className="fld">
          <input type="text" aria-label={t("Calendar name")} placeholder={t("Calendar name")} required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input type="color" aria-label={t("Color")} style={{ flex: "none" }} value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
        </div>
        <div className="acts" style={{ marginTop: 12 }}>
          <button className="btn primary" disabled={busy}>{form.id ? t("Save changes") : t("Add calendar")}</button>
          {form.id && (
            <button type="button" className="btn ghost" onClick={() => setForm(NEW_CALENDAR)}>{t("Cancel")}</button>
          )}
        </div>
      </form>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="data-list">
        {calendars.filter(({ id }) => id).map((calendar) => (
          <div key={calendar.id} className="trash-row" style={paint(calendar.color)}>
            <i className="gsearch-dot" />
            <span>{calendar.name}</span>
            <button type="button" className="icon" aria-label={t("Edit {name}", { name: calendar.name })} onClick={() => setForm(calendar)}>
              <Pencil size={16} />
            </button>
            <Confirm
              label={t("Delete {name}", { name: calendar.name })}
              disabled={busy}
              onConfirm={() => void run(() => deleteEventCategory(calendar.id))}
            />
          </div>
        ))}
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------- settings */

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { t, settings, update, calendars } = useTempo();
  const { theme, setTheme } = useTheme();
  const [denied, setDenied] = useState(false);
  const check = (label: string, checked: boolean, onChange: (checked: boolean) => void): ReactNode => (
    <label className="fld">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
  return (
    <Dialog title={t("Tempo settings")} className="dlg wide" onClose={onClose}>
      <p className="option-help">{t("These choices are saved on this device.")}</p>
      <h3>{t("Appearance")}</h3>
      <Choices
        label={t("Theme")}
        value={theme ?? "system"}
        onChange={setTheme}
        options={[
          { id: "light", label: t("Light") },
          { id: "dark", label: t("Dark") },
          { id: "system", label: t("System") },
        ]}
      />
      <Choices
        label={t("Density")}
        value={settings.density ?? "comfortable"}
        onChange={(density) => update({ density })}
        options={[
          { id: "comfortable", label: t("Comfortable") },
          { id: "compact", label: t("Compact") },
        ]}
      />
      <h3>{t("Calendar")}</h3>
      <Choices
        label={t("Week starts on")}
        value={settings.weekStart}
        onChange={(weekStart) => update({ weekStart })}
        options={[
          { id: "monday", label: t("Monday") },
          { id: "sunday", label: t("Sunday") },
        ]}
      />
      <Choices
        label={t("Time format")}
        value={settings.timeFormat}
        onChange={(timeFormat) => update({ timeFormat })}
        options={[
          { id: "auto", label: t("Automatic") },
          { id: "12h", label: t("12 hours") },
          { id: "24h", label: t("24 hours") },
        ]}
      />
      <label className="fld stack">
        <span className="k">{t("Calendar for new events")}</span>
        <select value={settings.defaultCalendar} onChange={(e) => update({ defaultCalendar: e.target.value })}>
          {calendars.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <label className="fld stack">
        <span className="k">{t("Length of new events")}</span>
        <select value={settings.defaultDuration} onChange={(e) => update({ defaultDuration: Number(e.target.value) })}>
          {[15, 30, 45, 60, 90, 120].map((minutes) => (
            <option key={minutes} value={minutes}>{t("{count} min", { count: minutes })}</option>
          ))}
        </select>
      </label>
      {check(t("Show weekends"), settings.showWeekends, (showWeekends) => update({ showWeekends }))}
      {check(t("Show past events"), settings.showPast, (showPast) => update({ showPast }))}
      <h3>{t("Notifications")}</h3>
      {check(t("Show event reminders while Tempo is open"), settings.notify, async (notify) => {
        const allowed =
          !notify ||
          ("Notification" in window && (await Notification.requestPermission()) === "granted");
        setDenied(!allowed);
        update({ notify: notify && allowed });
      })}
      {denied && <p className="err" role="alert">{t("Your browser is blocking notifications for Famora.")}</p>}
      <p className="option-help">
        <Link href="/settings" style={{ textDecoration: "underline" }}>{t("Open Famora settings")}</Link>
      </p>
    </Dialog>
  );
}

export function DateDialog({
  title,
  day,
  onPick,
  onClose,
}: {
  title: string;
  day: string;
  onPick: (day: string) => void;
  onClose: () => void;
}) {
  const { t } = useTempo();
  const [value, setValue] = useState(day);
  const pick = (picked: string) => {
    onClose();
    onPick(picked);
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          pick(value);
        }}
      >
        <div className="fld">
          <input data-autofocus type="date" aria-label={t("Date")} required value={value} onChange={(e) => setValue(e.target.value)} />
        </div>
        <div className="acts" style={{ marginTop: 14 }}>
          <button type="button" className="btn ghost" onClick={() => pick(dayKey(new Date()))}>{t("Today")}</button>
          <span style={{ flex: 1 }} />
          <button className="btn primary">{t("Go")}</button>
        </div>
      </form>
    </Dialog>
  );
}
