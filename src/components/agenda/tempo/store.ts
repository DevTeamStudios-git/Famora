"use client";

// What Family Tempo remembers in this browser: how each person likes to see
// the calendar, and their notebook notes. Nothing here is sent to Famora.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { WeekStart } from "@/lib/agenda/tempo";

export type TempoSettings = {
  weekStart: WeekStart;
  timeFormat: "auto" | "12h" | "24h";
  density: "comfortable" | "compact" | null;
  showWeekends: boolean;
  showPast: boolean;
  showTasks: boolean;
  defaultCalendar: string;
  defaultDuration: number;
  workFrom: number;
  workTo: number;
  notify: boolean;
  hiddenCalendars: string[];
  hiddenPeople: string[];
};
export const DEFAULTS: TempoSettings = {
  weekStart: "monday",
  timeFormat: "auto",
  density: null,
  showWeekends: true,
  showPast: true,
  showTasks: true,
  defaultCalendar: "",
  defaultDuration: 60,
  workFrom: 9 * 60,
  workTo: 20 * 60,
  notify: false,
  hiddenCalendars: [],
  hiddenPeople: [],
};

const saved = new Map<string, TempoSettings>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

function read(key: string): TempoSettings {
  let settings = saved.get(key);
  if (!settings) {
    settings = DEFAULTS;
    try {
      settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
    } catch {
      // Unreadable or blocked storage: start from the defaults.
    }
    saved.set(key, settings as TempoSettings);
  }
  return settings as TempoSettings;
}
function subscribe(listener: () => void) {
  const elsewhere = () => {
    saved.clear();
    listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", elsewhere);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", elsewhere);
  };
}
export function useTempoSettings(familyId: string) {
  const key = `famora-tempo:${familyId}`;
  const settings = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => DEFAULTS,
  );
  const update = useCallback(
    (patch: Partial<TempoSettings>) => {
      const next = { ...read(key), ...patch };
      saved.set(key, next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Kept until the page is closed.
      }
      changed();
    },
    [key],
  );
  return { settings, update };
}

const noteKey = (familyId: string, day: string) => `famora-tempo-note:${familyId}:${day}`;
export function readNote(familyId: string, day: string): string {
  try {
    return localStorage.getItem(noteKey(familyId, day)) ?? "";
  } catch {
    return "";
  }
}
export function writeNote(familyId: string, day: string, note: string) {
  try {
    if (note.trim()) localStorage.setItem(noteKey(familyId, day), note);
    else localStorage.removeItem(noteKey(familyId, day));
  } catch {
    // Kept until the page is closed.
  }
}

/** The current time, refreshed every `every` milliseconds. */
export function useNow(every: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), every);
    return () => window.clearInterval(timer);
  }, [every]);
  return now;
}
const never = () => () => {};
/** False on the server, where the reader's time zone is unknown. */
export const useInBrowser = () =>
  useSyncExternalStore(never, () => true, () => false);
