import React, { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { ApiError, useClient } from '../client';
import { ringWords } from '../clock/native';
import { useLocale } from '../i18n';
import { installId } from '../status/device';
import type { LocalRecord, RecordData, SyncResponse, ToolKey } from './common/records';
import { CLOCK_SETTINGS } from './common/clock-settings';
import { SUITE_SETTINGS, readSettings } from './common/settings';
import { diskOf, toolsNative } from './native';
import { activeProfile } from './settings';
import { PhoneStore } from './store';

const StoreContext = createContext<PhoneStore | null>(null);
/** Every minute while the app is open, as on the web. */
const EVERY = 60_000;

/** The settings an alarm needs while the app is closed. */
async function ringSettings(store: PhoneStore) {
  const { data } = activeProfile(await store.list('suite', 'state'), await store.list('suite', 'profile'));
  return { format: readSettings(SUITE_SETTINGS, data).timeFormat, volume: readSettings(CLOCK_SETTINGS, data)['clock.volume'] };
}

/**
 * Keeps the member's personal tools on this phone and in step with their other
 * devices. Alarms ring from what is saved here, without the app or a connection.
 */
export function PersonalProvider({ children }: { children: React.ReactNode }) {
  const { api, session, loading } = useClient();
  const locale = useLocale();
  const [kept, setKept] = useState<string | null>(null);
  const user = session?.user.id ?? kept;
  const [store, setStore] = useState<PhoneStore | null>(null);

  // Without a connection there is no session, but the alarms are here all the same.
  const signedIn = !!session;
  useEffect(() => {
    if (signedIn || loading) return setKept(null);
    let current = true;
    toolsNative?.member().then(
      member => current && setKept(member),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [signedIn, loading]);

  useEffect(() => {
    if (!user || !toolsNative) return;
    const opened = new PhoneStore(
      diskOf(toolsNative, user),
      request =>
        api<SyncResponse>('tools-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Famora-User': user },
          body: JSON.stringify(request),
        }),
      error => error instanceof ApiError,
    );
    setStore(opened);
    void opened.sync();
    const sync = () => {
      if (AppState.currentState === 'active') void opened.sync();
    };
    const timer = setInterval(sync, EVERY);
    const app = AppState.addEventListener('change', sync);
    return () => {
      clearInterval(timer);
      app.remove();
      opened.close();
      setStore(null);
    };
  }, [api, user]);

  // Whose alarms ring here, and the words and clock they ring with.
  useEffect(() => {
    if (!store || !user) return;
    let told = '';
    let current = true;
    const tell = async () => {
      const { format, volume } = await ringSettings(store);
      const next = `${format} ${volume}`;
      if (!current || told === next) return;
      told = next;
      await toolsNative?.open(user, await installId(), format, volume, JSON.stringify(ringWords()));
    };
    const start = () => void tell().catch(() => (told = '')); // The next change tries again.
    start();
    const stop = store.subscribe(start);
    return () => {
      current = false;
      stop();
    };
  }, [store, user, locale]);

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

/** Null until it is known whose tools these are. */
export const usePhoneStore = () => useContext(StoreContext);

type Saved = LocalRecord & { data: RecordData };
/** Saved records of one kind, up to date with every change; undefined while they load. */
export function useRecords(tool: ToolKey, kind: string): Saved[] | undefined {
  const store = usePhoneStore();
  const version = useSyncExternalStore(
    store?.subscribe ?? noStore,
    () => store?.version ?? 0,
  );
  const [records, setRecords] = useState<Saved[]>();
  useEffect(() => {
    let current = true;
    store?.list(tool, kind).then(
      rows => current && setRecords(rows),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [store, tool, kind, version]);
  return records;
}
const noStore = () => () => {};
