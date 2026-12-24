"use client";

// Live game state for one session. The server is the only source of truth:
// this hook holds the caller's role-specific view, listens on the private
// `quiz:{id}` topic for payload-light `{ event, stateVersion }` signals and
// re-fetches its own projection (debounced, ignoring stale versions). It also
// re-syncs on reconnect, tab focus, a heartbeat, and when a countdown ends —
// that sync is what applies server deadlines, so no background worker exists.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { isKeptOut } from "@/components/games/players/kept-out";
import type { GameClock } from "@/components/games/live/use-countdown";
import type { SessionView } from "@/lib/games/projections";
import { REALTIME_CHANNELS, type QuizEventPayload } from "@/lib/realtime/channels";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { syncGameSession } from "@/server/actions/game-session";

const HEARTBEAT_MS = 15_000;
const DEBOUNCE_MS = 120;
/** Extra wait after a deadline so the server's grace period has passed. */
const DEADLINE_SLACK_MS = 1_300;

export { useCountdown, type GameClock } from "@/components/games/live/use-countdown";

export type ConnectionState = "connecting" | "live" | "reconnecting";

export function useGameSession<V extends SessionView>(initial: V) {
  const router = useRouter();
  const [view, setView] = useState<V>(initial);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [lastError, setLastError] = useState<string | null>(null);
  const [keptOut, setKeptOut] = useState<string | null>(null);
  const viewRef = useRef(view);
  const offsetRef = useRef(0);
  const inFlight = useRef(false);
  const queued = useRef(false);

  /** Accepts a fresh view unless an even newer one already arrived. */
  const accept = useCallback((next: SessionView) => {
    if (next.stateVersion < viewRef.current.stateVersion) return;
    // Hosting changed hands: this screen can't draw the other role's view.
    if (next.role !== viewRef.current.role) {
      router.replace(`/games/${next.role === "HOST" ? "host" : "play"}/${next.sessionId}`);
      return;
    }
    offsetRef.current = Date.parse(next.timing.serverNow) - Date.now();
    viewRef.current = next as V;
    setView(next as V);
  }, [router]);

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
          setKeptOut(null);
        } else if (isKeptOut(result.reason)) setKeptOut(result.error);
        else setLastError(result.error);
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
    // Only answers have a grace period; an intro countdown moves on at once.
    const targets = [
      ...(questionEndsAt ? [Date.parse(questionEndsAt) + DEADLINE_SLACK_MS] : []),
      ...(phaseEndsAt ? [Date.parse(phaseEndsAt) + 150] : []),
    ].map((time) => time - (Date.now() + offsetRef.current));
    const due = targets.filter((ms) => ms > -5_000);
    if (!due.length) return;
    const id = window.setTimeout(() => void refresh(), Math.max(0, Math.min(...due)));
    return () => window.clearTimeout(id);
  }, [questionEndsAt, phaseEndsAt, view.stateVersion, refresh]);

  const clock = useMemo<GameClock>(() => ({ now: () => Date.now() + offsetRef.current }), []);

  return { view, accept, refresh, clock, connection, lastError, keptOut };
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
