"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import type { LocalRecord, RecordData, SyncRequest, SyncResponse, ToolKey } from "@/lib/tools/records";
import { SyncFailure, ToolStore, type StoreStatus } from "@/lib/tools/store";
import {
  SUITE_SETTINGS, lookOf, readSettings, resetSection, writeSetting,
  type Look, type SettingDefs, type SettingValue, type SettingValues, type SuiteSettings,
} from "@/lib/tools/settings";
import { tapFeedback } from "@/components/tools/feedback";

// The same on every device of a member, so both start from the same records.
const FIRST_PROFILE = "00000000-0000-4000-8000-000000000001";
const PROFILE_STATE = "00000000-0000-4000-8000-000000000002";
const NAME = "profileName";
export type Profile = { id: string; name: string };

async function send(userId: string, request: SyncRequest): Promise<SyncResponse> {
  let response: Response;
  try {
    response = await fetch("/api/tools/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Famora-User": userId },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new SyncFailure("offline");
  }
  // Signed out, the proxy answers with the sign-in page instead of JSON.
  if (response.status === 401 || response.status === 403 || response.redirected) throw new SyncFailure("signed-out");
  const answer = await response.json().catch(() => null);
  if (!response.ok || !answer) throw new SyncFailure("error", answer?.error);
  return answer;
}

type ToolsContextValue = {
  /** Null when this browser refuses to save and the tool works without. */
  store: ToolStore | null;
  look: Look;
  profile: Profile;
  profiles: Profile[];
  stored: RecordData;
  change: (next: (stored: RecordData) => RecordData, label?: string) => void;
  undo: (() => void) | null;
  switchProfile: (id: string) => void;
  addProfile: (name: string, copy: boolean) => void;
  renameProfile: (name: string) => void;
  removeProfile: () => void;
  background: string | null;
};
const ToolsContext = React.createContext<ToolsContextValue | null>(null);
function useTools() {
  const value = React.useContext(ToolsContext);
  if (!value) throw new Error("Use this inside <ToolsProvider>.");
  return value;
}

/** `optional`: the tool keeps its own data and also works where settings cannot be saved. */
export function ToolsProvider({ userId, fallback, optional = false, children }: { userId: string; fallback: React.ReactNode; optional?: boolean; children: React.ReactNode }) {
  const t = useT();
  const [store, setStore] = React.useState<ToolStore | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    let current: ToolStore | null = null;
    let ended = false;
    ToolStore.open(userId, (request) => send(userId, request)).then(
      (opened) => {
        if (ended) return opened.close();
        current = opened;
        setStore(opened);
        void opened.sync();
      },
      () => !ended && setFailed(true),
    );
    const sync = () => {
      if (document.visibilityState === "visible") void current?.sync();
    };
    const timer = window.setInterval(sync, 60_000);
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      ended = true;
      window.clearInterval(timer);
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
      setStore(null);
      current?.close();
    };
  }, [userId, attempt]);

  if (failed && optional) return <Unsaved>{children}</Unsaved>;
  if (failed)
    return (
      <div role="alert" className="grid flex-1 place-content-center gap-3 p-6 text-center">
        <p>{t("This browser does not let Famora save on this device, so the tools cannot open. Private windows often do this.")}</p>
        <button type="button" className="mx-auto min-h-11 rounded-full border px-5 font-medium" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>
          {t("Try again")}
        </button>
      </div>
    );
  if (!store) return fallback;
  return <Profiles store={store} fallback={fallback}>{children}</Profiles>;
}

/** Settings that last as long as the page is open. */
function Unsaved({ children }: { children: React.ReactNode }) {
  const t = useT();
  const { resolvedTheme } = useTheme();
  const [stored, setStored] = React.useState<RecordData>({});
  const profile = { id: FIRST_PROFILE, name: t("My settings") };
  const nothing = () => {};
  return (
    <ToolsContext.Provider value={{
      store: null, stored, change: (next) => setStored(next), undo: null, profile, profiles: [profile], background: null,
      look: lookOf(readSettings(SUITE_SETTINGS, stored).theme, resolvedTheme === "dark"),
      switchProfile: nothing, addProfile: nothing, renameProfile: nothing, removeProfile: nothing,
    }}>{children}</ToolsContext.Provider>
  );
}

