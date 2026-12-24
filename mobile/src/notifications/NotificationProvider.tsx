import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState } from 'react-native';
import { useAction, useClient } from '../client';
import { pushNative } from '../native';
import type { LiveNotifications, NotificationItem } from './common/settings';
import { NotificationContext, type Read } from './context';
import { checkIn, followAddress } from './phone';

const SHOWN_MS = 6000;

/** Keeps the badge live, and shows a short banner for what just happened. */
export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { api, session, supabase } = useClient();
  const action = useAction();
  const allowed = session?.permissions.includes('notifications.read');
  const userId = allowed ? session?.user.id : undefined;
  const [unread, setUnread] = useState<{ userId?: string; count: number }>({ count: 0 });
  const [revision, setRevision] = useState(0);
  const [banner, setBanner] = useState<NotificationItem | null>(null);
  const open = useRef<string | null>(null);
  // What this phone knows about. Null until the first answer: nothing in it is new.
  const seen = useRef<Set<string> | null>(null);
  const turn = useRef(0);
  const refreshNow = useRef<() => Promise<void>>(async () => {});

  const dismiss = useCallback(() => setBanner(null), []);
  const read = useCallback(
    async (which: Read) => {
      await action(
        'notifications-read',
        'id' in which ? which.id : undefined,
        undefined,
        'conversationId' in which ? which : undefined,
      );
      await refreshNow.current();
    },
    [action],
  );

  useEffect(() => {
    seen.current = null;
    setBanner(null);
    if (!userId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const mine = ++turn.current;
      let live: LiveNotifications;
      try {
        live = await api<LiveNotifications>('notifications/live');
      } catch {
        return; // Offline, or an older server: the next signal or visit catches up.
      }
      if (stopped || mine !== turn.current || !Array.isArray(live?.latest)) return;
      setUnread({ userId, count: live.unread });
      setRevision(current => current + 1);
      const known = seen.current;
      seen.current = new Set([...(known ?? []), ...live.latest.map(item => item.id)]);
      if (!known || AppState.currentState !== 'active') return;
      const fresh = live.latest.filter(item => !known.has(item.id));
      const here = open.current;
      if (here && fresh.some(item => item.conversationId === here))
        void read({ conversationId: here }).catch(() => {});
      const next = fresh.find(item => item.banner && item.conversationId !== here);
      if (next) setBanner(next);
    };
    refreshNow.current = refresh;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 200);
    };
    soon();
    const app = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      if (open.current) void read({ conversationId: open.current }).catch(() => {});
      soon();
    });
    const channel = supabase
      ?.channel(`user:${userId}:notifications`, { config: { private: true } })
      .on('broadcast', { event: 'change' }, soon)
      // After a reconnect, catch up on anything missed meanwhile.
      .subscribe(status => {
        if (!stopped && status === 'SUBSCRIBED') soon();
      });
    return () => {
      stopped = true;
      refreshNow.current = async () => {};
      clearTimeout(timer);
      app.remove();
      if (channel) void supabase?.removeChannel(channel);
    };
  }, [userId, supabase, api, read]);

  // The groups in Android's settings follow the member's language.
  const language = session?.user.language;
  useEffect(() => {
    if (!userId) return;
    let stop: (() => void) | undefined;
    let over = false;
    void checkIn(userId, action)
      .then(() => pushNative.state())
      .then(state => {
        if (!over && state.supported) stop = followAddress(action);
      })
      .catch(() => {}); // Offline, or an older server: the next start tries again.
    return () => {
      over = true;
      stop?.();
    };
  }, [userId, language, action]);

  useEffect(() => {
    if (!banner) return;
    let timer = setTimeout(dismiss, SHOWN_MS);
    let over = false;
    // Android lets people ask for more time to read messages.
    void AccessibilityInfo.getRecommendedTimeoutMillis?.(SHOWN_MS)
      ?.then(ms => {
        if (over || ms <= SHOWN_MS) return;
        clearTimeout(timer);
        timer = setTimeout(dismiss, ms);
      })
      .catch(() => {});
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [banner, dismiss]);

  const view = useCallback(
    (conversationId: string) => {
      open.current = conversationId;
      setBanner(current => (current?.conversationId === conversationId ? null : current));
      if (AppState.currentState === 'active') void read({ conversationId }).catch(() => {});
      return () => {
        if (open.current === conversationId) open.current = null;
      };
    },
    [read],
  );

  const count = userId && unread.userId === userId ? unread.count : 0;
  const value = useMemo(
    () => ({ unread: count, revision, banner, dismiss, read, view }),
    [count, revision, banner, dismiss, read, view],
  );
  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}
