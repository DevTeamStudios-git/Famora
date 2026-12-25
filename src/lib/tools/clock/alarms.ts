import { addDays, dayKey, momentOf, parseDay, wallAt, weekday, type Day } from "./zone";

/**
 * Alarms. When one rings follows from what is saved and the current moment,
 * so every device works it out by itself and nothing has to be written when an
 * alarm goes off. ClockTime.kt does the same on the phone; both are tested
 * with schedule-cases.json.
 */
export const REPEATS = ["once", "daily", "weekdays", "weekends", "custom"] as const;
export type Repeat = (typeof REPEATS)[number];
export const SOUNDS = ["digital", "classic", "gentle", "loud"] as const;
export type Sound = (typeof SOUNDS)[number];
export const SNOOZES = [0, 5, 10, 15, 20] as const;
export const CHALLENGES = ["none", "maths"] as const;
export type Challenge = (typeof CHALLENGES)[number];
export const LABEL_LIMIT = 30;

export type Alarm = {
  /** 0 to 23, whatever the clock shows it as. */
  hour: number;
  minute: number;
  label: string;
  repeat: Repeat;
  /** Weekdays for "custom"; 0 is Sunday. */
  days: number[];
  /** The day a "once" alarm is for. */
  date: string | null;
  on: boolean;
  sound: Sound;
  /** Minutes; 0 is off. */
  snooze: number;
  vibrate: boolean;
  challenge: Challenge;
  /** When it was last saved or turned on. Nothing before that can be due. */
  since: number;
};
export type SavedAlarm = Alarm & { id: string };

