"use client";

import { createContext, useContext, type MouseEvent } from "react";
import type { AgendaEvent } from "@/server/queries/agenda";
import type { Translator } from "@/lib/i18n/types";
import type { TempoSettings } from "./store";

export type TempoTask = {
  id: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  dueAt: string;
  assigneeId: string;
};
export type TempoTasks = {
  items: TempoTask[];
  /** Empty when this member can't assign tasks. */
  members: { id: string; name: string }[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
};
export type Calendar = { id: string; name: string; color: string };
export type Person = { id: string; name: string; color: string };

/** Something drawn on the calendar: a family event, or a task on its due day. */
export type Entry = {
  key: string;
  title: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  seriesStartAt?: string;
  location: string | null;
  color: string;
  movable: boolean;
  event?: AgendaEvent;
  task?: TempoTask;
};

export type TempoContextValue = {
  t: Translator;
  locale: string;
  familyId: string;
  memberId: string;
  settings: TempoSettings;
  update: (patch: Partial<TempoSettings>) => void;
  calendars: Calendar[];
  people: Person[];
  canCreate: boolean;
  canEdit: (event: AgendaEvent) => boolean;
  canDelete: (event: AgendaEvent) => boolean;
  /** A date in the reader's language. */
  date: (value: Date | string, options: Intl.DateTimeFormatOptions) => string;
  /** A clock time, 12 or 24 hours as chosen. */
  time: (value: Date | string) => string;
  colorOf: (event: AgendaEvent) => string;
  open: (entry: Entry) => void;
  create: (day: string, minutes: number) => void;
  goTo: (day: string) => void;
  entryMenu: (event: MouseEvent, entry: Entry) => void;
  dayMenu: (event: MouseEvent, day: string, minutes: number) => void;
};
const TempoContext = createContext<TempoContextValue | null>(null);
export const TempoProvider = TempoContext.Provider;
export function useTempo(): TempoContextValue {
  const value = useContext(TempoContext);
  if (!value) throw new Error("useTempo needs a TempoProvider.");
  return value;
}
/** Tempo's stylesheet reads each calendar's color from `--c`. */
export const paint = (color: string) => ({ "--c": color }) as React.CSSProperties;
