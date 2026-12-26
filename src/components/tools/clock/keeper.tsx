"use client";

import * as React from "react";
import { useT } from "@/lib/i18n/client";
import {
  deviceZone, look, nextLook, readAlarm, readDesk, readTimer, resetTimer, snoozeRinging, snoozeTimer, stopRinging,
  timerPhase, timerRings, upcoming, type Desk, type SavedAlarm, type Sound, type Timer,
} from "@/lib/tools/clock";
import { CLOCK_SETTINGS } from "@/lib/tools/clock-settings";
import { useToolRecords, useToolSettings, useToolStore } from "@/components/tools/provider";
import { useClockFormat } from "./format";
import { RingScreen } from "./ring-screen";
import { loadOwnSound } from "./own-sound";
import { Ringer, closeNotice, loudness, showNotice } from "./ringer";

const DESK = "clock.desk";
const DEVICE = "clock.device";
/** Looks this often even when nothing is due, in case the clock of the device was changed. */
const LOOK_EVERY = 30_000;

export type RingItem = {
  key: string; kind: "alarm" | "timer"; id: string; name: string; at: number;
  snooze: number; sound: Sound; vibrate: boolean; sum: boolean;
};
type Keeper = {
  alarms: SavedAlarm[] | undefined;
  timers: (Timer & { id: string })[] | undefined;
  desk: Desk | null;
  device: string | null;
  /** What rings next, snoozed alarms included. */
  next: { alarm: SavedAlarm; at: number } | null;
  ringer: Ringer;
  /** How loud alarms are, for the ringer. */
  volume: number;
  forgetMissed: () => void;
};
const KeeperContext = React.createContext<Keeper | null>(null);
export function useKeeper() {
  const value = React.useContext(KeeperContext);
  if (!value) throw new Error("Use this inside <ClockKeeper>.");
  return value;
}

/**
 * Makes alarms and timers ring in this browser while any personal tool is open.
 * Every tab shows what rings; only one of them makes the noise.
 */
export function ClockKeeper({ children }: { children: React.ReactNode }) {
  const t = useT();
  const store = useToolStore();
  const format = useClockFormat();
  const { values } = useToolSettings(CLOCK_SETTINGS);
  const alarmRows = useToolRecords("clock", "alarm");
  const timerRows = useToolRecords("clock", "timer");
  const alarms = React.useMemo(() => alarmRows?.flatMap(({ id, data }): SavedAlarm[] => { const alarm = readAlarm(data); return alarm ? [{ id, ...alarm }] : []; }), [alarmRows]);
  const timers = React.useMemo(() => timerRows?.flatMap(({ id, data }) => { const timer = readTimer(data); return timer ? [{ id, ...timer }] : []; }), [timerRows]);
  const ringer = React.useMemo(() => new Ringer((own) => loadOwnSound(store, own)), [store]);
  const volume = loudness(values["clock.volume"]);
  const [now, setNow] = React.useState(() => Date.now());
  const [silent, setSilent] = React.useState(false);
  const leads = useLeader(`famora-clock-${store.userId}`);
  const desk = useSavedDesk();
  const device = useDevice();
  const zone = deviceZone();

  /* ------------------------------------------------- looking what is due */
  const check = React.useCallback(() => {
    const at = Date.now();
    setNow(at);
    if (!leads || !alarms) return;
    void store.editLocal<Desk>(DESK, (saved) => {
      const result = look(alarms, readDesk(saved, at), at, deviceZone());
      return saved && !result.changed ? saved : result.desk;
    }).catch(() => {});
  }, [store, alarms, leads]);
  const wake = useWake(check);
  React.useEffect(() => {
    const soon = window.setTimeout(check);
    return () => window.clearTimeout(soon);
  }, [check]);
  React.useEffect(() => {
    const at = Date.now();
    const next = alarms && timers && desk ? nextLook(alarms, timers, desk, at, zone) : null;
    wake(Math.min(next ?? Infinity, at + LOOK_EVERY));
  }, [wake, alarms, timers, desk, now, zone]);

  /* ------------------------------------------------------------- ringing */
  const items = React.useMemo((): RingItem[] => [
    ...(desk?.ringing ?? []).flatMap((item): RingItem[] => {
      const alarm = alarms?.find((other) => other.id === item.id);
      return alarm ? [{ key: `${item.id}/${item.at}`, kind: "alarm", id: item.id, name: alarm.label, at: item.first, snooze: alarm.snooze, sound: alarm.sound, vibrate: alarm.vibrate, sum: alarm.challenge === "maths" }] : [];
    }),
    ...(timers ?? []).filter((timer) => timerRings(timer, now, device)).map((timer): RingItem => (
      { key: `${timer.id}/${timer.endsAt}`, kind: "timer", id: timer.id, name: timer.name, at: timer.endsAt!, snooze: timer.snooze, sound: timer.sound, vibrate: timer.vibrate, sum: false }
    )),
  ], [desk, alarms, timers, now, device]);
  const first = items[0];
  const [key, sound, vibrate] = [first?.key, first?.sound, first?.vibrate];
  React.useEffect(() => {
    if (!leads || !key || !sound) return;
    let current = true;
    void ringer.start(sound, { vibrate, volume }).then((heard) => { if (current) setSilent(!heard); });
    return () => { current = false; ringer.stop(); setSilent(false); };
  }, [ringer, leads, key, sound, vibrate, volume]);
  // Browsers allow sound only after a tap or a key, so every one of them counts.
  React.useEffect(() => {
    const unlock = () => void ringer.unlock().then((heard) => { if (heard) setSilent(false); });
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => { window.removeEventListener("pointerdown", unlock); window.removeEventListener("keydown", unlock); };
  }, [ringer]);

  const told = React.useRef(new Set<string>());
  React.useEffect(() => {
    if (!leads) return;
    const keys = new Set(items.map((item) => item.key));
    for (const item of items)
      if (!told.current.has(item.key))
        void showNotice(item.name || (item.kind === "alarm" ? t("Alarm") : t("Timer")), { body: item.kind === "alarm" ? format.time(item.at) : t("Time is up"), tag: item.key });
    for (const old of told.current) if (!keys.has(old)) void closeNotice(old);
    told.current = keys;
  }, [items, leads, t, format]);

  const stop = (item: RingItem) => {
    if (item.kind === "alarm") return void store.editLocal<Desk>(DESK, (saved) => stopRinging(readDesk(saved, Date.now()), item.id));
    void store.edit([{ id: item.id, tool: "clock", kind: "timer", change: (data) => { const timer = readTimer(data); return timer ? { ...data, ...resetTimer(timer) } : data; } }]);
  };
  const snooze = (item: RingItem) => {
    const at = Date.now();
    const alarm = alarms?.find((other) => other.id === item.id);
    if (alarm) return void store.editLocal<Desk>(DESK, (saved) => snoozeRinging(readDesk(saved, at), alarm, at));
    void store.edit([{ id: item.id, tool: "clock", kind: "timer", change: (data) => { const timer = readTimer(data); return timer ? { ...data, ...snoozeTimer(timer, at) } : data; } }]);
  };

  /* ------------------------------------------------------- staying awake */
  const next = React.useMemo(() => (alarms && desk ? upcoming(alarms, desk, now, zone) : null), [alarms, desk, now, zone]);
  const counting = (timers ?? []).some((timer) => timerPhase(timer, now) === "running" && timer.device === device);
  const mode = values["clock.awake"];
  useScreenAwake(items.length > 0 || (mode !== "off" && counting) || (mode === "always" && next !== null));

  const value = React.useMemo((): Keeper => ({
    alarms, timers, desk, device, next, ringer, volume,
    forgetMissed: () => void store.editLocal<Desk>(DESK, (saved) => ({ ...readDesk(saved, Date.now()), missed: [] })),
  }), [alarms, timers, desk, device, next, ringer, volume, store]);
  return (
    <KeeperContext.Provider value={value}>
      {children}
      {first && <RingScreen key={first.key} item={first} waiting={items.length - 1} silent={silent} onStop={() => stop(first)} onSnooze={() => snooze(first)} />}
    </KeeperContext.Provider>
  );
}

