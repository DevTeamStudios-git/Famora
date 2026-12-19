"use client";

// Live game state for one session. The server is the only source of truth:
// this hook holds the caller's role-specific view, listens on the private
// `quiz:{id}` topic for payload-light `{ event, stateVersion }` signals and
// re-fetches its own projection (debounced, ignoring stale versions). It also
// re-syncs on reconnect, tab focus, a heartbeat, and when a countdown ends —
// that sync is what applies server deadlines, so no background worker exists.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { SessionView } from "@/lib/games/projections";
import { REALTIME_CHANNELS, type QuizEventPayload } from "@/lib/realtime/channels";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { syncGameSession } from "@/server/actions/game-session";

const HEARTBEAT_MS = 15_000;
const DEBOUNCE_MS = 120;
/** Extra wait after a deadline so the server's grace period has passed. */
const DEADLINE_SLACK_MS = 1_300;

export type GameClock = {
  /** Current server time in ms (local clock corrected by the last offset). */
  now: () => number;
};

export type ConnectionState = "connecting" | "live" | "reconnecting";

export function useGameSession<V extends SessionView>(initial: V) {
  const [view, setView] = useState<V>(initial);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [lastError, setLastError] = useState<string | null>(null);
  const viewRef = useRef(view);
  const offsetRef = useRef(0);
  const inFlight = useRef(false);
  const queued = useRef(false);

  /** Accepts a fresh view unless an even newer one already arrived. */
  const accept = useCallback((next: SessionView) => {
    if (next.stateVersion < viewRef.current.stateVersion) return;
    offsetRef.current = Date.parse(next.timing.serverNow) - Date.now();
    viewRef.current = next as V;
    setView(next as V);
  }, []);

  // Server time offset for the initial view (later views update it).
  useEffect(() => {
    offsetRef.current = Date.parse(initial.timing.serverNow) - Date.now();
  }, [initial.timing.serverNow]);

  /** One request at a time; calls that arrive meanwhile trigger one more. */
  const refresh = useCallback(async () => {
    if (inFlight.current) {
      queued.current = true;
      return;
    }
    inFlight.current = true;
    try {
      do {
        queued.current = false;
        const result = await syncGameSession({ sessionId: viewRef.current.sessionId });
        if (result.ok) {
          accept(result.data);
          setLastError(null);
        } else setLastError(result.error);
      } while (queued.current);
    } catch {
      setConnection("reconnecting");
    } finally {
      inFlight.current = false;
    }
  }, [accept]);

  // Realtime subscription + resync triggers.
  useEffect(() => {
    const sessionId = initial.sessionId;
    let disposed = false;
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void refresh(), DEBOUNCE_MS);
    };
    const supabase = getSupabaseBrowserClient();
    const channel = supabase.channel(REALTIME_CHANNELS.quizSession(sessionId), { config: { private: true } });
    channel.on("broadcast", { event: "*" }, ({ payload }) => {
      const signal = payload as Partial<QuizEventPayload> | undefined;
      // Stale signals (older than what is on screen) are ignored.
      if (typeof signal?.stateVersion === "number" && signal.stateVersion < viewRef.current.stateVersion) return;
      schedule();
    });

    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (disposed) return;
      if (data.session) await supabase.realtime.setAuth(data.session.access_token);
      if (disposed) return;
      channel.subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setConnection("live");
          schedule(); // catch up on anything missed while connecting
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          if (!disposed) setConnection("reconnecting");
        }
      });
    })();

    const onVisible = () => {
      if (document.visibilityState === "visible") schedule();
    };
    const onOnline = () => schedule();
    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, HEARTBEAT_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      void supabase.removeChannel(channel);
    };
  }, [initial.sessionId, refresh]);

  // Deadline-driven resync: question end (auto reveal) and auto-advance.
  const { questionEndsAt, phaseEndsAt } = view.timing;
  useEffect(() => {
    const targets = [questionEndsAt, phaseEndsAt]
      .filter((t): t is string => !!t)
      .map((t) => Date.parse(t) + DEADLINE_SLACK_MS - (Date.now() + offsetRef.current));
    const due = targets.filter((ms) => ms > -5_000);
    if (!due.length) return;
    const id = window.setTimeout(() => void refresh(), Math.max(0, Math.min(...due)));
    return () => window.clearTimeout(id);
  }, [questionEndsAt, phaseEndsAt, view.stateVersion, refresh]);

  const clock = useMemo<GameClock>(() => ({ now: () => Date.now() + offsetRef.current }), []);

  return { view, accept, refresh, clock, connection, lastError };
}

/** Seconds left until an ISO deadline, ticking ~4×/s; null without a deadline. */
export function useCountdown(deadline: string | null, clock: GameClock): { msLeft: number; seconds: number } | null {
  const [, force] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const id = window.setInterval(() => force((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, [deadline]);
  if (!deadline) return null;
  const msLeft = Math.max(0, Date.parse(deadline) - clock.now());
  return { msLeft, seconds: Math.ceil(msLeft / 1000) };
}

/** True when the user (or the game's own setting) asks for less motion. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () =>
      setReduced(query.matches || document.documentElement.dataset.reducedMotion === "true");
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}
