"use client";

// One table on screen. The server is the only source of truth: this holds the
// caller's own view, listens on the private `game:{id}` topic for "something
// changed", and reads again. It also reads again on reconnect, on returning to
// the tab, on a timer and when a deadline passes, which is what settles it.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { isKeptOut } from "@/components/games/players/kept-out";
import type { GameClock } from "@/components/games/live/use-countdown";
import type { ConnectionState } from "@/components/games/live/use-game-session";
import { HEARTBEAT_MS, isNewerView, newMoveId, type TableView } from "@/lib/games/table";
import { useT } from "@/lib/i18n/client";
import { REALTIME_CHANNELS } from "@/lib/realtime/channels";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { makeMove, syncTable } from "@/server/actions/game-tables";
import type { GameResult } from "@/server/games/access";

const DEBOUNCE_MS = 80;
const DEADLINE_SLACK_MS = 250;
/** Longest delay a browser timer can hold. */
const MAX_TIMER_MS = 2 ** 31 - 1;
const MOVE_ATTEMPTS = 3;

export function useTable(initial: TableView) {
  const t = useT();
  const [view, setView] = useState(initial);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [lastError, setLastError] = useState<string | null>(null);
  const [keptOut, setKeptOut] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const viewRef = useRef(initial);
  const offset = useRef(0);
  const inFlight = useRef(false);
  const queued = useRef(false);
  const tableId = initial.tableId;

  const accept = useCallback((next: TableView) => {
    if (!isNewerView(next, viewRef.current)) return;
    offset.current = Date.parse(next.serverNow) - Date.now();
    viewRef.current = next;
    setView(next);
  }, []);

  useEffect(() => {
    offset.current = Date.parse(initial.serverNow) - Date.now();
  }, [initial.serverNow]);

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
        const result = await syncTable({ tableId });
        if (result.ok) accept(result.data);
        const out = !result.ok && isKeptOut(result.reason);
        setKeptOut(out ? result.error : null);
        setLastError(result.ok || out ? null : result.error);
      } while (queued.current);
    } catch {
      setConnection("reconnecting");
    } finally {
      inFlight.current = false;
    }
  }, [accept, tableId]);

  useEffect(() => {
    let disposed = false;
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void refresh(), DEBOUNCE_MS);
    };
    const supabase = getSupabaseBrowserClient();
    const channel = supabase.channel(REALTIME_CHANNELS.gameTable(tableId), { config: { private: true } });
    channel.on("broadcast", { event: "*" }, ({ payload }) => {
      const version = (payload as { stateVersion?: unknown } | undefined)?.stateVersion;
      if (typeof version === "number" && version < viewRef.current.stateVersion) return;
      schedule();
    });
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (disposed) return;
      if (data.session) await supabase.realtime.setAuth(data.session.access_token);
      if (disposed) return;
      channel.subscribe((status) => {
        if (disposed) return;
        if (status === "SUBSCRIBED") {
          setConnection("live");
          schedule(); // Catch up on anything missed while connecting.
        } else setConnection("reconnecting");
      });
    })();
    const onVisible = () => {
      if (document.visibilityState === "visible") schedule();
    };
    const heartbeat = window.setInterval(onVisible, HEARTBEAT_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", schedule);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", schedule);
      void supabase.removeChannel(channel);
    };
  }, [tableId, refresh]);

  // Reading again just after a deadline is what makes the server apply it.
  const { deadlineAt } = view;
  useEffect(() => {
    if (!deadlineAt) return;
    const wait = Date.parse(deadlineAt) + DEADLINE_SLACK_MS - (Date.now() + offset.current);
    if (wait > MAX_TIMER_MS) return;
    const timer = window.setTimeout(() => void refresh(), Math.max(0, wait));
    return () => window.clearTimeout(timer);
  }, [deadlineAt, view.stateVersion, refresh]);

  /** Runs one action, shows its answer at once, and explains a refusal. */
  const act = useCallback(
    async <T,>(run: () => Promise<GameResult<T>>): Promise<T | null> => {
      setBusy(true);
      try {
        const result = await run();
        if (result.ok) {
          if (result.data && typeof result.data === "object" && "stateVersion" in result.data)
            accept(result.data as unknown as TableView);
          return result.data;
        }
        toast.error(t(result.error));
        void refresh();
        return null;
      } catch {
        toast.error(t("Couldn't reach Famora. Check your connection and try again."));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [accept, refresh, t],
  );

  /**
   * Plays a move. The same moveId goes with every retry, so a move whose
   * answer got lost on the way back is never played twice.
   */
  const play = useCallback(
    (move: unknown) => {
      const input = { tableId, expectedVersion: viewRef.current.stateVersion, moveId: newMoveId(), move };
      return act(async () => {
        for (let attempt = 1; ; attempt++)
          try {
            return await makeMove(input);
          } catch (error) {
            if (attempt >= MOVE_ATTEMPTS) throw error;
            await new Promise((resolve) => setTimeout(resolve, attempt * 700));
          }
      });
    },
    [act, tableId],
  );

  const clock = useMemo<GameClock>(() => ({ now: () => Date.now() + offset.current }), []);
  return { view, act, play, busy, refresh, clock, connection, lastError, keptOut };
}

export type TableControls = ReturnType<typeof useTable>;
