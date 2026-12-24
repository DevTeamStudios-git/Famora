import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { playTones, secureStorage } from '../../native';
import { TABLE_CUES, type TableCue } from '../../table';

const KEY = 'famora.tableSound';
let on = true;
let loaded = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Sounds at game tables: on unless muted on this phone. */
export function useTableSound(): [boolean, (next: boolean) => void] {
  const value = useSyncExternalStore(subscribe, () => on);
  useEffect(() => {
    if (loaded) return;
    loaded = true;
    void (async () => {
      try {
        on = (await secureStorage.getItem(KEY)) !== 'off';
        tell();
      } catch {
        // Nothing saved: sounds stay on.
      }
    })();
  }, []);
  const set = (next: boolean) => {
    on = next;
    loaded = true;
    tell();
    void (async () => {
      try {
        await secureStorage.setItem(KEY, next ? 'on' : 'off');
      } catch {
        // The choice then lasts until the app closes.
      }
    })();
  };
  return [value, set];
}

/** Silent when muted, or when the app is not on screen. */
export function playCue(cue: TableCue) {
  if (on && AppState.currentState !== 'background') playTones(TABLE_CUES[cue]);
}