const never = () => () => {};
function useStoreVersion(store: ToolStore | null) {
  return React.useSyncExternalStore(store?.subscribe ?? never, () => store?.version ?? 0, () => 0);
}
function useStoreRecords(store: ToolStore | null, tool: ToolKey, kind: string) {
  const version = useStoreVersion(store);
  const [records, setRecords] = React.useState<(LocalRecord & { data: RecordData })[]>();
  React.useEffect(() => {
    let current = true;
    void (store ? store.list(tool, kind) : Promise.resolve([])).then((rows) => current && setRecords(rows), () => {});
    return () => { current = false; };
  }, [store, tool, kind, version]);
  return records;
}

type Undo = { profile: string; before: RecordData; label?: string; at: number };
function Profiles({ store, fallback, children }: { store: ToolStore; fallback: React.ReactNode; children: React.ReactNode }) {
  const t = useT();
  const { resolvedTheme } = useTheme();
  const saved = useStoreRecords(store, "suite", "profile");
  const state = useStoreRecords(store, "suite", "state");
  // What the member sees while it is being written: sliders must not wait.
  const [draft, setDraft] = React.useState<{ id: string; data: RecordData } | null>(null);
  const [undos, setUndos] = React.useState<Undo[]>([]);
  const writing = React.useRef(0);
  const background = useBackground(store);

  if (!saved || !state) return fallback;
  const chosen = state.find((row) => row.id === PROFILE_STATE)?.data.profile;
  const known = saved.some((row) => row.id === FIRST_PROFILE) ? saved : [{ id: FIRST_PROFILE, data: {} as RecordData }, ...saved];
  const active = known.find((row) => row.id === chosen) ?? known[0];
  const nameOf = (row: { data: RecordData }) => (typeof row.data[NAME] === "string" && row.data[NAME].trim()) || t("My settings");
  const profiles = known.map((row) => ({ id: row.id, name: nameOf(row) })).sort((a, b) => a.name.localeCompare(b.name));
  const stored = draft?.id === active.id ? draft.data : active.data;
  const place = { tool: "suite", kind: "profile" } as const;

  const save = (data: RecordData) => {
    writing.current++;
    setDraft({ id: active.id, data });
    const before = stored;
    store
      .edit([{ id: active.id, ...place, change: (newest) => {
        // Only what changed here: another tab may have changed something else.
        const next = { ...newest };
        for (const key of new Set([...Object.keys(before), ...Object.keys(data)]))
          if (before[key] !== data[key]) { if (key in data) next[key] = data[key]; else delete next[key]; }
        return next;
      } }])
      .catch(() => toast.error(t("Your change could not be saved on this device.")))
      // The hook above reads the saved records again before this draft goes; reads
      // are answered in order, so once this one is, that one is too.
      .then(() => store.list("suite", "profile").catch(() => {}))
      .finally(() => {
        if (--writing.current === 0) window.setTimeout(() => { if (writing.current === 0) setDraft(null); }, 250);
      });
  };
  const change: ToolsContextValue["change"] = (next, label) => {
    const data = next(stored);
    if (data === stored) return;
    const now = Date.now();
    const last = undos.at(-1);
    // One drag of a slider is one change.
    if (last && label && last.label === label && last.profile === active.id && now - last.at < 1000)
      setUndos([...undos.slice(0, -1), { ...last, at: now }]);
    else setUndos([...undos.slice(-29), { profile: active.id, before: stored, label, at: now }]);
    save(data);
  };
  const last = undos.at(-1);
  const undo = last && last.profile === active.id ? () => { setUndos(undos.slice(0, -1)); save(last.before); } : null;
  const choose = (id: string) => ({ id: PROFILE_STATE, tool: "suite" as const, kind: "state", change: () => ({ profile: id }) });

  return (
    <ToolsContext.Provider
      value={{
        store, stored, change, undo, profiles, background,
        look: lookOf(readSettings(SUITE_SETTINGS, stored).theme, resolvedTheme === "dark"),
        profile: { id: active.id, name: nameOf(active) },
        switchProfile: (id) => { setDraft(null); void store.edit([choose(id)]); },
        addProfile: (name, copy) => {
          const id = crypto.randomUUID();
          setDraft(null);
          void store.edit([{ id, ...place, change: () => ({ ...(copy ? stored : {}), [NAME]: name.slice(0, 60) }) }, choose(id)]);
        },
        renameProfile: (name) => save({ ...stored, [NAME]: name.slice(0, 60) }),
        removeProfile: () => {
          if (active.id === FIRST_PROFILE) return;
          setDraft(null);
          void store.edit([choose(FIRST_PROFILE), { id: active.id, ...place, change: () => null }]);
        },
      }}
    >
      {children}
    </ToolsContext.Provider>
  );
}
export const isFirstProfile = (id: string) => id === FIRST_PROFILE;

