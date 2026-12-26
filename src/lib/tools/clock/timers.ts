import { cleanLabel, SNOOZES } from "./alarms";
import { readSound, type Sound } from "./sounds";

/**
 * Timers and the stopwatch. Both save moments, never a count of seconds: what
 * they show is worked out from the time right now, so a sleeping tab, a reload
 * or a closed app makes no difference.
 */
const SECOND = 1000;
export const TIMER_LIMIT = (99 * 3600 + 59 * 60 + 59) * SECOND;
export const TIMER_PRESETS = [5, 10, 15, 25, 45, 60] as const;

export type Timer = {
  name: string;
  /** What was set. Only the member changes it; snoozing does not. */
  duration: number;
  /** Set while it runs: when it is done. */
  endsAt: number | null;
  /** Set while it is paused: how much is left. */
  left: number | null;
  /** The length of the current run, for the ring: the snooze after snoozing. */
  span: number;
  snooze: number;
  sound: Sound;
  vibrate: boolean;
  /** The device that started it, and the one that rings. */
  device: string | null;
};
export type TimerPhase = "ready" | "running" | "paused" | "done";

const amount = (value: unknown, max: number): value is number => typeof value === "number" && Number.isFinite(value) && value > 0 && value <= max;
export function readTimer(data: Record<string, unknown> | null | undefined): Timer | null {
  if (!data || !amount(data.duration, TIMER_LIMIT)) return null;
  const endsAt = amount(data.endsAt, 8.64e15) ? data.endsAt : null;
  return {
    name: cleanLabel(data.name),
    duration: data.duration,
    endsAt,
    left: endsAt === null && amount(data.left, TIMER_LIMIT) ? data.left : null,
    span: amount(data.span, TIMER_LIMIT) ? data.span : data.duration,
    snooze: (SNOOZES as readonly unknown[]).includes(data.snooze) ? (data.snooze as number) : 5,
    sound: readSound(data.sound),
    vibrate: data.vibrate !== false,
    device: typeof data.device === "string" ? data.device.slice(0, 64) : null,
  };
}
/**
 * A length someone is typing. `over` are the saved lengths it stands in front
 * of: the one from before, and those that are still on their way to being saved.
 */
export type LengthDraft = { over: number[]; ms: number };
export const draftLength = (draft: LengthDraft | null, saved: number) => (draft?.over.includes(saved) ? draft.ms : saved);
export const nextDraft = (draft: LengthDraft | null, saved: number, ms: number): LengthDraft => ({
  over: [...(draft?.over.includes(saved) ? draft.over.slice(-5) : [saved]), ms], ms,
});
export const timerPhase = (timer: Timer, now: number): TimerPhase =>
  timer.endsAt !== null ? (timer.endsAt > now ? "running" : "done") : timer.left !== null ? "paused" : "ready";
export const timeLeft = (timer: Timer, now: number) =>
  timer.endsAt !== null ? Math.max(0, timer.endsAt - now) : (timer.left ?? timer.duration);
/** How long ago it was done. */
export const overtime = (timer: Timer, now: number) => (timer.endsAt === null ? 0 : Math.max(0, now - timer.endsAt));
/** 1 when full, 0 when done. */
export const timerFraction = (timer: Timer, now: number) => Math.min(1, timeLeft(timer, now) / timer.span);

export const startTimer = (timer: Timer, now: number, device: string | null): Timer => {
  const phase = timerPhase(timer, now);
  if (phase === "running" || phase === "done") return timer;
  const left = timeLeft(timer, now);
  return { ...timer, endsAt: now + left, left: null, span: phase === "paused" ? timer.span : timer.duration, device };
};
export const pauseTimer = (timer: Timer, now: number): Timer =>
  timerPhase(timer, now) === "running" ? { ...timer, endsAt: null, left: timeLeft(timer, now) } : timer;
