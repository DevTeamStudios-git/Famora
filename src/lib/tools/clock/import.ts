import { alarmProblem, cleanLabel, CHALLENGES, readAlarm, SNOOZES, switchAlarm, type Alarm } from "./alarms";
import { cityId, cityOfZone, type City } from "./cities";
import { stableId } from "./ids";
import { isZone } from "./zone";

/**
 * Reads what the old Clock app kept in the browser: clk_cfg, clk_alarms and
 * clk_world. The text comes from outside, so nothing in it is trusted. Every
 * record gets the same id each time: importing twice changes nothing.
 */
export const IMPORT_BYTES = 1024 * 1024;
const ALARM_LIMIT = 200;
export class ImportError extends Error {}
export type OldClock = {
  alarms: { id: string; data: Alarm }[];
  cities: { id: string; data: City }[];
  /** For the shared and the Clock's settings; only what the file had. */
  settings: Record<string, string | boolean>;
  /** Entries that could not be read. */
  skipped: number;
  /** The three examples the old app started with, never changed by anyone. */
  samples: number;
};

/** Put on the clipboard and as a file on the old page; docs/clock.md explains how to run it. */
export const EXPORT_SCRIPT =
  `(()=>{const d={};for(const k of["clk_cfg","clk_alarms","clk_world"])d[k]=localStorage.getItem(k);` +
  `const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(d)],{type:"application/json"}));` +
  `a.download="old-clock.json";a.click()})()`;

const SAMPLES = [
  { id: "a1", h24: 7, min: 0, label: "Wake Up", repeat: "weekdays", sound: "digital", snooze: 10, vib: true, on: true },
  { id: "a2", h24: 9, min: 30, label: "Workout", repeat: "weekends", sound: "classic", snooze: 5, vib: true, on: false },
  { id: "a3", h24: 18, min: 30, label: "Study", repeat: "daily", sound: "gentle", snooze: 0, vib: false, on: true },
];
type Fields = Record<string, unknown>;
const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isSample = (old: Fields) =>
  SAMPLES.some((sample) => Object.entries(sample).every(([key, value]) => old[key] === value)) && Array.isArray(old.days) && !old.days.length;

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
/** localStorage holds text, but a file may have it unpacked already. */
const part = (file: Fields, key: string) => {
  const value = Object.prototype.hasOwnProperty.call(file, key) ? file[key] : undefined;
  return typeof value === "string" ? parse(value) : value;
};

export function readOldClock(text: string, now: number, zone: string): OldClock {
  if (text.length > IMPORT_BYTES) throw new ImportError("This file is too large.");
  const file = parse(text);
  if (!isObject(file) || !["clk_cfg", "clk_alarms", "clk_world"].some((key) => Object.prototype.hasOwnProperty.call(file, key)))
    throw new ImportError("This is not data from the old Clock app.");
  const result: OldClock = { alarms: [], cities: [], settings: {}, skipped: 0, samples: 0 };

  const config = part(file, "clk_cfg");
  const old = isObject(config) ? config : {};
  if (typeof old.format24h === "boolean") result.settings.timeFormat = old.format24h ? "24h" : "12h";
  if (old.theme === "dark" || old.theme === "light") result.settings.theme = old.theme;
  if ((SNOOZES as readonly unknown[]).includes(old.defaultSnooze)) result.settings["clock.snooze"] = String(old.defaultSnooze);
  if (typeof old.challenge === "boolean") result.settings["clock.challenge"] = old.challenge;
  if (typeof old.vibration === "boolean") result.settings["clock.vibrate"] = old.vibration;

  const alarms = part(file, "clk_alarms");
  const list: unknown[] = Array.isArray(alarms) ? alarms : [];
  result.skipped += Math.max(0, list.length - ALARM_LIMIT);
  const taken = new Set<string>();
  for (const entry of list.slice(0, ALARM_LIMIT)) {
    const alarm = isObject(entry) ? readOldAlarm(entry, old, now, zone) : null;
    if (!alarm) { result.skipped++; continue; }
    if (isSample(entry as Fields)) { result.samples++; continue; }
    const name = String((entry as Fields).id ?? "").slice(0, 100);
    let id = stableId(`clock/old-alarm/${name}`);
    // Two alarms with the same id: keep both, and give them the same ids next time.
    for (let copy = 2; taken.has(id); copy++) id = stableId(`clock/old-alarm/${name}/${copy}`);
    taken.add(id);
    result.alarms.push({ id, data: alarm });
  }

  const world = part(file, "clk_world");
  for (const [index, city] of (Array.isArray(world) ? world.slice(0, 100) : []).entries()) {
    if (!isZone(city)) { result.skipped++; continue; }
    const name = cityOfZone(city);
    if (!result.cities.some((other) => other.data.name === name)) result.cities.push({ id: cityId(name), data: { name, zone: city, added: now + index } });
  }
  return result;
}

function readOldAlarm(old: Fields, config: Fields, now: number, zone: string): Alarm | null {
  const alarm = readAlarm({
    hour: old.h24, minute: old.min, label: cleanLabel(old.label), repeat: old.repeat, days: old.days, date: null, on: false,
    sound: old.sound, snooze: (SNOOZES as readonly unknown[]).includes(old.snooze) ? old.snooze : 10,
    vibrate: old.vib !== false && config.vibration !== false,
    // The old app had one switch for every alarm.
    challenge: config.challenge === true ? CHALLENGES[1] : CHALLENGES[0],
    since: now,
  });
  if (!alarm) return null;
  // "Custom" without a day never rang; it comes over turned off.
  return old.on === true && !alarmProblem(alarm) ? switchAlarm(alarm, true, now, zone) : alarm;
}
