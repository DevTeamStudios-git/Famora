import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { useAction, useClient } from '../client';
import {
  AWAY_AFTER_MS,
  BEAT_MS,
  type StatusChoice,
  type StatusSnapshot,
} from './common/status';
import { StatusContext } from './context';
import { deviceName, installId } from './device';

/** Reports that this phone is here, and keeps everyone's status fresh. */
export function StatusProvider({ children }: { children: React.ReactNode }) {
  const { session, supabase } = useClient();
  const action = useAction();
  const memberId = session?.memberId;
  const familyId = session?.family.id;
  const [known, setKnown] = useState<{ memberId?: string; statuses: StatusSnapshot } | null>(null);
  // Bumped by every answer and every choice, so a slow old answer never wins.
  const latest = useRef(0);
  const touched = useRef(Date.now());
  const beatNow = useRef<() => void>(() => {});

  const update = useCallback(
    (statuses: StatusSnapshot) => {
      latest.current++;
      setKnown(current =>
        current?.memberId === memberId &&
        JSON.stringify(current?.statuses) === JSON.stringify(statuses)
          ? current
          : { memberId, statuses },
      );
    },
    [memberId],
  );

  useEffect(() => {
    if (!memberId || !familyId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const beat = async () => {
      clearTimeout(timer);
      if (stopped) return;
      const foreground = AppState.currentState === 'active';
      // Android stops timers in the background; the server then sees the phone
      // as away, and as offline once it has been silent for 5 minutes.
      if (foreground) timer = setTimeout(beat, BEAT_MS);
      const turn = latest.current;
      try {
        const statuses = await action<StatusSnapshot>('status-beat', undefined, undefined, {
          install: await installId(),
          name: deviceName(),
          foreground,
          idle: Math.max(0, (Date.now() - touched.current) / 1000),
        });
        if (!stopped && turn === latest.current && statuses?.members) update(statuses);
      } catch {
        // No connection, or an older server: the next beat tries again.
      }
    };
    beatNow.current = () => void beat();
    touched.current = Date.now();
    void beat();
    const app = AppState.addEventListener('change', state => {
      if (state === 'active') touched.current = Date.now();
      if (state === 'active' || state === 'background') void beat();
    });
    const channel = supabase
      ?.channel(`family:${familyId}:activity`, { config: { private: true } })
      .on('broadcast', { event: 'status' }, () => {
        if (AppState.currentState !== 'active') return;
        // Everyone hears of a change at once: spread the questions out.
        clearTimeout(timer);
        timer = setTimeout(beat, 200 + Math.random() * 1300);
      })
      .subscribe();
    return () => {
      stopped = true;
      beatNow.current = () => {};
      clearTimeout(timer);
      app.remove();
      if (channel) void supabase?.removeChannel(channel);
    };
  }, [memberId, familyId, supabase, action, update]);

  const choose = useCallback(
    async (choice: StatusChoice) => {
      update(
        await action<StatusSnapshot>('status-set', undefined, undefined, {
          ...choice,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      );
    },
    [action, update],
  );
  const statuses = memberId && known?.memberId === memberId ? known.statuses : null;
  const value = useMemo(() => ({ statuses, choose }), [statuses, choose]);
  return (
    <StatusContext.Provider value={value}>
      <View
        style={{ flex: 1 }}
        // Only watches touches go by; it never takes one.
        onStartShouldSetResponderCapture={() => {
          const back = Date.now() - touched.current >= AWAY_AFTER_MS;
          touched.current = Date.now();
          if (back) beatNow.current();
          return false;
        }}
      >
        {children}
      </View>
    </StatusContext.Provider>
  );
}
