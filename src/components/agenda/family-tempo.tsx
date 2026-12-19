"use client";

// Family Tempo — a Tempo-style workspace over the shared Famora family
// calendar. Data always comes from permission-checked server actions
// (fetchAgendaRange / createAgendaEvent / deleteAgendaEvent), so private
// events stay private; live updates arrive through RealtimeSync.

import * as React from "react";
import {
  addDays,
  addMonths,
  addWeeks,
  differenceInMinutes,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import {
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  Lock,
  MapPin,
  Plus,
  Sun,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  createAgendaEvent,
  deleteAgendaEvent,
  fetchAgendaRange,
} from "@/server/actions/agenda";
import type { AgendaEvent, AgendaMember } from "@/server/queries/agenda";
import { entriesForDay } from "@/lib/agenda/tempo-family";
import { blockStyle, packIntervals } from "@/lib/agenda/layout";
import { AGENDA_TABLES } from "@/lib/realtime/agenda";
import { useFamilyChange } from "@/components/core/realtime-sync";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n/client";

type View = "day" | "week" | "month" | "agenda";
const VIEWS: { id: View; label: string; icon: typeof CalendarDays }[] = [
  { id: "day", label: "Today", icon: Sun },
  { id: "week", label: "Week", icon: CalendarDays },
  { id: "month", label: "Month", icon: LayoutGrid },
  { id: "agenda", label: "Agenda", icon: List },
];
const HOUR = 52;
const PALETTE = ["#818cf8", "#a78bfa", "#2dd4bf", "#f472b6", "#fbbf24", "#38bdf8", "#4ade80", "#fb7185"];

function rangeFor(view: View, date: Date) {
  switch (view) {
    case "day":
      return { start: startOfDay(date), end: addDays(startOfDay(date), 1) };
    case "week": {
      const start = startOfWeek(date, { weekStartsOn: 1 });
      return { start, end: addDays(start, 7) };
    }
    case "month":
      return {
        start: startOfWeek(startOfMonth(date), { weekStartsOn: 1 }),
        end: addDays(endOfWeek(endOfMonth(date), { weekStartsOn: 1 }), 1),
      };
    case "agenda":
      return { start: startOfDay(date), end: addDays(startOfDay(date), 30) };
  }
}

function step(view: View, date: Date, dir: 1 | -1) {
  if (view === "day") return addDays(date, dir);
  if (view === "week") return addWeeks(date, dir);
  if (view === "month") return addMonths(date, dir);
  return addDays(date, 30 * dir);
}

const localInput = (d: Date) => format(d, "yyyy-MM-dd'T'HH:mm");

export function FamilyTempo({
  familyName,
  memberId,
  initialEvents,
  members,
  permissions,
}: {
  familyName: string;
  memberId: string;
  initialEvents: AgendaEvent[];
  members: AgendaMember[];
  permissions: { canCreate: boolean; canDeleteOwn: boolean; canDeleteAny: boolean };
}) {
  const t = useT();
  const [view, setView] = React.useState<View>("week");
  const [date, setDate] = React.useState(() => new Date());
  const [events, setEvents] = React.useState(initialEvents);
  const [hiddenMembers, setHiddenMembers] = React.useState<Set<string>>(new Set());
  const [selected, setSelected] = React.useState<AgendaEvent | null>(null);
  const [draft, setDraft] = React.useState<{ start: Date; end: Date } | null>(null);
  const [now, setNow] = React.useState(() => new Date());

  const { start, end } = rangeFor(view, date);
  const startISO = start.toISOString();
  const endISO = end.toISOString();

  const colorOf = React.useMemo(() => {
    const map = new Map(members.map((m, i) => [m.id, PALETTE[i % PALETTE.length]]));
    return (event: AgendaEvent) => {
      const category = event.category?.color;
      if (category && /^#[0-9a-f]{6}$/i.test(category)) return category;
      return map.get(event.createdByMemberId) ?? PALETTE[0];
    };
  }, [members]);
  const nameOf = React.useMemo(() => {
    const map = new Map(members.map((m) => [m.id, m.displayName]));
    return (id: string) => (id === memberId ? "You" : map.get(id) ?? "Family member");
  }, [members, memberId]);

  // Bumping `revision` refetches the visible range (after edits / live signals).
  const [revision, setRevision] = React.useState(0);
  const load = () => setRevision((r) => r + 1);
  React.useEffect(() => {
    let active = true;
    fetchAgendaRange(startISO, endISO)
      .then((rows) => {
        if (active) setEvents(rows);
      })
      .catch(() => {
        if (active) toast.error(t("Could not load Family Tempo events."));
      });
    return () => {
      active = false;
    };
  }, [startISO, endISO, revision, t]);
  useFamilyChange(AGENDA_TABLES, load);
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const visible = events.filter((e) => !hiddenMembers.has(e.createdByMemberId));
  const canDelete = (e: AgendaEvent) =>
    permissions.canDeleteAny || (permissions.canDeleteOwn && e.createdByMemberId === memberId);
  const openDraft = (s: Date, minutes = 60) => {
    if (permissions.canCreate) setDraft({ start: s, end: new Date(s.getTime() + minutes * 60_000) });
  };

  const title =
    view === "day"
      ? format(date, "EEEE, MMMM d")
      : view === "month"
        ? format(date, "MMMM yyyy")
        : view === "week"
          ? `${format(start, "MMM d")} – ${format(addDays(end, -1), "MMM d, yyyy")}`
          : t("Next 30 days from {date}", { date: format(start, "MMM d") });

  return (
    <section
      aria-label={t("Family Tempo agenda")}
      className="tempo flex min-h-[640px] flex-1 overflow-hidden rounded-2xl border border-indigo-500/20 bg-[#0b0d1a] text-slate-100 shadow-[0_20px_60px_-30px_rgba(99,102,241,0.6)]"
    >
      {/* Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col gap-6 border-r border-white/5 bg-[#0e1124] p-4 md:flex">
        <div className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-lg bg-indigo-500/90 text-sm font-semibold">{t("T")}</span>
          <div className="min-w-0">
            <p className="text-sm font-semibold leading-tight">{t("Tempo")}</p>
            <p className="truncate text-xs text-slate-400">{t("{name} family", { name: familyName })}</p>
          </div>
        </div>
        {permissions.canCreate && (
          <Button
            onClick={() => openDraft(nextHalfHour(view === "day" ? date : new Date()))}
            className="justify-start gap-2 rounded-xl bg-indigo-500 text-white hover:bg-indigo-400"
          >
            <Plus className="size-4" /> {" "}{t("New event")}</Button>
        )}
        <nav aria-label={t("Tempo views")} className="space-y-1">
          {VIEWS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => {
                setView(id);
                if (id === "day") setDate(new Date());
              }}
              aria-current={view === id ? "page" : undefined}
              className={cn(
                "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
                view === id ? "bg-indigo-500/15 text-indigo-200" : "text-slate-400 hover:bg-white/5 hover:text-slate-200",
              )}
            >
              <Icon className="size-4" /> {t(label)}
            </button>
          ))}
        </nav>
        <div>
          <p className="mb-2 flex items-center gap-2 text-xs font-medium uppercase text-slate-500">
            <Users className="size-3.5" /> {" "}{t("Family")}</p>
          <ul className="space-y-1">
            {members.map((m, i) => {
              const off = hiddenMembers.has(m.id);
              return (
                <li key={m.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-white/5">
                    <input
                      type="checkbox"
                      checked={!off}
                      onChange={() =>
                        setHiddenMembers((prev) => {
                          const next = new Set(prev);
                          if (off) next.delete(m.id);
                          else next.add(m.id);
                          return next;
                        })
                      }
                      className="sr-only"
                    />
                    <span
                      aria-hidden
                      className="size-3 rounded-full border-2"
                      style={{ borderColor: PALETTE[i % PALETTE.length], background: off ? "transparent" : PALETTE[i % PALETTE.length] }}
                    />
                    <span className={cn("truncate", off && "text-slate-500 line-through")}>
                      {m.id === memberId ? t("{name} (you)", { name: m.displayName }) : m.displayName}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
        <p className="mt-auto text-xs leading-relaxed text-slate-500">
          {t("Shared with every family member allowed to see the agenda. Changes appear live.")}</p>
      </aside>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-2 border-b border-white/5 px-4 py-3">
          <Button size="sm" variant="outline" className="border-white/10 bg-transparent text-slate-100 hover:bg-white/10" onClick={() => setDate(new Date())}>
            {t("Today")}</Button>
          <Button size="icon" variant="ghost" aria-label={t("Previous")} className="text-slate-300 hover:bg-white/10" onClick={() => setDate((d) => step(view, d, -1))}>
            <ChevronLeft className="size-4" />
          </Button>
          <Button size="icon" variant="ghost" aria-label={t("Next")} className="text-slate-300 hover:bg-white/10" onClick={() => setDate((d) => step(view, d, 1))}>
            <ChevronRight className="size-4" />
          </Button>
          <h2 className="mr-auto text-lg font-semibold tabular-nums">{title}</h2>
          <div className="flex gap-1 rounded-full bg-white/5 p-1 md:hidden">
            {VIEWS.map(({ id, label }) => (
              <button key={id} onClick={() => setView(id)} className={cn("rounded-full px-3 py-1 text-xs", view === id ? "bg-indigo-500 text-white" : "text-slate-400")}>
                {t(label)}
              </button>
            ))}
          </div>
          {permissions.canCreate && (
            <Button size="sm" className="bg-indigo-500 text-white hover:bg-indigo-400 md:hidden" onClick={() => openDraft(nextHalfHour(new Date()))}>
              <Plus className="size-4" />
            </Button>
          )}
        </header>

        <div className="min-h-0 flex-1 overflow-auto">
          {(view === "week" || view === "day") && (
            <TimeGrid
              days={view === "day" ? [startOfDay(date)] : Array.from({ length: 7 }, (_, i) => addDays(start, i))}
              events={visible}
              now={now}
              colorOf={colorOf}
              onSelect={setSelected}
              onCreate={permissions.canCreate ? openDraft : undefined}
            />
          )}
          {view === "month" && (
            <MonthGrid
              date={date}
              start={start}
              events={visible}
              colorOf={colorOf}
              onSelect={setSelected}
              onDay={(d) => {
                setDate(d);
                setView("day");
              }}
            />
          )}
          {view === "agenda" && (
            <AgendaList start={start} events={visible} colorOf={colorOf} nameOf={nameOf} onSelect={setSelected} />
          )}
        </div>
      </div>

      <EventDetails
        event={selected}
        nameOf={nameOf}
        color={selected ? colorOf(selected) : PALETTE[0]}
        canDelete={selected ? canDelete(selected) : false}
        onClose={() => setSelected(null)}
        onDeleted={() => {
          setSelected(null);
          void load();
        }}
      />
      <CreateEvent
        draft={draft}
        onClose={() => setDraft(null)}
        onCreated={() => {
          setDraft(null);
          void load();
        }}
      />
    </section>
  );
}

function nextHalfHour(base: Date) {
  const d = new Date(base);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  return d;
}

function TimeGrid({
  days,
  events,
  now,
  colorOf,
  onSelect,
  onCreate,
}: {
  days: Date[];
  events: AgendaEvent[];
  now: Date;
  colorOf: (e: AgendaEvent) => string;
  onSelect: (e: AgendaEvent) => void;
  onCreate?: (start: Date) => void;
}) {
  const scroller = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    scroller.current?.scrollTo({ top: HOUR * 7 });
  }, []);
  const cols = `56px repeat(${days.length}, minmax(0, 1fr))`;
  return (
    <div className="flex h-full min-h-[560px] flex-col">
      <div className="grid border-b border-white/5" style={{ gridTemplateColumns: cols }}>
        <div />
        {days.map((d) => {
          const allDay = entriesForDay(events, d).filter((e) => e.allDay);
          return (
            <div key={d.toISOString()} className="border-l border-white/5 px-2 py-2">
              <p className={cn("text-xs uppercase", isToday(d) ? "text-indigo-300" : "text-slate-500")}>{format(d, "EEE")}</p>
              <p className={cn("text-xl font-semibold tabular-nums", isToday(d) && "text-indigo-300")}>{format(d, "d")}</p>
              {allDay.map((e) => (
                <button key={e.occurrenceKey ?? e.id} onClick={() => onSelect(e)} className="mt-1 block w-full truncate rounded px-1.5 py-0.5 text-left text-xs font-medium text-slate-950" style={{ background: colorOf(e) }}>
                  {e.title}
                </button>
              ))}
            </div>
          );
        })}
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        <div className="relative grid" style={{ gridTemplateColumns: cols, height: HOUR * 24 }}>
          <div className="relative">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="absolute right-2 -translate-y-1/2 text-[10px] text-slate-500" style={{ top: h * HOUR }}>
                {h === 0 ? "" : format(new Date(2000, 0, 1, h), "ha")}
              </span>
            ))}
          </div>
          {days.map((d) => {
            const dayStart = startOfDay(d).getTime();
            const dayEnd = dayStart + 86_400_000;
            const placed = packIntervals(
              entriesForDay(events, d).filter((e) => !e.allDay),
              (e) => ({
                start: Math.max(Date.parse(e.startAt), dayStart),
                end: Math.min(Date.parse(e.endAt), dayEnd),
              }),
            );
            return (
              <div
                key={d.toISOString()}
                className={cn("relative border-l border-white/5", onCreate && "cursor-cell")}
                style={{ backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR - 1}px, rgba(255,255,255,0.05) ${HOUR - 1}px, rgba(255,255,255,0.05) ${HOUR}px)` }}
                onClick={(ev) => {
                  if (!onCreate || ev.target !== ev.currentTarget) return;
                  const y = ev.nativeEvent.offsetY;
                  const minutes = Math.floor((y / HOUR) * 2) * 30;
                  onCreate(new Date(dayStart + minutes * 60_000));
                }}
              >
                {isSameDay(d, now) && (
                  <div className="pointer-events-none absolute inset-x-0 z-20 h-px bg-rose-400" style={{ top: (differenceInMinutes(now, startOfDay(now)) / 60) * HOUR }}>
                    <span className="absolute -left-1 -top-1 size-2 rounded-full bg-rose-400" />
                  </div>
                )}
                {placed.map((p) => {
                  const e = p.item;
                  const style = blockStyle(p, dayStart, HOUR);
                  const color = colorOf(e);
                  return (
                    <button
                      key={e.occurrenceKey ?? e.id}
                      onClick={() => onSelect(e)}
                      className="absolute z-10 overflow-hidden rounded-lg border-l-[3px] px-2 py-1 text-left text-xs shadow-md transition-transform hover:z-30 hover:scale-[1.02]"
                      style={{ ...style, borderLeftColor: color, background: `${color}33`, color: "#e2e8f0" }}
                    >
                      <span className="flex items-center gap-1 font-semibold">
                        {e.visibility === "PRIVATE" && <Lock className="size-3 shrink-0" />}
                        <span className="truncate">{e.title}</span>
                      </span>
                      {style.height > 34 && (
                        <span className="block text-[11px] text-slate-300">
                          {format(new Date(e.startAt), "p")} – {format(new Date(e.endAt), "p")}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function MonthGrid({
  date,
  start,
  events,
  colorOf,
  onSelect,
  onDay,
}: {
  date: Date;
  start: Date;
  events: AgendaEvent[];
  colorOf: (e: AgendaEvent) => string;
  onSelect: (e: AgendaEvent) => void;
  onDay: (d: Date) => void;
}) {
  const t = useT();
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i)).filter(
    (d, i) => i < 35 || isSameMonth(d, date),
  );
  return (
    <div className="grid min-h-full grid-cols-7 auto-rows-fr">
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
        <div key={d} className="border-b border-white/5 px-2 py-1 text-xs uppercase text-slate-500">{d}</div>
      ))}
      {days.map((d) => {
        const list = entriesForDay(events, d);
        return (
          <div key={d.toISOString()} className={cn("min-h-24 border-b border-l border-white/5 p-1.5", !isSameMonth(d, date) && "opacity-40")}>
            <button onClick={() => onDay(d)} className={cn("mb-1 grid size-6 place-items-center rounded-full text-xs tabular-nums hover:bg-white/10", isToday(d) && "bg-indigo-500 text-white")}>
              {format(d, "d")}
            </button>
            {list.slice(0, 3).map((e) => (
              <button key={e.occurrenceKey ?? e.id} onClick={() => onSelect(e)} className="mb-0.5 flex w-full items-center gap-1 truncate rounded px-1 text-left text-[11px] hover:bg-white/10">
                <span className="size-1.5 shrink-0 rounded-full" style={{ background: colorOf(e) }} />
                <span className="truncate">{e.allDay ? "" : `${format(new Date(e.startAt), "H:mm")} `}{e.title}</span>
              </button>
            ))}
            {list.length > 3 && (
              <button onClick={() => onDay(d)} className="px-1 text-[11px] text-indigo-300">{t("+{count} more", { count: list.length - 3 })}</button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function AgendaList({
  start,
  events,
  colorOf,
  nameOf,
  onSelect,
}: {
  start: Date;
  events: AgendaEvent[];
  colorOf: (e: AgendaEvent) => string;
  nameOf: (id: string) => string;
  onSelect: (e: AgendaEvent) => void;
}) {
  const t = useT();
  const days = Array.from({ length: 30 }, (_, i) => addDays(start, i))
    .map((d) => ({ d, list: entriesForDay(events, d) }))
    .filter(({ list }) => list.length);
  if (!days.length)
    return (
      <div className="grid h-full place-items-center p-12 text-center text-slate-400">
        <div>
          <CalendarClock className="mx-auto mb-3 size-10 text-indigo-400/60" />
          <p className="font-medium text-slate-200">{t("A little breathing room.")}</p>
          <p className="text-sm">{t("Nothing on the family agenda for the next 30 days.")}</p>
        </div>
      </div>
    );
  return (
    <ol className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6">
      {days.map(({ d, list }) => (
        <li key={d.toISOString()}>
          <h3 className={cn("mb-2 text-sm font-semibold", isToday(d) ? "text-indigo-300" : "text-slate-300")}>
            {isToday(d) ? t("Today ·") : ""}{format(d, "EEEE, MMMM d")}
          </h3>
          <ul className="space-y-2">
            {list.map((e) => (
              <li key={e.occurrenceKey ?? e.id}>
                <button onClick={() => onSelect(e)} className="flex w-full items-start gap-3 rounded-xl border border-white/5 bg-white/[0.03] p-3 text-left hover:bg-white/[0.06]">
                  <span className="mt-1 h-10 w-1 shrink-0 rounded-full" style={{ background: colorOf(e) }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{e.title}</span>
                    <span className="block text-xs text-slate-400">
                      {e.allDay ? t("All day") : `${format(new Date(e.startAt), "p")} – ${format(new Date(e.endAt), "p")}`} · {nameOf(e.createdByMemberId)}
                    </span>
                    {e.location && (
                      <span className="mt-1 flex items-center gap-1 text-xs text-slate-400"><MapPin className="size-3" />{e.location}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

function EventDetails({
  event,
  nameOf,
  color,
  canDelete,
  onClose,
  onDeleted,
}: {
  event: AgendaEvent | null;
  nameOf: (id: string) => string;
  color: string;
  canDelete: boolean;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open={!!event} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {event && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <span className="size-3 rounded-full" style={{ background: color }} />
                {event.title}
              </DialogTitle>
              <DialogDescription>
                {event.allDay
                  ? t("All day · {date}", {
                      date: format(new Date(event.startAt), "EEEE, MMMM d"),
                    })
                  : `${format(new Date(event.startAt), "EEEE, MMMM d · p")} – ${format(new Date(event.endAt), "p")}`}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 text-sm">
              <p className="text-muted-foreground">{t("Added by {name}", { name: nameOf(event.createdByMemberId) })}{event.visibility === "PRIVATE" ? t("· Private") : ""}</p>
              {event.location && <p className="flex items-center gap-2"><MapPin className="size-4" />{event.location}</p>}
              {event.description && <p className="whitespace-pre-wrap">{event.description}</p>}
              {event.attendees.length > 0 && (
                <p className="text-muted-foreground">{t("With {names}", { names: event.attendees.map((a) => a.member.displayName).join(", ") })}</p>
              )}
            </div>
            {canDelete && (
              <DialogFooter>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const result = await deleteAgendaEvent(event.id);
                    setBusy(false);
                    if (result.ok) {
                      toast.success(t("Event deleted"));
                      onDeleted();
                    } else toast.error(t(result.error));
                  }}
                >
                  <Trash2 className="mr-2 size-4" /> {" "}{t("Delete")}</Button>
              </DialogFooter>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CreateEvent({
  draft,
  onClose,
  onCreated,
}: {
  draft: { start: Date; end: Date } | null;
  onClose: () => void;
  onCreated: () => void;
}) {
  const t = useT();
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open={!!draft} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("New family event")}</DialogTitle>
          <DialogDescription>{t("Everyone allowed on the family agenda will see it, unless you make it private.")}</DialogDescription>
        </DialogHeader>
        {draft && (
          <form
            key={draft.start.toISOString()}
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              const form = new FormData(ev.currentTarget);
              const allDay = form.get("allDay") === "on";
              let startAt = new Date(String(form.get("start")));
              let endAt = new Date(String(form.get("end")));
              if (allDay) {
                startAt = startOfDay(startAt);
                endAt = addDays(startOfDay(endAt), 1);
              }
              if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || endAt <= startAt) {
                setError(t("The end must be after the start."));
                return;
              }
              setBusy(true);
              setError("");
              const result = await createAgendaEvent({
                title: String(form.get("title") ?? ""),
                location: String(form.get("location") ?? "") || null,
                description: String(form.get("description") ?? "") || null,
                startAt: startAt.toISOString(),
                endAt: endAt.toISOString(),
                allDay,
                visibility: form.get("private") === "on" ? "PRIVATE" : "FAMILY",
                timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              });
              setBusy(false);
              if (result.ok) {
                toast.success(t("Event added to Family Tempo"));
                onCreated();
              } else setError(t(result.error));
            }}
          >
            <Input name="title" required maxLength={200} placeholder={t("What's happening?")} aria-label={t("Title")} autoFocus />
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-xs font-medium">{t("Starts")}<Input name="start" type="datetime-local" required defaultValue={localInput(draft.start)} /></label>
              <label className="space-y-1 text-xs font-medium">{t("Ends")}<Input name="end" type="datetime-local" required defaultValue={localInput(draft.end)} /></label>
            </div>
            <Input name="location" maxLength={500} placeholder={t("Location (optional)")} aria-label={t("Location")} />
            <Textarea name="description" maxLength={5000} placeholder={t("Notes (optional)")} aria-label={t("Notes")} />
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" name="allDay" /> {" "}{t("All day")}</label>
              <label className="flex items-center gap-2"><input type="checkbox" name="private" /> {" "}{t("Only me")}</label>
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>{t("Cancel")}</Button>
              <Button type="submit" disabled={busy}>{busy ? t("Saving…") : t("Add event")}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
