import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, useClient } from '../../client';
import { HEARTBEAT_MS, isNewerView, newMoveId, type TableView } from '../../table';
import { notifyError } from '../../ui';
import { isKeptOut } from '../players';

const DEBOUNCE_MS = 80;
const DEADLINE_SLACK_MS = 250;
/** Android warns about longer timers; the heartbeat covers the rest. */
const MAX_TIMER_MS = 10 * 60_000;
const MOVE_ATTEMPTS = 3;

/**
 * Keeps one table in sync: a first read, then another after every realtime
 * signal, when the app comes back, on a timer and when a deadline passes.
 * Leaving the screen changes nothing: the next visit reads the same game.
 */
export function useTable(tableId: string) {
  const { api, gameAction, subscribeTable } = useClient();
  const [view, setView] = useState<TableView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [keptOut, setKeptOut] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const viewRef = useRef<TableView | null>(null);
  const offset = useRef(0);
  const inFlight = useRef(false);
  const queued = useRef(false);

  const accept = useCallback((next: TableView) => {
    if (!isNewerView(next, viewRef.current)) return;
    offset.current = Date.parse(next.serverNow) - Date.now();
    viewRef.current = next;
    setView(next);
  }, []);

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
        accept(await api<TableView>(`games/tables/${encodeURIComponent(tableId)}`));
        setError(null);
        setKeptOut(null);
      } while (queued.current);
    } catch (problem) {
      if (problem instanceof ApiError && isKeptOut(problem.reason)) setKeptOut(problem.message);
      else setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      inFlight.current = false;
    }
  }, [api, tableId, accept]);

  useEffect(() => {
    void refresh();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeTable(tableId, signal => {
      const shown = viewRef.current?.stateVersion ?? -1;
      if (signal.stateVersion >= 0 && signal.stateVersion < shown) return;
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), DEBOUNCE_MS);
    });
    const heartbeat = setInterval(() => void refresh(), HEARTBEAT_MS);
    return () => {
      clearTimeout(timer);
      clearInterval(heartbeat);
      unsubscribe();
    };
  }, [tableId, refresh, subscribeTable]);

  const deadlineAt = view?.deadlineAt;
  const stateVersion = view?.stateVersion;
  useEffect(() => {
    if (!deadlineAt) return;
    const wait = Date.parse(deadlineAt) + DEADLINE_SLACK_MS - (Date.now() + offset.current);
    if (wait > MAX_TIMER_MS) return;
    const timer = setTimeout(() => void refresh(), Math.max(0, wait));
    return () => clearTimeout(timer);
  }, [deadlineAt, stateVersion, refresh]);

  /** Runs one action and shows its answer at once; null when it was refused. */
  const act = useCallback(
    async <T,>(action: string, data: Record<string, unknown> = {}): Promise<T | null> => {
      setBusy(true);
      try {
        for (let attempt = 1; ; attempt++)
          try {
            const result = await gameAction<T>(`game-table-${action}`, tableId, data);
            if (result && typeof result === 'object' && 'stateVersion' in result)
              accept(result as unknown as TableView);
            return result;
          } catch (problem) {
            // Only a move carries an ID that makes sending it again safe.
            if (problem instanceof ApiError || !data.moveId || attempt >= MOVE_ATTEMPTS) throw problem;
            await new Promise<void>(resolve => setTimeout(() => resolve(), attempt * 700));
          }
      } catch (problem) {
        notifyError(problem);
        void refresh();
        return null;
      } finally {
        setBusy(false);
      }
    },
    [gameAction, tableId, accept, refresh],
  );

  const play = useCallback(
    (move: unknown) =>
      act<TableView>('move', {
        expectedVersion: viewRef.current?.stateVersion ?? 0,
        moveId: newMoveId(),
        move,
      }),
    [act],
  );

  const now = useCallback(() => Date.now() + offset.current, []);
  return { view, error, keptOut, busy, refresh, act, play, now };
}

/** What a game's board needs once the table has loaded. */
export type TableControls = Omit<ReturnType<typeof useTable>, 'view'> & { view: TableView };
