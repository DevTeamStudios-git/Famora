import { useMemo } from 'react';
import { readSettings, writeSetting, type SettingDefs, type SettingValue, type SettingValues } from './common/settings';
import type { LocalRecord, RecordData } from './common/records';
import { usePhoneStore, useRecords } from './PersonalProvider';

// The same ids as in src/components/tools/provider.tsx.
export const FIRST_PROFILE = '00000000-0000-4000-8000-000000000001';
export const PROFILE_STATE = '00000000-0000-4000-8000-000000000002';

type Saved = LocalRecord & { data: RecordData };
/** The profile of settings the member uses now, on every device. */
export function activeProfile(state: Saved[], profiles: Saved[]): { id: string; data: RecordData } {
  const chosen = state.find(row => row.id === PROFILE_STATE)?.data.profile;
  return (
    profiles.find(row => row.id === chosen) ??
    profiles.find(row => row.id === FIRST_PROFILE) ?? { id: FIRST_PROFILE, data: {} }
  );
}

/** The settings a tool described, shared with the web, and the way to change them. */
export function useToolSettings<const T extends SettingDefs>(defs: T) {
  const store = usePhoneStore();
  const state = useRecords('suite', 'state');
  const profiles = useRecords('suite', 'profile');
  const { id, data } = useMemo(() => activeProfile(state ?? [], profiles ?? []), [state, profiles]);
  const values = useMemo(() => readSettings(defs, data), [defs, data]);
  const set = <K extends keyof T & string>(key: K, value: SettingValues<T>[K]) =>
    store?.edit([
      {
        id,
        tool: 'suite',
        kind: 'profile',
        change: current => writeSetting(defs, current ?? {}, key, value as SettingValue),
      },
    ]) ?? Promise.resolve();
  return { values, set };
}
