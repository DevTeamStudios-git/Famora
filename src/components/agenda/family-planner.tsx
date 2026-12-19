"use client";

import { useState } from "react";
import { addDays, format, parseISO } from "date-fns";
import { CalendarDays, Clock, MapPin, Plus } from "lucide-react";
import { availableFamilyTimes, entriesForDay } from "@/lib/agenda/tempo-family";
import type { AgendaEvent } from "@/server/queries/agenda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";

export function FamilyBookView({ day, events, canCreate, onCreate, onSelect }: {
  day: Date; events: AgendaEvent[]; canCreate: boolean;
  onCreate: (day: Date) => void; onSelect: (event: AgendaEvent) => void;
}) {
  const t = useT();
  return <div className="grid min-h-full gap-4 bg-muted/30 p-3 md:grid-cols-2 sm:p-6" aria-label={t("Family planner book")}>
    {[day, addDays(day, 1)].map((date) => <section key={date.toISOString()} className="rounded-2xl border bg-card p-5 shadow-sm">
      <header className="mb-6 flex items-center justify-between border-b pb-4">
        <div><p className="text-sm font-medium text-primary">{format(date, "EEEE")}</p><h2 className="text-2xl font-medium tabular-nums">{format(date, "MMMM d")}</h2></div>
        {canCreate && <Button size="icon" variant="outline" aria-label={t("Create event on {date}", { date: format(date, "MMMM d") })} onClick={() => onCreate(date)}><Plus className="size-4" /></Button>}
      </header>
      <div className="space-y-3">{entriesForDay(events, date).map((event) => <button key={event.occurrenceKey ?? event.id} onClick={() => onSelect(event)} className="w-full rounded-xl border-l-4 bg-muted/40 p-4 text-left transition-colors hover:bg-accent" style={{ borderLeftColor: event.category?.color ?? "#3F684F" }}>
        <span className="mb-1 flex items-center gap-2 text-xs font-medium text-muted-foreground"><Clock className="size-3" />{event.allDay ? t("All day") : `${format(new Date(event.startAt), "p")} – ${format(new Date(event.endAt), "p")}`}</span>
        <span className="block font-semibold">{event.title}</span>
        {event.location && <span className="mt-2 flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="size-3" />{event.location}</span>}
        {event.description && <span className="mt-2 block line-clamp-3 text-sm text-muted-foreground">{event.description}</span>}
      </button>)}
      {entriesForDay(events, date).length === 0 && <div className="py-12 text-center text-muted-foreground"><CalendarDays className="mx-auto mb-3 size-8 opacity-50" /><p>{t("A little breathing room.")}</p><p className="mt-1 text-sm">{t("No events on this day.")}</p></div>}
      </div>
    </section>)}
  </div>;
}

export function FamilyTimeFinder({ day, events, onCreate }: {
  day: Date; events: AgendaEvent[]; onCreate: (start: Date, end: Date) => void;
}) {
  const t = useT();
  const [date, setDate] = useState(format(day, "yyyy-MM-dd"));
  const [duration, setDuration] = useState(60);
  const selectedDay = parseISO(date);
  const slots = availableFamilyTimes(events, selectedDay, duration);
  return <div className="space-y-5">
    <p className="text-sm text-muted-foreground">{t("Find space between the family events you can see. Other people's private calendars are not included.")}</p>
    <div className="grid grid-cols-2 gap-3">
      <label className="space-y-1 text-sm font-medium">{t("Day")}<Input type="date" value={date} onChange={(event) => setDate(event.target.value)} min={format(day, "yyyy-MM-dd")} max={format(addDays(day, 30), "yyyy-MM-dd")} /></label>
      <label className="space-y-1 text-sm font-medium">{t("Duration")}<select className="h-10 w-full rounded-md border bg-background px-3" value={duration} onChange={(event) => setDuration(Number(event.target.value))}>{[30, 60, 90, 120].map((minutes) => <option key={minutes} value={minutes}>{minutes} {" "}{t("minutes")}</option>)}</select></label>
    </div>
    <div className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto">{slots.map(({ start, end }) => <Button key={start.toISOString()} variant="outline" onClick={() => onCreate(start, end)}>{format(start, "p")} – {format(end, "p")}</Button>)}</div>
    {slots.length === 0 && <p role="status" className="rounded-xl bg-muted p-4 text-sm">{t("No open times between 9:00 AM and 8:00 PM. Try another day or a shorter duration.")}</p>}
  </div>;
}
