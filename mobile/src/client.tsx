import 'react-native-url-polyfill/auto';
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
} from 'react';
import { AppState, Linking } from 'react-native';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { secureStorage, createPKCE } from './native';
import { leavePhone } from './notifications/phone';
import { leaveTools } from './personal/native';
import { installId } from './status/device';
import { API_BASE_URL } from './generated/config';
import { serverAddress } from './model';
import type {
  AppSession,
  GameRealtimeSignal,
  GameCategories,
  GameQuiz,
  GameQuizDetail,
  QuizSharing,
  GameSessionView,
  GameResults,
} from './types';

import type { SlideMedia } from './games/types';
import type { EnterTarget } from './table';
import { getLocale, setLocale, t } from './i18n';
type Client = {
  api: <T>(path: string, options?: RequestInit) => Promise<T>;
  session: AppSession | null;
  loading: boolean;
  error: string;
  server: string;
  connect: (base: string) => Promise<void>;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  supabase: SupabaseClient | null;
  /** Runs a game action (game-quiz-*, game-session-*); resolves with its data. */
  gameAction: <T>(
    action: string,
    id?: string,
    data?: Record<string, unknown>,
    value?: string,
  ) => Promise<T>;
  /**
   * Listens for a game's payload-light signals on its private channel, and
   * fires an APP_FOREGROUND signal when the app comes back, so the screen
   * re-reads its session. Returns the unsubscribe function.
   */
  subscribeGameSession: (
    sessionId: string,
    onSignal: (signal: GameRealtimeSignal) => void,
  ) => () => void;
  /** The same for a Chess or UNO table (`game:{id}`). */
  subscribeTable: (tableId: string, onSignal: (signal: GameRealtimeSignal) => void) => () => void;
  games: {
    library: (filter?: {
      search?: string;
      category?: string;
    }) => Promise<{ items: GameQuiz[] }>;
    quiz: (quizId: string) => Promise<GameQuizDetail>;
    /** The builder's copy, with the answers (creator or moderator only). */
    edit: (quizId: string) => Promise<GameQuizDetail>;
    categories: () => Promise<GameCategories>;
    sharing: (quizId: string) => Promise<QuizSharing>;
    /** Uploads a cover or question image; resolves with its path and a link. */
    uploadImage: (file: {
      uri: string;
      name: string;
      type: string;
    }) => Promise<{ path: string; url: string }>;
    recent: () => Promise<{ items: unknown[]; active: unknown[] }>;
    session: (sessionId: string) => Promise<GameSessionView>;
    results: (sessionId: string) => Promise<GameResults>;
    /** Looks a code up before joining (open, locked, full…). */
    /** Links to the live slide's image, puzzle pictures or uploaded video. */
    media: (sessionId: string) => Promise<SlideMedia>;
    /** Uploads an MP4 or WebM (up to 50 MB) straight to the family's storage. */
    uploadVideo: (file: {
      uri: string;
      name: string;
      type: string;
      size: number;
    }) => Promise<{ path: string; url: string }>;
    check: (code: string) => Promise<unknown>;
    /** What a code opens: a quiz or a table. Joins nothing. */
    enter: (code: string) => Promise<EnterTarget>;
    /** My saved Quizora character, or null. */
    avatar: () => Promise<{ avatar: unknown }>;
  };
};
const ClientContext = createContext<Client | null>(null);
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** A stable code for failures with their own screen (e.g. LOCKED). */
    readonly reason?: string,
    /** Publish problems a quiz still has (questionIndex, field, message…). */
    readonly issues?: unknown[],
  ) {
    super(message);
  }
}
async function fetchWithTimeout(url: string, options: RequestInit = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (problem) {
    if (problem instanceof Error && problem.name === 'AbortError')
      throw new Error(
        t('Could not reach Famora. Check your connection and try again.'),
      );
    throw problem;
  } finally {
    clearTimeout(timer);
  }
}
const cache = new Map<string, unknown>();
const watchers = new Map<string, Set<() => void>>();
export function setCached<T>(path: string, value: T) {
  cache.set(path, value);
  watchers.get(path)?.forEach(fn => fn());
}
export function getCached<T>(path: string) {
  return cache.get(path) as T | undefined;
}
function clearCache() {
  cache.clear();
  watchers.forEach(set => set.forEach(fn => fn()));
}
export function ClientProvider({ children }: { children: React.ReactNode }) {
  const [server, setServer] = useState(API_BASE_URL);
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [session, setSession] = useState<AppSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const alive = useRef(true);
  const baseRef = useRef(server);
  const clientRef = useRef<SupabaseClient | null>(null);
  const authSubscription = useRef<(() => void) | null>(null);
  const userIdRef = useRef<string | null>(null);
  const handledCodes = useRef(new Set<string>());
  const gameResyncs = useRef(new Set<() => void>());
  const pendingURL = useRef<string | null>(null);
  const authConfig = useRef<{
    supabaseUrl: string;
    supabaseKey: string;
  } | null>(null);
  const sessionRefresh = useRef<() => Promise<void>>(async () => {});
  const api = useCallback(
    async <T,>(path: string, options: RequestInit = {}): Promise<T> => {
      const auth = clientRef.current;
      const origin = baseRef.current;
      const token = (await auth?.auth.getSession())?.data.session?.access_token;
      if (!token) throw new Error(t('Please sign in to continue.'));
      if (auth !== clientRef.current || origin !== baseRef.current)
        throw new Error(t('The server connection changed. Please retry.'));
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25000);
      try {
        const response = await fetch(`${origin}/api/mobile/${path}`, {
          ...options,
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${token}`,
            // The server answers in this language (errors, labels).
            'X-Famora-Locale': getLocale(),
            // This version can show every Quizora slide type.
            'X-Famora-Slides': '1',
            ...options.headers,
          },
        });
        const result = await response.json();
        if (auth !== clientRef.current || origin !== baseRef.current)
          throw new Error(t('The server connection changed. Please retry.'));
        if (!response.ok || result?.error || result?.ok === false) {
          if (path !== 'session' && [401, 403].includes(response.status))
            void sessionRefresh.current();
          throw new ApiError(
            typeof result.error === 'string'
              ? result.error
              : 'Could not complete the request.',
            response.status,
            typeof result.reason === 'string' ? result.reason : undefined,
            Array.isArray(result.issues) ? result.issues : undefined,
          );
        }
        return result as T;
      } catch (problem) {
        if (problem instanceof Error && problem.name === 'AbortError')
          throw new Error(
            t(
              'The server took too long to respond. Your previous data is still available. Pull down to retry.',
            ),
          );
        throw problem;
      } finally {
        clearTimeout(timeout);
      }
    },
    [],
  );
  const refreshSession = useCallback(async () => {
    const current = clientRef.current;
    if (!(await current?.auth.getSession())?.data.session) {
      setSession(null);
      return;
    }
    try {
      const result = await api<AppSession>('session');
      if (alive.current) {
        setSession(result);
        setError('');
      }
    } catch (problem) {
      if (alive.current) {
        if (
          problem instanceof ApiError &&
          [401, 403].includes(problem.status)
        ) {
          setSession(null);
          clearCache();
        }
        setError(
          problem instanceof Error
            ? problem.message
            : t('Could not load your family.'),
        );
      }
    }
  }, [api]);
  useEffect(() => {
    sessionRefresh.current = refreshSession;
  }, [refreshSession]);
  const connect = useCallback(
    async (base: string) => {
      const normalized = serverAddress(base);
      setLoading(true);
      setError('');
      try {
        if (clientRef.current && normalized !== baseRef.current) {
          await clientRef.current.auth.signOut({ scope: 'local' });
          authSubscription.current?.();
          clientRef.current.auth.stopAutoRefresh();
          clientRef.current = null;
          setSupabase(null);
          setSession(null);
          userIdRef.current = null;
          clearCache();
        }
        const response = await fetchWithTimeout(
          `${normalized}/api/mobile/config`,
        );
        if (!response.ok)
          throw new Error(
            t(
              'This server does not have the Famora mobile API. Deploy the latest Famora version, then retry.',
            ),
          );
        const config = (await response.json()) as {
          supabaseUrl: string;
          supabaseKey: string;
        };
        if (!config.supabaseUrl?.startsWith('https://') || !config.supabaseKey)
          throw new Error(
            t('The server is missing its sign-in configuration.'),
          );
        config.supabaseUrl = serverAddress(config.supabaseUrl);
        authSubscription.current?.();
        clientRef.current?.auth.stopAutoRefresh();
        clearCache();
        const auth = createClient(config.supabaseUrl, config.supabaseKey, {
          auth: {
            storage: secureStorage,
            autoRefreshToken: true,
            persistSession: true,
            detectSessionInUrl: false,
            flowType: 'pkce',
          },
        });
        baseRef.current = normalized;
        clientRef.current = auth;
        authConfig.current = config;
        setServer(normalized);
        setSupabase(auth);
        setSession(null);
        await secureStorage.setItem('famora.apiBase', normalized);
        const { data } = auth.auth.onAuthStateChange((_event, next) => {
          if (next?.user.id !== userIdRef.current) {
            clearCache();
            setSession(null);
            userIdRef.current = next?.user.id || null;
          }
          if (!next) {
            setSession(null);
            clearCache();
          } else
            setTimeout(() => {
              void refreshSession();
            }, 0);
        });
        authSubscription.current = () => data.subscription.unsubscribe();
        auth.auth.startAutoRefresh();
        await refreshSession();
      } catch (problem) {
        setError(
          problem instanceof Error
            ? problem.message
            : t('Could not connect to Famora.'),
        );
        throw problem;
      } finally {
        setLoading(false);
      }
    },
    [refreshSession],
  );
  useEffect(() => {
    alive.current = true;
    void secureStorage
      .getItem('famora.apiBase')
      .then(saved => connect(saved || API_BASE_URL))
      .catch(() => {});
    return () => {
      alive.current = false;
      authSubscription.current?.();
      clientRef.current?.auth.stopAutoRefresh();
    };
  }, [connect]);
  useEffect(() => {
    const app = AppState.addEventListener('change', state => {
      if (state === 'active') {
        clientRef.current?.auth.startAutoRefresh();
        void refreshSession();
        gameResyncs.current.forEach(resync => resync());
      } else clientRef.current?.auth.stopAutoRefresh();
    });
    const process = async (url: string) => {
      try {
        const callback = new URL(url);
        if (
          callback.protocol !== 'famora:' ||
          callback.hostname !== 'auth' ||
          callback.pathname !== '/callback' ||
          callback.username ||
          callback.password
        )
          return;
        const code = callback.searchParams.get('code');
        const auth = clientRef.current;
        if (!auth) {
          pendingURL.current = url;
          return;
        }
        if (!code)
          throw new Error(
            callback.searchParams.get('error') ||
              t('Sign-in did not return a code.'),
          );
        if (handledCodes.current.has(code)) return;
        handledCodes.current.add(code);
        const verifier = await secureStorage.getItem('famora.pkce');
        if (!verifier)
          throw new Error(t('This sign-in has expired. Please start again.'));
        {
          const config = authConfig.current;
          if (!config)
            throw new Error(t('Please connect to your Famora server first.'));
          const tokenResponse = await fetchWithTimeout(
            `${config.supabaseUrl}/auth/v1/token?grant_type=pkce`,
            {
              method: 'POST',
              headers: {
                apikey: config.supabaseKey,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                auth_code: code,
                code_verifier: verifier,
              }),
            },
          );
          const tokens = await tokenResponse.json();
          if (!tokenResponse.ok)
            throw new Error(
              tokens.msg ||
                tokens.error_description ||
                t('Sign-in could not be completed.'),
            );
          const applied = await auth.auth.setSession({
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
          });
          if (applied.error) throw applied.error;
        }
        await secureStorage.removeItem('famora.pkce');
        await refreshSession();
      } catch (problem) {
        setError(
          problem instanceof Error ? problem.message : t('Could not sign in.'),
        );
      }
    };
    const links = Linking.addEventListener('url', ({ url }) => {
      void process(url);
    });
    if (pendingURL.current) {
      const queued = pendingURL.current;
      pendingURL.current = null;
      void process(queued);
    }
    void Linking.getInitialURL().then(url => {
      if (url) void process(url);
    });
    return () => {
      app.remove();
      links.remove();
    };
  }, [refreshSession, supabase]);
  const login = async () => {
    setError('');
    if (!clientRef.current) {
      await connect(server);
      if (!clientRef.current) return;
    }
    const result = await createPKCE();
    await secureStorage.setItem('famora.pkce', result.verifier);
    await Linking.openURL(
      `${baseRef.current}/auth/mobile?challenge=${encodeURIComponent(
        result.challenge,
      )}`,
    );
  };
  const gameAction = useCallback(
    <T,>(
      action: string,
      id?: string,
      data?: Record<string, unknown>,
      value?: string,
    ) =>
      api<T>('action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, id, data, value }),
      }),
    [api],
  );
  const subscribeTopic = useCallback(
    (topic: string, onSignal: (signal: GameRealtimeSignal) => void) => {
      const auth = clientRef.current;
      if (!auth) return () => {};
      let disposed = false;
      const channel = auth.channel(topic, { config: { private: true } });
      const resync = () =>
        onSignal({ event: 'APP_FOREGROUND', stateVersion: -1 });
      gameResyncs.current.add(resync);
      channel.on('broadcast', { event: '*' }, ({ payload }) => {
        if (
          !disposed &&
          payload &&
          typeof payload.event === 'string' &&
          typeof payload.stateVersion === 'number'
        )
          onSignal(payload as GameRealtimeSignal);
      });
      void auth.auth.getSession().then(({ data }) => {
        if (disposed) return;
        if (data.session) void auth.realtime.setAuth(data.session.access_token);
        channel.subscribe();
      });
      return () => {
        disposed = true;
        gameResyncs.current.delete(resync);
        void auth.removeChannel(channel);
      };
    },
    [],
  );
  const subscribeGameSession = useCallback<Client['subscribeGameSession']>(
    (sessionId, onSignal) => subscribeTopic(`quiz:${sessionId}`, onSignal),
    [subscribeTopic],
  );
  const subscribeTable = useCallback<Client['subscribeTable']>(
    (tableId, onSignal) => subscribeTopic(`game:${tableId}`, onSignal),
    [subscribeTopic],
  );
  const games = {
    library: (filter: { search?: string; category?: string } = {}) => {
      const query = new URLSearchParams();
      if (filter.search?.trim()) query.set('search', filter.search.trim());
      if (filter.category) query.set('category', filter.category);
      const suffix = query.toString();
      return api<{ items: GameQuiz[] }>(
        `games/library${suffix ? `?${suffix}` : ''}`,
      );
    },
    quiz: (quizId: string) =>
      api<GameQuizDetail>(`games/quiz/${encodeURIComponent(quizId)}`),
    edit: (quizId: string) =>
      api<GameQuizDetail>(`games/edit/${encodeURIComponent(quizId)}`),
    categories: () => api<GameCategories>('games/categories'),
    sharing: (quizId: string) =>
      api<QuizSharing>(`games/sharing/${encodeURIComponent(quizId)}`),
    uploadImage: (file: { uri: string; name: string; type: string }) => {
      const form = new FormData();
      form.append('file', file as unknown as Blob);
      return api<{ path: string; url: string }>('games-image', {
        method: 'POST',
        body: form,
      });
    },
    recent: () => api<{ items: unknown[]; active: unknown[] }>('games/recent'),
    session: (sessionId: string) =>
      api<GameSessionView>(`games/session/${encodeURIComponent(sessionId)}`),
    results: (sessionId: string) =>
      api<GameResults>(`games/results/${encodeURIComponent(sessionId)}`),
    media: (sessionId: string) =>
      api<SlideMedia>(`games/media/${encodeURIComponent(sessionId)}`),
    uploadVideo: async (file: {
      uri: string;
      name: string;
      type: string;
      size: number;
    }) => {
      // The server picks the path and hands out a one-time address; the file
      // itself is too big to pass through it.
      const ticket = await gameAction<{ path: string; signedUrl: string }>(
        'game-video-upload',
        undefined,
        { contentType: file.type, size: file.size },
      );
      const form = new FormData();
      form.append('cacheControl', '3600');
      form.append('', {
        uri: file.uri,
        name: file.name,
        type: file.type,
      } as unknown as Blob);
      const sent = await fetch(ticket.signedUrl, { method: 'PUT', body: form });
      if (!sent.ok)
        throw new Error(t('The video could not be uploaded. Please try again.'));
      return gameAction<{ path: string; url: string }>(
        'game-video-confirm',
        undefined,
        { path: ticket.path },
      );
    },
    check: (code: string) =>
      api<unknown>(`games/check/${encodeURIComponent(code)}`),
    enter: (code: string) => api<EnterTarget>(`games/enter/${encodeURIComponent(code)}`),
    avatar: () => api<{ avatar: unknown }>('games/avatar'),
  };
  const logout = async () => {
    await leavePhone();
    await leaveTools();
    // Shows as offline at once instead of in 5 minutes. Never holds it up.
    await Promise.race([
      installId()
        .then(value => gameAction('status-leave', undefined, undefined, value))
        .catch(() => {}),
      new Promise<void>(done => setTimeout(() => done(), 3000)),
    ]);
    await clientRef.current?.auth.signOut();
    setSession(null);
    clearCache();
  };
  // Follow the account's language. Server-translated data (screen labels,
  // settings) was fetched in the old language, so drop it and reload.
  const accountLanguage = session?.user.language;
  useEffect(() => {
    if (!accountLanguage || accountLanguage === getLocale()) return;
    setLocale(accountLanguage);
    if (accountLanguage !== getLocale()) return; // unsupported language
    clearCache();
    refreshSession().catch(() => {});
  }, [accountLanguage, refreshSession]);
  return (
    <ClientContext.Provider
      value={{
        api,
        session,
        loading,
        error,
        server,
        connect,
        login,
        logout,
        refreshSession,
        supabase,
        gameAction,
        subscribeGameSession,
        subscribeTable,
        games,
      }}
    >
      {children}
    </ClientContext.Provider>
  );
}
export function useClient() {
  const client = useContext(ClientContext);
  if (!client) throw new Error('ClientProvider is missing.');
  return client;
}
export function useResource<T>(path: string | null, interval = 0) {
  const { api } = useClient();
  const [, render] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    if (!path) return;
    const request = ++generation.current;
    setLoading(true);
    try {
      const data = await api<T>(path);
      if (request === generation.current) {
        setCached(path, data);
        setError('');
      }
    } catch (problem) {
      if (request === generation.current)
        setError(
          problem instanceof Error ? problem.message : t('Could not refresh.'),
        );
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [api, path]);
  useEffect(() => {
    if (!path) return;
    let set = watchers.get(path);
    if (!set) {
      set = new Set();
      watchers.set(path, set);
    }
    const listener = () => render(n => n + 1);
    set.add(listener);
    void refresh();
    const timer = interval
      ? setInterval(() => {
          if (AppState.currentState === 'active') void refresh();
        }, interval)
      : undefined;
    return () => {
      // A counter, not a view: the latest value is the one to move on from.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      generation.current++;
      set?.delete(listener);
      if (timer) clearInterval(timer);
    };
  }, [path, refresh, interval]);
  return {
    data: path ? getCached<T>(path) : undefined,
    loading,
    error,
    refresh,
  };
}
export function useAction() {
  const { api } = useClient();
  return useCallback(
    <T,>(
      action: string,
      id?: string,
      value?: string,
      data?: Record<string, unknown>,
    ) =>
      api<T>('action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, id, value, data }),
      }),
    [api],
  );
}