export const resetTimer = (timer: Timer): Timer => ({ ...timer, endsAt: null, left: null, span: timer.duration });
/** Rings again later. The timer goes back to its own length afterwards. */
export const snoozeTimer = (timer: Timer, now: number): Timer =>
  timer.snooze && timerPhase(timer, now) === "done"
    ? { ...timer, endsAt: now + timer.snooze * 60_000, left: null, span: timer.snooze * 60_000 }
    : timer;
/** Only while nothing is under way, so a running countdown cannot jump. */
export const setDuration = (timer: Timer, duration: number, now: number): Timer =>
  timerPhase(timer, now) === "ready" && amount(duration, TIMER_LIMIT) ? { ...timer, duration, span: duration } : timer;

const two = (value: number) => String(value).padStart(2, "0");
/** "1:05:09" or "05:09". Counting down rounds up, so 00:00 means done. */
export function countdown(ms: number) {
  const seconds = Math.ceil(Math.max(0, ms) / SECOND);
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return h ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}

/* ----------------------------------------------------------- stopwatch */
export type Stopwatch = {
  /** Set while it runs: the moment it would have started without pauses. */
  startedAt: number | null;
  /** What it shows while it is stopped. */
  elapsed: number;
  /** The total at the end of each lap, oldest first. */
  laps: number[];
};
export const LAP_LIMIT = 2000;
export const NEW_STOPWATCH: Stopwatch = { startedAt: null, elapsed: 0, laps: [] };

export function readStopwatch(data: Record<string, unknown> | null | undefined): Stopwatch {
  const laps: number[] = [];
  for (const lap of Array.isArray(data?.laps) ? data.laps.slice(0, LAP_LIMIT) : []) {
    if (!amount(lap, 8.64e15) || lap < (laps.at(-1) ?? 0)) break;
    laps.push(lap);
  }
  return {
    startedAt: amount(data?.startedAt, 8.64e15) ? data.startedAt : null,
    elapsed: amount(data?.elapsed, 8.64e15) ? data.elapsed : 0,
    laps,
  };
}
export const elapsed = (watch: Stopwatch, now: number) => (watch.startedAt === null ? watch.elapsed : Math.max(0, now - watch.startedAt));
export const startWatch = (watch: Stopwatch, now: number): Stopwatch =>
  watch.startedAt === null ? { ...watch, startedAt: now - watch.elapsed } : watch;
export const stopWatch = (watch: Stopwatch, now: number): Stopwatch =>
  watch.startedAt === null ? watch : { ...watch, startedAt: null, elapsed: elapsed(watch, now) };
export const addLap = (watch: Stopwatch, now: number): Stopwatch =>
  watch.startedAt === null || watch.laps.length >= LAP_LIMIT
    ? watch
    : { ...watch, laps: [...watch.laps, Math.max(elapsed(watch, now), watch.laps.at(-1) ?? 0)] };

export type Lap = { number: number; split: number; total: number; mark: "best" | "worst" | null };
/** Newest first. Equal laps have no best or worst. */
export function lapList(watch: Stopwatch): Lap[] {
  const splits = watch.laps.map((total, index) => total - (watch.laps[index - 1] ?? 0));
  const best = Math.min(...splits);
  const worst = Math.max(...splits);
  return watch.laps
    .map((total, index): Lap => {
      const split = splits[index];
      const mark = best === worst ? null : split === best ? "best" : split === worst ? "worst" : null;
      return { number: index + 1, split, total, mark };
    })
    .reverse();
}
/** "1:02:03.45" or "02:03.45". Rounds down, so it never shows time to come. */
export function stopwatchTime(ms: number) {
  const hundredths = Math.floor(Math.max(0, ms) / 10);
  const [h, m, s, c] = [Math.floor(hundredths / 360_000), Math.floor(hundredths / 6000) % 60, Math.floor(hundredths / 100) % 60, hundredths % 100];
  return `${h ? `${h}:` : ""}${two(m)}:${two(s)}.${two(c)}`;
}
