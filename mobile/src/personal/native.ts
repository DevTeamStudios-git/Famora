import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import type { LocalRecord } from './common/records';

/** ToolsNativeModule.kt: the records of the personal tools on this phone, and its alarm clock. */
type Native = {
  open(user: string, device: string, timeFormat: string, volume: number, words: string): Promise<void>;
  leave(): Promise<void>;
  member(): Promise<string | null>;
  list(user: string, tool: string, kind: string): Promise<string>;
  find(user: string, ids: string): Promise<string>;
  waiting(user: string, limit: number): Promise<string>;
  write(user: string, rows: string, cursor: number): Promise<boolean>;
  clockState(): Promise<string>;
  openClockSetting(name: string): Promise<void>;
  previewSound(sound: string, volume: number): Promise<void>;
  /** JSON of { ms, cut, parts }; rejects with the code UNREADABLE or SILENT. */
  readSound(uri: string, partBytes: number): Promise<string>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
};
/** Null in a build without it, such as the one for iOS. */
export const toolsNative: Native | null =
  Platform.OS === 'android' ? NativeModules.FamoraTools ?? null : null;

/** A record and what it was worked out from; see ToolDatabase.write. */
export type Write = LocalRecord & { was?: Pick<LocalRecord, 'rev' | 'editedAt'> };
export type Disk = {
  list(tool: string, kind: string): Promise<LocalRecord[]>;
  find(ids: string[]): Promise<LocalRecord[]>;
  waiting(limit: number): Promise<{ rows: LocalRecord[]; count: number; cursor: number }>;
  /** False, and nothing saved, when a record has changed since it was read. */
  write(rows: Write[], cursor?: number): Promise<boolean>;
  /** Changes made without the app, like an alarm from another device. */
  watch(tell: () => void): () => void;
};
export function diskOf(native: Native, user: string): Disk {
  return {
    list: async (tool, kind) => JSON.parse(await native.list(user, tool, kind)),
    find: async ids => JSON.parse(await native.find(user, JSON.stringify(ids))),
    waiting: async limit => JSON.parse(await native.waiting(user, limit)),
    write: (rows, cursor = -1) => native.write(user, JSON.stringify(rows), cursor),
    watch: tell => {
      const emitter = new NativeEventEmitter(native as never);
      const subscription = emitter.addListener('FamoraToolsChanged', tell);
      return () => subscription.remove();
    },
  };
}

/** Before signing out. Never fails: signing out must always work. */
export async function leaveTools() {
  try {
    await toolsNative?.leave();
  } catch {
    // Nothing was kept.
  }
}
