"use client";

// Family Tempo: Tempo's calendar over the shared family agenda. Its calendars
// are the family's event categories and its guests are the family's members.
// Data comes from permission-checked server actions, so private events stay
// private; the buttons hidden here are a courtesy, not the check.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { addDays, startOfDay } from "date-fns";
import {
  Bell,
  BookOpen,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Columns3,
  Command as CommandIcon,
  Copy,
  CopyPlus,
  Eye,
  LayoutGrid,
  List,
  ListTodo,
  Menu,
  NotebookPen,
  Palette,
  Pencil,
  Plus,
  Printer,
  Scissors,
  Search,
  Settings,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import {
  createAgendaEvent,
  deleteAgendaEvent,
  fetchAgendaRange,
  updateAgendaEvent,
} from "@/server/actions/agenda";
import type {
  AgendaEvent,
  AgendaEventCategory,
  AgendaMember,
} from "@/server/queries/agenda";
import { useFamilyChange } from "@/components/core/realtime-sync";
import { scheduleMatches } from "@/lib/agenda/tempo-family";
import {
  TEMPO_VIEWS,
  atMinutes,
  dayFromKey,
  dayKey,
  eventSpan,
  minutesOfDay,
  peopleOf,
  shiftSeries,
  stepView,
  viewDays,
  viewTitle,
  type TempoView,
} from "@/lib/agenda/tempo";
import { useLocale, useT } from "@/lib/i18n/client";
import { AGENDA_TABLES } from "@/lib/realtime/agenda";
import { attempt } from "./attempt";
import {
  TempoProvider,
  paint,
  type Calendar,
  type Entry,
  type Person,
  type TempoContextValue,
  type TempoTask,
  type TempoTasks,
} from "./context";
import { EventDialog, type Draft } from "./event-dialog";
import { CommandPalette, ContextMenu, Dialog, type Command, type MenuItem } from "./layers";
import { PrintDialog, PrintSheet, type PrintJob } from "./print";
import { GlobalSearch } from "./search";
import { Clock, MiniCalendar, Pomodoro, UpNext, chime, notice } from "./sidebar";
import { useInBrowser, useNow, useTempoSettings } from "./store";
import { TimeGrid } from "./time-grid";
import { CalendarsDialog, DataDialog, DateDialog, PlanningDialog, SettingsDialog, TasksDialog } from "./tools";
import { AgendaList, BookView, MonthView, NotebookView, YearView } from "./views";
import "./tempo.css";

const VIEWS: Record<TempoView, { label: string; icon: typeof Eye; key: string }> = {
  day: { label: "Day", icon: Sun, key: "D" },
  week: { label: "Week", icon: Columns3, key: "W" },
  month: { label: "Month", icon: LayoutGrid, key: "M" },
  agenda: { label: "Agenda", icon: List, key: "A" },
  book: { label: "Book", icon: BookOpen, key: "B" },
  year: { label: "Year", icon: CalendarRange, key: "Y" },
  notebook: { label: "Notebook", icon: NotebookPen, key: "O" },
};
const PEOPLE_COLORS = ["#2A7F86", "#C0407A", "#B07A08", "#5C8A3A", "#4285F4", "#8E5BD0", "#C2572B", "#5F6368"];
const TASK_COLOR = "#137333";
const UNDO_MS = 6000;

type Props = {
  familyId: string;
  memberId: string;
  initialEvents: AgendaEvent[];
  categories: AgendaEventCategory[];
  members: AgendaMember[];
  /** Null when this member can't see the family's tasks. */
  tasks: TempoTasks | null;
  permissions: {
    canCreate: boolean;
    canEditOwn: boolean;
    canEditAny: boolean;
    canDeleteOwn: boolean;
    canDeleteAny: boolean;
    canManage: boolean;
  };
};

export function FamilyTempo(props: Props) {
  const t = useT();
  // The server doesn't know the reader's time zone, so it can't draw the days.
  return (
    <section className="tempo" aria-label={t("Family Tempo")}>
      {useInBrowser() && <Shell {...props} />}
    </section>
  );
}

/** The events between two instants, loaded again when `revision` changes. */
function useEvents(start: string, end: string, revision: number, initial: AgendaEvent[]) {
  const [state, setState] = useState({ key: "", events: initial, failed: false });
  const key = `${start} ${end}`;
  useEffect(() => {
    let current = true;
    fetchAgendaRange(start, end)
      .then((events) => current && setState({ key, events, failed: false }))
      .catch(() => current && setState((old) => ({ ...old, key, failed: true })));
    return () => {
      current = false;
    };
  }, [start, end, key, revision]);
  const patch = useCallback(
    (change: (events: AgendaEvent[]) => AgendaEvent[]) =>
      setState((old) => ({ ...old, events: change(old.events) })),
    [],
  );
  return { ...state, loading: state.key !== key, patch };
}

type Panel =
  | { kind: "event"; draft: Draft }
  | { kind: "tasks"; task?: TempoTask }
  | { kind: "date"; title: string; day: string; onPick: (day: string) => void }
  | { kind: "series"; event: AgendaEvent; start: Date; end: Date; rule: string | null }
  | { kind: "delete"; event: AgendaEvent }
  | { kind: "planning" | "data" | "calendars" | "settings" | "print" | "commands" };
type MenuState = { x: number; y: number; sections: MenuItem[][] };

function Shell({
  familyId,
  memberId,
  initialEvents,
  categories,
  members,
  tasks,
  permissions,
}: Props) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const { settings, update } = useTempoSettings(familyId);
  const [view, setView] = useState<TempoView>("week");
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [query, setQuery] = useState("");
  const [sidebar, setSidebar] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [clipboard, setClipboard] = useState<{ event: AgendaEvent; cut: boolean } | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const [printing, setPrinting] = useState<PrintJob | null>(null);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((current) => current + 1), []);
  useFamilyChange(AGENDA_TABLES, reload);

  /* -------------------------------------------------------------- data */
  const days = viewDays(view, anchor, settings.weekStart, settings.showWeekends);
  const first = days[0];
  const last = days[days.length - 1];
  // The year view starts on 1 January; the others get a month around them so
  // that the small calendar can mark its days.
  const from = view === "year" ? first : addDays(first, -14);
  const to = addDays(last, view === "year" ? 1 : 15);
  const main = useEvents(from.toISOString(), to.toISOString(), revision, initialEvents);
  const today = dayFromKey(dayKey(useNow(60_000)));
  const soon = useEvents(
    today.toISOString(),
    addDays(today, 31).toISOString(),
    revision,
    initialEvents,
  );

  const calendars = useMemo<Calendar[]>(
    () => [
      { id: "", name: t("Family"), color: "#4285F4" },
      ...categories.map(({ id, name, color }) => ({
        id,
        name,
        color: /^#[0-9a-f]{6}$/i.test(color) ? color : "#5F6368",
      })),
    ],
    [categories, t],
  );
  const people = useMemo<Person[]>(
    () =>
      members.map((member, index) => ({
        id: member.id,
        name: member.displayName,
        color: PEOPLE_COLORS[index % PEOPLE_COLORS.length],
      })),
    [members],
  );
  const mine = (event: AgendaEvent) => event.createdByMemberId === memberId;
  const allowed = (event: AgendaEvent, any: boolean, own: boolean) =>
    (event.visibility !== "PRIVATE" || mine(event)) && (any || (own && mine(event)));
  const canEdit = (event: AgendaEvent) =>
    allowed(event, permissions.canEditAny, permissions.canEditOwn);
  const canDelete = (event: AgendaEvent) =>
    allowed(event, permissions.canDeleteAny, permissions.canDeleteOwn);
  const colorOf = (event: AgendaEvent) =>
    calendars.find(({ id }) => id === event.categoryId)?.color ?? calendars[0].color;

  /* A deleted event leaves the screen at once but the server only when the
   * chance to undo has passed, because Famora has no trash for events. */
  const [leaving, setLeaving] = useState<string[]>([]);
  const waiting = useRef(new Map<string, { timer: number; send: () => void }>());
  useEffect(() => {
    const pending = waiting.current;
    return () => pending.forEach(({ timer, send }) => {
      window.clearTimeout(timer);
      send();
    });
  }, []);
  const remove = (event: AgendaEvent) => {
    const forget = () => {
      waiting.current.delete(event.id);
      setLeaving((ids) => ids.filter((id) => id !== event.id));
    };
    const send = async () => {
      waiting.current.delete(event.id);
      const result = await attempt(t, () => deleteAgendaEvent(event.id));
      if (result.ok) {
        const without = (events: AgendaEvent[]) => events.filter(({ id }) => id !== event.id);
        main.patch(without);
        soon.patch(without);
      } else setToast({ text: result.error });
      forget();
      reload();
    };
    setPanel(null);
    setLeaving((ids) => [...ids, event.id]);
    waiting.current.set(event.id, {
      timer: window.setTimeout(() => void send(), UNDO_MS),
      send: () => void send(),
    });
    setToast({
      text: t("Event deleted."),
      undo: () => {
        window.clearTimeout(waiting.current.get(event.id)?.timer);
        forget();
      },
    });
  };
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.undo ? UNDO_MS - 200 : 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const toEntries = (events: AgendaEvent[]): Entry[] =>
    events
      .filter(
        (event) =>
          !leaving.includes(event.id) &&
          !settings.hiddenCalendars.includes(event.categoryId ?? "") &&
          peopleOf(event).some((id) => !settings.hiddenPeople.includes(id)),
      )
      .map((event) => ({
        key: event.occurrenceKey ?? event.id,
        title: event.title,
        startAt: event.startAt,
        endAt: event.endAt,
        allDay: event.allDay,
        seriesStartAt: event.seriesStartAt,
        location: event.location,
        color: colorOf(event),
        movable: canEdit(event),
        event,
      }));
  const words = query.trim();
  const taskEntries: Entry[] = !tasks || !settings.showTasks
    ? []
    : tasks.items
        .filter((task) => task.dueAt && task.status !== "COMPLETED")
        .map((task) => {
          const day = startOfDay(new Date(task.dueAt));
          return {
            key: `task:${task.id}`,
            title: `☐ ${task.title}`,
            startAt: day.toISOString(),
            endAt: addDays(day, 1).toISOString(),
            allDay: true,
            location: null,
            color: TASK_COLOR,
            movable: false,
            task,
          };
        });
  const entries = [...toEntries(main.events), ...taskEntries].filter(
    (entry) =>
      (settings.showPast || entry.task || eventSpan(entry).end >= today) &&
      (words.length < 2 ||
        scheduleMatches({ id: "", description: entry.event?.description ?? null, ...entry }, words)),
  );
  const coming = toEntries(soon.events);

  /* ----------------------------------------------------------- changes */
  const inputOf = (event: AgendaEvent, start: Date, end: Date) => ({
    title: event.title,
    description: event.description,
    location: event.location,
    videoCallLink: event.videoCallLink,
    startAt: start.toISOString(),
    endAt: end.toISOString(),
    allDay: event.allDay,
    visibility: event.visibility,
    categoryId: event.categoryId,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    attendeeIds: event.attendees.map((attendee) => attendee.memberId),
    reminders: event.reminders.map(({ minutesBefore }) => ({ minutesBefore })),
  });
  const copyTo = async (event: AgendaEvent, start: Date, text: string) => {
    const { start: begin, end } = eventSpan(event);
    const until = new Date(start.getTime() + end.getTime() - begin.getTime());
    const result = await attempt(t, () => createAgendaEvent(inputOf(event, start, until)));
    setToast({ text: result.ok ? text : result.error });
    reload();
  };
  const change = async (event: AgendaEvent, patch: Partial<AgendaEvent>) => {
    const key = event.occurrenceKey;
    // A series is redrawn from the server: its other days move as well.
    if (!("recurrenceRule" in patch))
      main.patch((events) =>
        events.map((other) => (other.occurrenceKey === key ? { ...other, ...patch } : other)),
      );
    const { startAt, endAt, categoryId, recurrenceRule } = patch;
    const result = await attempt(t, () =>
      updateAgendaEvent(event.id, {
        version: event.version,
        ...(startAt && endAt
          ? { startAt, endAt, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }
          : {}),
        ...("categoryId" in patch ? { categoryId } : {}),
        ...("recurrenceRule" in patch ? { recurrenceRule } : {}),
      }),
    );
    if (!result.ok) {
      main.patch((events) =>
        events.map((other) => (other.occurrenceKey === key ? event : other)),
      );
      setToast({ text: result.error });
    }
    reload();
  };
  const move = (event: AgendaEvent, start: Date, end: Date) => {
    if (event.recurrenceRule) {
      const next = shiftSeries(event, start, end);
      if (next) return setPanel({ kind: "series", event, ...next });
      return setToast({ text: t("Open this event to change when it repeats.") });
    }
    void change(event, { startAt: start.toISOString(), endAt: end.toISOString() });
  };
  const moveToDay = (event: AgendaEvent, day: string) => {
    const { start, end } = eventSpan(event);
    const next = atMinutes(day, minutesOfDay(start));
    move(event, next, new Date(next.getTime() + end.getTime() - start.getTime()));
  };
  const paste = (day: string, minutes: number) => {
    if (!clipboard) return;
    const start = atMinutes(day, clipboard.event.allDay ? 0 : minutes);
    if (!clipboard.cut) return void copyTo(clipboard.event, start, t("Event pasted."));
    const { start: begin, end } = eventSpan(clipboard.event);
    move(clipboard.event, start, new Date(start.getTime() + end.getTime() - begin.getTime()));
    setClipboard(null);
  };

  /* -------------------------------------------------------- navigation */
  const show = (next: TempoView) => {
    setView(next);
    setSidebar(false);
  };
  const goTo = (day: string) => {
    setAnchor(dayFromKey(day));
    show("day");
  };
  const goToday = () => setAnchor(today);
  const step = (by: 1 | -1) => setAnchor(stepView(view, anchor, by));
  const openPanel = (next: Panel) => {
    setSidebar(false);
    setPanel(next);
  };
  const jump = () =>
    openPanel({ kind: "date", title: t("Jump to date"), day: dayKey(anchor), onPick: goTo });
  const create = (day: string, minutes: number, allDay = false) => {
    if (!permissions.canCreate) return;
    const start = atMinutes(day, allDay ? 0 : minutes);
    const end = allDay ? addDays(start, 1) : atMinutes(day, minutes + settings.defaultDuration);
    openPanel({ kind: "event", draft: { start, end, allDay } });
  };
  const createHere = () => create(dayKey(anchor), 9 * 60);
  const openEvent = (event: AgendaEvent) =>
    openPanel({
      kind: "event",
      draft: { event, start: new Date(event.startAt), end: new Date(event.endAt), allDay: event.allDay },
    });
  const open = (entry: Entry) => {
    if (entry.event) openEvent(entry.event);
    else if (entry.task) openPanel({ kind: "tasks", task: entry.task });
  };
  const icon = (Icon: typeof Eye) => <Icon size={16} />;

  const entryMenu = (pointer: MouseEvent, entry: Entry) => {
    pointer.preventDefault();
    pointer.stopPropagation();
    const { event } = entry;
    if (!event) return open(entry);
    const at = { x: pointer.clientX, y: pointer.clientY };
    const editable = canEdit(event);
    const monday = addDays(today, (8 - today.getDay()) % 7 || 7);
    setMenu({
      ...at,
      sections: [
        [
          { label: editable ? t("Edit") : t("Open"), icon: icon(editable ? Pencil : Eye), action: () => open(entry) },
          {
            label: t("Duplicate to the next day"),
            icon: icon(CopyPlus),
            disabled: !permissions.canCreate,
            action: () => void copyTo(event, addDays(eventSpan(event).start, 1), t("Event duplicated.")),
          },
        ],
        [
          {
            label: t("Copy"),
            icon: icon(Copy),
            disabled: !permissions.canCreate,
            action: () => {
              setClipboard({ event, cut: false });
              setToast({ text: t("Event copied. Right-click a day to paste it.") });
            },
          },
          {
            label: t("Cut"),
            icon: icon(Scissors),
            disabled: !editable,
            action: () => {
              setClipboard({ event, cut: true });
              setToast({ text: t("Right-click a day and choose Paste to move the event.") });
            },
          },
        ],
        [
          { label: t("Move to tomorrow"), icon: icon(CalendarDays), disabled: !editable, action: () => moveToDay(event, dayKey(addDays(today, 1))) },
          { label: t("Move to next Monday"), icon: icon(CalendarDays), disabled: !editable, action: () => moveToDay(event, dayKey(monday)) },
          {
            label: t("Move to date…"),
            icon: icon(CalendarDays),
            disabled: !editable,
            action: () =>
              openPanel({
                kind: "date",
                title: t("Move to date…"),
                day: dayKey(event.startAt),
                onPick: (day) => moveToDay(event, day),
              }),
          },
          {
            label: t("Change calendar…"),
            icon: icon(Palette),
            disabled: !editable,
            action: () =>
              setMenu({
                ...at,
                sections: [
                  calendars.map(({ id, name, color }) => ({
                    label: name,
                    icon: <span className="gsearch-dot" style={paint(color)} />,
                    disabled: id === (event.categoryId ?? ""),
                    action: () => void change(event, { categoryId: id || null }),
                  })),
                ],
              }),
          },
        ],
        [
          {
            label: event.recurrenceRule ? t("Delete entire series") : t("Delete event"),
            icon: icon(Trash2),
            danger: true,
            disabled: !canDelete(event),
            action: () => askDelete(event),
          },
        ],
      ],
    });
  };
  const askDelete = (event: AgendaEvent) =>
    event.recurrenceRule ? setPanel({ kind: "delete", event }) : remove(event);
  const dayMenu = (pointer: MouseEvent, day: string, minutes: number) => {
    pointer.preventDefault();
    setMenu({
      x: pointer.clientX,
      y: pointer.clientY,
      sections: [
        [
          { label: t("New event"), icon: icon(Plus), disabled: !permissions.canCreate, action: () => create(day, minutes) },
          { label: t("New all-day event"), icon: icon(CalendarDays), disabled: !permissions.canCreate, action: () => create(day, 0, true) },
          { label: t("Paste"), icon: icon(ClipboardPaste), disabled: !clipboard, action: () => paste(day, minutes) },
        ],
        [
          { label: t("Go to today"), icon: icon(CalendarDays), action: goToday },
          { label: t("Jump to date"), icon: icon(CalendarDays), action: jump },
        ],
        TEMPO_VIEWS.filter((name) => name !== view).map((name) => ({
          label: t(VIEWS[name].label),
          icon: icon(VIEWS[name].icon),
          action: () => show(name),
        })),
      ],
    });
  };

  /* --------------------------------------------------------- reminders */
  const reminded = useRef(new Set<string>());
  const remind = settings.notify ? soon.events : null;
  useEffect(() => {
    if (!remind) return;
    const check = () => {
      const now = Date.now();
      for (const event of remind) {
        if (!peopleOf(event).includes(memberId)) continue;
        for (const { minutesBefore } of event.reminders) {
          const due = Date.parse(event.startAt) - minutesBefore * 60_000;
          const key = `${event.occurrenceKey}:${minutesBefore}`;
          if (now < due || now > due + 90_000 || reminded.current.has(key)) continue;
          reminded.current.add(key);
          chime();
          notice(
            event.title,
            new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
              new Date(event.startAt),
            ),
          );
        }
      }
    };
    check();
    const timer = window.setInterval(check, 30_000);
    return () => window.clearInterval(timer);
  }, [remind, memberId, locale]);

  // On a narrow screen the row of views scrolls: keep the open one in sight.
  useEffect(() => {
    document
      .querySelector(".tempo .view-switcher [aria-pressed=true]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [view]);

  /* ---------------------------------------------------------- keyboard */
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "k") {
        // Tempo's palette, instead of Famora's search, while Tempo is open.
        event.preventDefault();
        event.stopPropagation();
        if (!document.querySelector('[role="dialog"]')) setPanel({ kind: "commands" });
        return;
      }
      const target = event.target as HTMLElement;
      if (
        event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented ||
        target.closest?.("input, textarea, select, [contenteditable]") ||
        document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')
      )
        return;
      const named = TEMPO_VIEWS.find((name) => VIEWS[name].key.toLowerCase() === key);
      if (named) show(named);
      else if (key === "t") goToday();
      else if (key === "c" || key === "n") createHere();
      else if (key === "j" || key === "arrowright") step(1);
      else if (key === "k" || key === "arrowleft") step(-1);
      else if (key === "/") document.getElementById("tempo-search")?.focus();
      else if (key === "escape") setSidebar(false);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swipes = view === "month" || view === "agenda" || view === "year";
  const onSwipeEnd = (event: PointerEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const x = event.clientX - start.x;
    if (Math.abs(x) > 60 && Math.abs(x) > 2 * Math.abs(event.clientY - start.y)) step(x < 0 ? 1 : -1);
  };

  const hour12 = settings.timeFormat === "auto" ? undefined : settings.timeFormat === "12h";
  const context: TempoContextValue = {
    t, locale, familyId, memberId, settings, update, calendars, people,
    canCreate: permissions.canCreate,
    canEdit, canDelete, colorOf, open, create, goTo, entryMenu, dayMenu,
    date: (value, options) => new Intl.DateTimeFormat(locale, options).format(new Date(value)),
    time: (value) =>
      new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", hour12 }).format(new Date(value)),
  };
  const commands: Command[] = [
    ...(permissions.canCreate
      ? [{ label: t("New event"), hint: "C", icon: icon(Plus), action: createHere }]
      : []),
    { label: t("Go to today"), hint: "T", icon: icon(CalendarDays), action: goToday },
    { label: t("Jump to date"), icon: icon(CalendarDays), action: jump },
    { label: t("Search events and days"), hint: "/", icon: icon(Search), action: () => document.getElementById("tempo-search")?.focus() },
    ...TEMPO_VIEWS.map((name) => ({
      label: t(VIEWS[name].label),
      hint: VIEWS[name].key,
      icon: icon(VIEWS[name].icon),
      action: () => show(name),
    })),
    { label: t("Find a time and insights"), icon: icon(Search), action: () => setPanel({ kind: "planning" }) },
    ...(tasks ? [{ label: t("Family tasks"), icon: icon(ListTodo), action: () => setPanel({ kind: "tasks" }) }] : []),
    { label: t("Import and export"), icon: icon(ClipboardPaste), action: () => setPanel({ kind: "data" }) },
    { label: t("Print"), icon: icon(Printer), action: () => setPanel({ kind: "print" }) },
    { label: t("Tempo settings"), icon: icon(Settings), action: () => setPanel({ kind: "settings" }) },
  ];
  const flip = (list: string[], id: string) =>
    list.includes(id) ? list.filter((other) => other !== id) : [...list, id];
  const close = () => setPanel(null);
  const donePrinting = useCallback(() => setPrinting(null), []);

  return (
    <TempoProvider value={context}>
      <div className="app" data-density={settings.density ?? document.documentElement.dataset.density}>
        <header className="top">
          <button type="button" className="icon menu-btn" aria-label={t("Tempo menu")} aria-expanded={sidebar} onClick={() => setSidebar(!sidebar)}>
            <Menu size={20} />
          </button>
          <div className="brand"><span className="mark" />{t("Tempo")}</div>
          <button type="button" className="btn today-btn" onClick={goToday}>{t("Today")}</button>
          <button type="button" className="btn m-today" onClick={goToday}>{t("Today")}</button>
          <div className="nav" style={{ display: "flex" }}>
            <button type="button" className="icon" aria-label={t("Previous")} onClick={() => step(-1)}><ChevronLeft size={20} /></button>
            <button type="button" className="icon" aria-label={t("Next")} onClick={() => step(1)}><ChevronRight size={20} /></button>
          </div>
          <h1 style={{ margin: 0, minWidth: 0, display: "contents" }}>
            <button type="button" className="title" title={t("Jump to date")} aria-live="polite" onClick={jump}>
              {viewTitle(view, anchor, settings.weekStart, locale)}
            </button>
          </h1>
          <div className="top-spacer" style={{ flex: 1 }} />
          <GlobalSearch value={query} revision={revision} onChange={setQuery} onPick={(event) => { setAnchor(startOfDay(new Date(event.startAt))); openEvent(event); }} />
          <Link href="/notifications" className="icon notification-trigger" aria-label={t("Notifications")} title={t("Notifications")}>
            <Bell size={19} />
          </Link>
          <button type="button" className="icon command-trigger" aria-label={t("Command palette")} title={`${t("Command palette")} (Ctrl+K)`} onClick={() => setPanel({ kind: "commands" })}>
            <CommandIcon size={18} />
          </button>
          <div className="seg view-switcher" role="group" aria-label={t("Tempo views")}>
            {TEMPO_VIEWS.map((name) => {
              const { label, icon: Icon, key } = VIEWS[name];
              return (
                <button key={name} type="button" aria-pressed={view === name} title={`${t(label)} (${key})`} onClick={() => show(name)}>
                  <Icon size={14} />{t(label)}
                </button>
              );
            })}
          </div>
          <button type="button" className="icon print-trigger" aria-label={t("Print")} title={t("Print")} onClick={() => setPanel({ kind: "print" })}><Printer size={19} /></button>
          <button type="button" className="icon theme-trigger" aria-label={t("Toggle theme")} title={t("Toggle theme")} onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}><Sun size={19} /></button>
          <button type="button" className="icon settings-trigger" aria-label={t("Tempo settings")} title={t("Tempo settings")} onClick={() => setPanel({ kind: "settings" })}><Settings size={19} /></button>
        </header>

        <div className="body">
          <aside className={`side${sidebar ? " open" : ""}`} aria-label={t("Tempo menu")}>
            <button type="button" className="side-dismiss btn" onClick={() => setSidebar(false)}><X size={16} />{t("Close")}</button>
            {permissions.canCreate && (
              <button type="button" className="create" onClick={createHere}><Plus size={20} />{t("Create")}</button>
            )}
            <Clock />
            <MiniCalendar
              key={dayKey(anchor).slice(0, 7)}
              anchor={anchor}
              range={[dayKey(first), dayKey(last)]}
              entries={entries}
              onPick={(day) => {
                setAnchor(dayFromKey(day));
                setSidebar(false);
              }}
            />
            <UpNext entries={coming} />
            <Pomodoro />
            <button type="button" className="calrow" onClick={() => openPanel({ kind: "planning" })}>{icon(Search)}<span>{t("Find a time and insights")}</span></button>
            {tasks && (
              <>
                <button type="button" className="calrow" onClick={() => openPanel({ kind: "tasks" })}>{icon(ListTodo)}<span>{t("Family tasks")}</span></button>
                <button type="button" className="calrow" aria-pressed={settings.showTasks} style={paint(TASK_COLOR)} onClick={() => update({ showTasks: !settings.showTasks })}>
                  <span className="cb" /><span>{t("Show tasks on calendar")}</span>
                </button>
              </>
            )}
            <button type="button" className="calrow" onClick={() => openPanel({ kind: "data" })}>{icon(ClipboardPaste)}<span>{t("Import and export")}</span></button>
            <button type="button" className="calrow" onClick={() => openPanel({ kind: "print" })}>{icon(Printer)}<span>{t("Print")}</span></button>
            <button type="button" className="calrow" onClick={() => openPanel({ kind: "settings" })}>{icon(Settings)}<span>{t("Tempo settings")}</span></button>
            <div className="side-h">
              <h2>{t("Family calendars")}</h2>
              {permissions.canManage && (
                <button type="button" className="btn ghost" onClick={() => openPanel({ kind: "calendars" })}>{t("Manage")}</button>
              )}
            </div>
            {calendars.map(({ id, name, color }) => (
              <button key={id} type="button" className="calrow" aria-pressed={!settings.hiddenCalendars.includes(id)} style={paint(color)} onClick={() => update({ hiddenCalendars: flip(settings.hiddenCalendars, id) })}>
                <span className="cb" /><span>{name}</span>
              </button>
            ))}
            <h2>{t("Family members")}</h2>
            {people.map(({ id, name, color }) => (
              <button key={id} type="button" className="calrow" aria-pressed={!settings.hiddenPeople.includes(id)} style={paint(color)} onClick={() => update({ hiddenPeople: flip(settings.hiddenPeople, id) })}>
                <span className="cb round" /><span>{name}</span>
              </button>
            ))}
          </aside>
          <div className={`backdrop${sidebar ? " open" : ""}`} onClick={() => setSidebar(false)} />

          <div
            className="main"
            onPointerDown={(event) => {
              swipe.current = swipes && event.pointerType === "touch" ? { x: event.clientX, y: event.clientY } : null;
            }}
            onPointerUp={onSwipeEnd}
            onPointerCancel={onSwipeEnd}
          >
            {view === "month" ? (
              <MonthView anchor={anchor} entries={entries} />
            ) : view === "agenda" ? (
              <AgendaList days={days} entries={entries} />
            ) : view === "year" ? (
              <YearView anchor={anchor} entries={entries} />
            ) : view === "book" ? (
              <BookView days={days} entries={entries} onStep={step} onToday={goToday} />
            ) : view === "notebook" ? (
              <NotebookView key={dayKey(anchor)} days={days} anchor={anchor} entries={entries} />
            ) : (
              <TimeGrid days={days} entries={entries} onMove={(entry, start, end) => entry.event && move(entry.event, start, end)} />
            )}
            {main.loading && <div className="loading" role="status">{t("Loading…")}</div>}
            {!main.loading && main.failed && (
              <div className="loading" role="alert">{t("Could not load Family Tempo events.")}</div>
            )}
          </div>
        </div>
        {permissions.canCreate && (
          <button type="button" className="fab" aria-label={t("New event")} onClick={createHere}><Plus size={24} /></button>
        )}
        {toast && (
          <div className="toast" role="status">
            <span>{toast.text}</span>
            {toast.undo && (
              <button type="button" onClick={() => { toast.undo?.(); setToast(null); }}>{t("Undo")}</button>
            )}
          </div>
        )}
      </div>

      {panel?.kind === "event" && (
        <EventDialog
          draft={panel.draft}
          onClose={close}
          onSaved={() => {
            reload();
            router.refresh();
          }}
          onDelete={askDelete}
        />
      )}
      {panel?.kind === "tasks" && tasks && <TasksDialog tasks={tasks} editing={panel.task} onClose={close} />}
      {panel?.kind === "planning" && (
        <PlanningDialog
          onClose={close}
          onCreate={(start, end) => setPanel({ kind: "event", draft: { start, end, allDay: false } })}
        />
      )}
      {panel?.kind === "data" && <DataDialog onClose={close} onImported={reload} />}
      {panel?.kind === "calendars" && <CalendarsDialog onClose={close} onChanged={reload} />}
      {panel?.kind === "settings" && <SettingsDialog onClose={close} />}
      {panel?.kind === "print" && <PrintDialog anchor={anchor} onClose={close} onPrint={setPrinting} />}
      {panel?.kind === "date" && <DateDialog title={panel.title} day={panel.day} onPick={panel.onPick} onClose={close} />}
      {panel?.kind === "commands" && <CommandPalette commands={commands} onClose={close} />}
      {panel?.kind === "series" && (
        <Ask
          title={t("Move the entire series?")}
          text={t("This event repeats. Every repeat moves with it.")}
          confirm={t("Move series")}
          onClose={close}
          onConfirm={() =>
            void change(panel.event, {
              startAt: panel.start.toISOString(),
              endAt: panel.end.toISOString(),
              recurrenceRule: panel.rule,
            })
          }
        />
      )}
      {panel?.kind === "delete" && (
        <Ask
          title={t("Delete entire series")}
          text={t("This event repeats. Every repeat will be deleted.")}
          confirm={t("Confirm delete")}
          onClose={close}
          onConfirm={() => remove(panel.event)}
        />
      )}
      {menu && <ContextMenu key={menu.sections.length} {...menu} onClose={() => setMenu(null)} />}
      {printing && <PrintSheet job={printing} onDone={donePrinting} />}
    </TempoProvider>
  );
}

function Ask({
  title,
  text,
  confirm,
  onConfirm,
  onClose,
}: {
  title: string;
  text: string;
  confirm: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{text}</p>
      <div className="acts" style={{ marginTop: 16 }}>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn ghost" onClick={onClose}>{t("Cancel")}</button>
        <button
          type="button"
          className="btn primary"
          data-autofocus
          onClick={() => {
            onClose();
            onConfirm();
          }}
        >
          {confirm}
        </button>
      </div>
    </Dialog>
  );
}