const BACKGROUND = "background";
function useBackground(store: ToolStore) {
  const version = useStoreVersion(store);
  const [url, setUrl] = React.useState<string | null>(null);
  const held = React.useRef<{ id: string; url: string } | null>(null);
  React.useEffect(() => {
    let current = true;
    store.getLocal<{ id: string; blob: Blob }>(BACKGROUND).then((picture) => {
      if (!current || picture?.id === held.current?.id) return;
      if (held.current) URL.revokeObjectURL(held.current.url);
      held.current = picture ? { id: picture.id, url: URL.createObjectURL(picture.blob) } : null;
      setUrl(held.current?.url ?? null);
    }, () => {});
    return () => { current = false; };
  }, [store, version]);
  React.useEffect(() => () => {
    if (held.current) URL.revokeObjectURL(held.current.url);
    held.current = null;
  }, []);
  return url;
}
/** Keeps a picture on this device, no larger than a screen needs. */
export async function saveBackground(store: ToolStore, file: File | null) {
  if (!file) return store.setLocal(BACKGROUND, undefined);
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, 2560 / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.85));
  if (!blob) throw new Error("This picture could not be read.");
  await store.setLocal(BACKGROUND, { id: crypto.randomUUID(), blob });
}

/** The place where a tool keeps its data on this device. */
export function useToolStore() {
  const { store } = useTools();
  if (!store) throw new Error("Nothing can be saved on this device.");
  return store;
}
/** Null where nothing can be saved. */
export const useOptionalStore = () => useTools().store;
/** Saved records of one kind, up to date with other tabs and devices; undefined while they load. */
export const useToolRecords = (tool: ToolKey, kind: string) => useStoreRecords(useTools().store, tool, kind);
export function useSyncStatus(): StoreStatus {
  const store = useToolStore();
  return React.useSyncExternalStore(store.subscribe, () => store.status, () => store.status);
}
export const useProfiles = () => {
  const { profile, profiles, switchProfile, addProfile, renameProfile, removeProfile } = useTools();
  return { profile, profiles, switchProfile, addProfile, renameProfile, removeProfile };
};
export const useLook = () => { const { look, background } = useTools(); return { look, background }; };
/** The settings a tool described, and the ways to change them. */
export function useToolSettings<const T extends SettingDefs>(defs: T) {
  const { stored, change, undo } = useTools();
  const values = React.useMemo(() => readSettings(defs, stored), [defs, stored]);
  return {
    values,
    set: <K extends keyof T & string>(key: K, value: SettingValues<T>[K]) =>
      change((current) => writeSetting(defs, current, key, value as SettingValue), key),
    /** Several settings as one change; calling `set` twice in a row would lose the first. */
    setAll: (next: Partial<SettingValues<T>>) =>
      change((current) => Object.entries(next).reduce<RecordData>((data, [key, value]) => writeSetting(defs, data, key, value as SettingValue), current)),
    resetSection: (section: string) => change((current) => resetSection(defs, current, section)),
    resetAll: () => change((current): RecordData => (NAME in current ? { [NAME]: current[NAME] } : {})),
    undo,
  };
}
export const useSuiteSettings = () => useToolSettings(SUITE_SETTINGS);
/** The click, tick or buzz of a button, as the member likes it. */
export function useTap() {
  const { stored } = useTools();
  const settings: SuiteSettings = React.useMemo(() => readSettings(SUITE_SETTINGS, stored), [stored]);
  return React.useCallback((strength?: "light" | "strong") => tapFeedback(settings, strength), [settings]);
}
