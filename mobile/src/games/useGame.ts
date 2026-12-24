import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, useClient } from '../client';
import { isKeptOut } from './players';
import type { SessionView } from './types';

const HEARTBEAT_MS = 15_000;
const DEBOUNCE_MS = 120;

/**
 * Keeps one live game in sync: the first read, then a re-read after every
 * realtime signal (debounced), when the app returns to the foreground, and
 * every 15 seconds as a safety net. Older views never replace newer ones.
 */
export function useGame(sessionId: string) {
  const { games, gameAction, subscribeGameSession } = useClient();
  const [view, setView] = useState<SessionView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [keptOut, setKeptOut] = useState<string | null>(null);
  const viewRef = useRef<SessionView | null>(null);
  const offset = useRef(0);
  const inFlight = useRef(false);
  const queued = useRef(false);

  const accept = useCallback((next: SessionView) => {
    if (viewRef.current && next.stateVersion < viewRef.current.stateVersion)
      return;
    offset.current = Date.parse(next.timing.serverNow) - Date.now();
    viewRef.current = next;
    setView(next);
  }, []);

  const refresh = useCallback(async () => {
    if (inFlight.current) {
      queued.current = true;
      return;
    }
    inFlight.current = true;
    try {
      do {
        queued.current = false;
        accept((await games.session(sessionId)) as unknown as SessionView);
        setError(null);
        setKeptOut(null);
      } while (queued.current);
    } catch (problem) {
      if (problem instanceof ApiError && isKeptOut(problem.reason)) setKeptOut(problem.message);
      else setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      inFlight.current = false;
    }
    // games.session is recreated each render; the session id is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, accept]);

  useEffect(() => {
    void refresh();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeGameSession(sessionId, signal => {
      if (viewRef.current && signal.stateVersion >= 0 && signal.stateVersion < viewRef.current.stateVersion)
        return;
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), DEBOUNCE_MS);
    });
    const heartbeat = setInterval(() => void refresh(), HEARTBEAT_MS);
    return () => {
      clearTimeout(timer);
      clearInterval(heartbeat);
      unsubscribe();
    };
  }, [sessionId, refresh, subscribeGameSession]);

  /** Re-reads when a deadline passes (auto reveal, auto advance). */
  const questionEndsAt = view?.timing.questionEndsAt;
  const phaseEndsAt = view?.timing.phaseEndsAt;
  useEffect(() => {
    const targets = [questionEndsAt, phaseEndsAt]
      .filter((value): value is string => !!value)
      .map(value => Date.parse(value) - (Date.now() + offset.current) + 250)
      .filter(ms => ms > 0 && ms < 10 * 60_000);
    if (!targets.length) return;
    const timer = setTimeout(() => void refresh(), Math.min(...targets));
    return () => clearTimeout(timer);
  }, [questionEndsAt, phaseEndsAt, refresh]);

  /** Runs a game action and shows its fresh view right away. */
  const act = useCallback(
    async (action: string, data: Record<string, unknown> = {}) => {
      const result = await gameAction<SessionView>(action, sessionId, data);
      if (result && typeof result === 'object' && 'stateVersion' in result)
        accept(result);
      else void refresh();
      return result;
    },
    [gameAction, sessionId, accept, refresh],
  );

  /** The server's clock, so countdowns agree across devices. */
  const now = useCallback(() => Date.now() + offset.current, []);
  return { view, error, keptOut, refresh, act, now };
}

/** Whole seconds left until `endsAt` on the server clock; null if none. */
export function useSecondsLeft(endsAt: string | null | undefined, now: () => number) {
  const compute = useCallback(
    () =>
      endsAt ? Math.max(0, Math.ceil((Date.parse(endsAt) - now()) / 1000)) : null,
    [endsAt, now],
  );
  const [left, setLeft] = useState(compute);
  useEffect(() => {
    setLeft(compute());
    if (!endsAt) return;
    const timer = setInterval(() => setLeft(compute()), 250);
    return () => clearInterval(timer);
  }, [endsAt, compute]);
  return left;
}
