"use client";

import { useSyncExternalStore } from "react";

const KEY = "famora-table-sound";
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const read = () => {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
};

/** Sounds at game tables: on unless muted on this device. */
export function useTableSound(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, read, () => true);
  const set = (next: boolean) => {
    try {
      localStorage.setItem(KEY, next ? "on" : "off");
    } catch {
      // Private browsing: the choice simply isn't kept.
    }
    listeners.forEach((listener) => listener());
  };
  return [on, set];
}