/** True in one tab at a time; when it closes, another one takes over. */
function useLeader(name: string) {
  const [leads, setLeads] = React.useState(false);
  React.useEffect(() => {
    const end = new AbortController();
    if (!navigator.locks) {
      // An old browser: better a second sound than none.
      queueMicrotask(() => { if (!end.signal.aborted) setLeads(true); });
      return () => end.abort();
    }
    navigator.locks.request(name, { signal: end.signal }, () => new Promise<void>((done) => {
      if (end.signal.aborted) return done();
      setLeads(true);
      end.signal.addEventListener("abort", () => done());
    })).catch(() => {});
    return () => { end.abort(); setLeads(false); };
  }, [name]);
  return leads;
}

function useSavedDesk() {
  const store = useToolStore();
  const version = React.useSyncExternalStore(store.subscribe, () => store.version, () => 0);
  const [desk, setDesk] = React.useState<Desk | null>(null);
  React.useEffect(() => {
    let current = true;
    store.getLocal<Desk>(DESK).then((saved) => { if (current && saved) setDesk(readDesk(saved, Date.now())); }, () => {});
    return () => { current = false; };
  }, [store, version]);
  return desk;
}
/** Names this browser, so a timer knows where it was started. */
function useDevice() {
  const store = useToolStore();
  const [device, setDevice] = React.useState<string | null>(null);
  React.useEffect(() => {
    let current = true;
    store.editLocal<string>(DEVICE, (saved) => saved ?? crypto.randomUUID()).then((id) => { if (current) setDevice(id); }, () => {});
    return () => { current = false; };
  }, [store]);
  return device;
}

/** Calls back at a moment, on time also while the page is in the background. */
function useWake(callback: () => void) {
  const latest = React.useRef(callback);
  React.useEffect(() => { latest.current = callback; }, [callback]);
  const worker = React.useRef<Worker | null>(null);
  const timer = React.useRef<number | undefined>(undefined);
  React.useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") latest.current(); };
    try {
      worker.current = new Worker(new URL("./wake.worker.ts", import.meta.url), { type: "module" });
      worker.current.onmessage = () => latest.current();
      worker.current.onerror = () => { worker.current = null; latest.current(); };
    } catch {
      worker.current = null;
    }
    document.addEventListener("visibilitychange", again);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.clearTimeout(timer.current);
      worker.current?.terminate();
      worker.current = null;
    };
  }, []);
  return React.useCallback((at: number) => {
    window.clearTimeout(timer.current);
    if (worker.current) worker.current.postMessage(at);
    else timer.current = window.setTimeout(() => latest.current(), Math.max(0, at - Date.now()));
  }, []);
}

function useScreenAwake(on: boolean) {
  React.useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let ended = false;
    let lock: WakeLockSentinel | null = null;
    const ask = async () => {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      // Refused when the battery is low; the tool works the same without it.
      const given = await navigator.wakeLock.request("screen").catch(() => null);
      if (ended) void given?.release();
      else lock = given;
    };
    void ask();
    // The browser lets go of it whenever the page is hidden.
    document.addEventListener("visibilitychange", ask);
    return () => { ended = true; document.removeEventListener("visibilitychange", ask); void lock?.release(); };
  }, [on]);
}