const whole = (value: unknown, min: number, max: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
const oneOf = <T>(list: readonly T[], value: unknown, fallback: T) => (list.includes(value as T) ? (value as T) : fallback);
/** Cuts by whole characters, so an emoji is never broken in two. */
export const cleanLabel = (value: unknown) =>
  typeof value === "string"
    ? [...value.replace(/[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, " ").trim()].slice(0, LABEL_LIMIT).join("").trim()
    : "";
const cleanDays = (value: unknown) =>
  Array.isArray(value) ? [...new Set(value.filter((day): day is number => whole(day, 0, 6)))].sort((a, b) => a - b) : [];

/** A saved record as an alarm; null when it has no usable time. */
export function readAlarm(data: Record<string, unknown> | null | undefined): Alarm | null {
  if (!data || !whole(data.hour, 0, 23) || !whole(data.minute, 0, 59)) return null;
  const days = cleanDays(data.days);
  const repeat = oneOf(REPEATS, data.repeat, "once");
  return {
    hour: data.hour as number,
    minute: data.minute as number,
    label: cleanLabel(data.label),
    repeat,
    days,
    date: parseDay(data.date) ? (data.date as string) : null,
    on: data.on === true,
    sound: oneOf(SOUNDS, data.sound, "digital"),
    snooze: whole(data.snooze, 0, 60) ? (data.snooze as number) : 10,
    vibrate: data.vibrate !== false,
    challenge: oneOf(CHALLENGES, data.challenge, "none"),
    since: typeof data.since === "number" && data.since > 0 && data.since <= 8.64e15 ? data.since : 0,
  };
}

const ringsOn = (alarm: Alarm, day: Day) => {
  const weekend = [0, 6].includes(weekday(day));
  switch (alarm.repeat) {
    case "once": return alarm.date === dayKey(day);
    case "daily": return true;
    case "weekdays": return !weekend;
    case "weekends": return weekend;
    case "custom": return alarm.days.includes(weekday(day));
  }
};

/** The first time it rings after `after`, or null when it never does. */
export function nextRing(alarm: Alarm, after: number, zone: string): number | null {
  if (!alarm.on) return null;
  const at = (day: Day) => momentOf({ ...day, hour: alarm.hour, minute: alarm.minute }, zone);
  if (alarm.repeat === "once") {
    const day = parseDay(alarm.date);
    const moment = day && at(day);
    return moment !== null && moment > after ? moment : null;
  }
  const today = wallAt(after, zone);
  // From yesterday, for zones that skip or repeat a day; a week later at most.
  for (let step = -1; step <= 8; step++) {
    const day = addDays(today, step);
    if (ringsOn(alarm, day) && at(day) > after) return at(day);
  }
  return null;
}
/** On, and going to ring. A "once" alarm is off after its day, by itself. */
export const isActive = (alarm: Alarm, now: number, zone: string) => nextRing(alarm, now, zone) !== null;

/** The next day this time comes: today, or tomorrow when it has passed. */
export function dayFor(hour: number, minute: number, now: number, zone: string): string {
  const today = wallAt(now, zone);
  const passed = momentOf({ year: today.year, month: today.month, day: today.day, hour, minute }, zone) <= now;
  return dayKey(addDays(today, passed ? 1 : 0));
}

export type AlarmProblem = "days";
export const alarmProblem = (alarm: Alarm): AlarmProblem | null =>
  alarm.repeat === "custom" && !alarm.days.length ? "days" : null;

/** Turns an alarm on or off. Turning on a "once" alarm aims it at the next time it comes. */
export function switchAlarm(alarm: Alarm, on: boolean, now: number, zone: string): Alarm {
  if (on && alarmProblem(alarm)) return alarm;
  return { ...alarm, on, since: now, date: on && alarm.repeat === "once" ? dayFor(alarm.hour, alarm.minute, now, zone) : alarm.date };
}
/**
 * What the editor saves. An alarm that was off stays off: only its switch
 * turns it on. A changed "once" alarm that is on gets the next matching day.
 */
export function saveAlarm(before: Alarm | null, edited: Alarm, now: number, zone: string): Alarm {
  const on = before ? isActive(before, now, zone) : true;
  const next = { ...edited, label: cleanLabel(edited.label), days: edited.repeat === "custom" ? cleanDays(edited.days) : [], on, since: now };
  const problem = alarmProblem(next);
  if (problem) throw new Error(problem);
  if (next.repeat !== "once") return { ...next, date: null };
  return on ? switchAlarm(next, true, now, zone) : next;
}

/* ------------------------------------------------------------- ringing */
/**
 * What only concerns this device: snoozed alarms, and up to when it has
 * looked for alarms that are due. Snoozing changes nothing about the alarm
 * itself, so its name, repeat and settings stay.
 */
export type RingState = { checked: number; snoozed: Record<string, { until: number; first: number; count: number }> };
export type Due = {
  id: string;
  /** When it should have rung. */
  at: number;
  /** The time set on the alarm, also after snoozing. */
  first: number;
  snoozed: number;
  /** Too late to still make a noise about, for instance after a night asleep. */
  missed: boolean;
};
export const LATE = 10 * 60_000;

export function readRingState(value: unknown, now: number): RingState {
  const from = value && typeof value === "object" ? (value as Partial<RingState>) : {};
  const good = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
  return {
    // Never ahead of now: after the clock was set back, alarms must still ring.
    checked: good(from.checked) ? Math.min(from.checked, now) : now,
    snoozed: Object.fromEntries(
      Object.entries(from.snoozed ?? {}).filter(([, item]) => item && good(item.until) && good(item.first) && good(item.count)),
    ),
  };
}
/**
 * Everything that became due since the last look, however long ago that was: a
 * browser may look late, but never misses one, nor the second of two alarms.
 */
export function takeDue(alarms: readonly SavedAlarm[], state: RingState, now: number, zone: string): { due: Due[]; state: RingState } {
  const due: Due[] = [];
  const snoozed: RingState["snoozed"] = {};
  for (const alarm of alarms) {
    let last: number | null = null;
    for (let at = nextRing(alarm, Math.max(state.checked, alarm.since), zone); at !== null && at <= now; at = nextRing(alarm, at, zone)) {
      last = at;
      // Months away: only the newest one matters.
      if (now - at > 8 * 86_400_000) at = now - 8 * 86_400_000;
    }
    // Turning an alarm off also ends its snooze.
    const pause = alarm.on ? state.snoozed[alarm.id] : undefined;
    // Its next regular time takes the place of a snooze.
    if (last !== null) due.push({ id: alarm.id, at: last, first: last, snoozed: 0, missed: now - last > LATE });
    else if (pause && pause.until > now) snoozed[alarm.id] = pause;
    else if (pause) due.push({ id: alarm.id, at: pause.until, first: pause.first, snoozed: pause.count, missed: now - pause.until > LATE });
  }
  return { due: due.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)), state: { checked: now, snoozed } };
}
/** Rings again in so many minutes from now; null when this alarm has no snooze. */
export function snoozeAlarm(state: RingState, alarm: SavedAlarm, due: Pick<Due, "first" | "snoozed">, now: number): RingState | null {
  if (!alarm.snooze) return null;
  const next = { until: now + alarm.snooze * 60_000, first: due.first, count: due.snoozed + 1 };
  return { ...state, snoozed: { ...state.snoozed, [alarm.id]: next } };
}
/** The alarm that rings first from now on, snoozed ones included. */
export function upcoming(alarms: readonly SavedAlarm[], state: RingState, now: number, zone: string) {
  return alarms
    .flatMap((alarm) => {
      const times = [alarm.on ? state.snoozed[alarm.id]?.until : null, nextRing(alarm, now, zone)].filter((at): at is number => !!at && at > now);
      return times.map((at) => ({ alarm, at }));
    })
    .sort((a, b) => a.at - b.at)[0] ?? null;
}

/* ----------------------------------------------------------- challenge */
export type Problem = { text: string; answer: number };
/** A sum to wake up with. The answer is never negative, so digits are enough. */
export function mathsProblem(random: () => number = Math.random): Problem {
  const pick = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
  const kind = pick(0, 2);
  const [a, b] = kind === 2 ? [pick(3, 12), pick(3, 9)] : [pick(11, 49), pick(3, 29)];
  if (kind === 0) return { text: `${a} + ${b}`, answer: a + b };
  if (kind === 1) return { text: `${Math.max(a, b)} − ${Math.min(a, b)}`, answer: Math.max(a, b) - Math.min(a, b) };
  return { text: `${a} × ${b}`, answer: a * b };
}
export const solves = (problem: Problem, typed: string) => /^\s*\d{1,6}\s*$/.test(typed) && Number(typed) === problem.answer;
