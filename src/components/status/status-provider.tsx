"use client";

import * as React from "react";
import { STATUS_CHANGE_EVENT } from "@/components/core/realtime-sync";
import {
  AWAY_AFTER_MS,
  BACKGROUND_BEAT_MS,
  BEAT_MS,
  type PublicStatus,
  type StatusSnapshot,
} from "@/lib/status/status";

const INSTALL_KEY = "famora.install";
/** The Famora tab in front. Only that one says when Famora goes out of sight. */
const FRONT_KEY = "famora.front";

const StatusContext = React.createContext<{
  statuses: StatusSnapshot | null;
  update: (next: StatusSnapshot) => void;
}>({ statuses: null, update: () => {} });

function installId() {
  try {
    const known = localStorage.getItem(INSTALL_KEY);
    if (known) return known;
    const id = crypto.randomUUID();
    localStorage.setItem(INSTALL_KEY, id);
    return id;
  } catch {
    // Storage is blocked: this tab counts as its own device.
    return (window as { famoraInstall?: string }).famoraInstall ??= crypto.randomUUID();
  }
}
const front = {
  take: (tab: string) => {
    try {
      localStorage.setItem(FRONT_KEY, tab);
    } catch {}
  },
  isMine: (tab: string) => {
    try {
      return localStorage.getItem(FRONT_KEY) === tab;
    } catch {
      return true;
    }
  },
};

/** Signing out makes this browser disappear at once instead of in 5 minutes. */
export const leaveStatus = () =>
  fetch("/api/status", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ install: installId() }),
    signal: AbortSignal.timeout(3000),
  }).catch(() => {});

/** Reports that this browser is here, and keeps everyone's status fresh. */
export function StatusProvider({ initial, children }: { initial: StatusSnapshot | null; children: React.ReactNode }) {
  const [statuses, setStatuses] = React.useState(initial);
  // Bumped by every answer and every choice, so a slow old answer never wins.
  const latest = React.useRef(0);
  const update = React.useCallback((next: StatusSnapshot) => {
    latest.current++;
    setStatuses((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
  }, []);

  React.useEffect(() => {
    const tab = crypto.randomUUID();
    let touched = Date.now();
    let sent = 0;
    let timer: number | undefined;
    let soon: number | undefined;
    let stopped = false;

    const beat = async () => {
      window.clearTimeout(timer);
      if (stopped) return;
      const foreground = document.visibilityState === "visible";
      timer = window.setTimeout(beat, foreground ? BEAT_MS : BACKGROUND_BEAT_MS);
      if (foreground) front.take(tab);
      else if (!front.isMine(tab)) return;
      if (!navigator.onLine) return;
      sent = Date.now();
      const turn = latest.current;
      try {
        const response = await fetch("/api/status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ install: installId(), foreground, idle: Math.max(0, (sent - touched) / 1000) }),
          // Lets the last one out when the phone puts the page to sleep.
          keepalive: true,
        });
        // A lapsed session answers with the sign-in page.
        if (!response.ok || !response.headers.get("content-type")?.includes("json")) return;
        const next = (await response.json()) as StatusSnapshot;
        if (!stopped && turn === latest.current) update(next);
      } catch {
        // Offline or asleep: the next beat catches up.
      }
    };
    const later = (ms: number) => {
      window.clearTimeout(soon);
      soon = window.setTimeout(beat, ms);
    };
    const touch = () => {
      const back = Date.now() - touched >= AWAY_AFTER_MS;
      touched = Date.now();
      if (back) later(0);
    };
    const visibility = () => {
      if (document.visibilityState !== "visible") return void beat();
      touched = Date.now();
      front.take(tab);
      // Lands after the "out of sight" of the tab someone just left.
      later(700);
    };
    // Everyone hears of a change at once: spread the questions out.
    const changed = () => {
      if (document.visibilityState === "visible") later(200 + Math.random() * 1300);
    };
    const online = () => later(0);

    const touches = ["pointerdown", "keydown", "wheel", "touchmove"] as const;
    for (const name of touches) window.addEventListener(name, touch, { passive: true, capture: true });
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener(STATUS_CHANGE_EVENT, changed);
    window.addEventListener("online", online);
    later(0);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearTimeout(soon);
      for (const name of touches) window.removeEventListener(name, touch, { capture: true });
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener(STATUS_CHANGE_EVENT, changed);
      window.removeEventListener("online", online);
    };
  }, [update]);

  const value = React.useMemo(() => ({ statuses, update }), [statuses, update]);
  return <StatusContext.Provider value={value}>{children}</StatusContext.Provider>;
}

export const useStatuses = () => React.useContext(StatusContext);

/** What others see of a member; null while nothing is known about anyone. */
export function useMemberStatus(memberId: string | null | undefined): PublicStatus | { state: "OFFLINE"; emoji: null; message: null } | null {
  const { statuses } = useStatuses();
  if (!statuses || !memberId) return null;
  return statuses.members[memberId] ?? { state: "OFFLINE", emoji: null, message: null };
}
