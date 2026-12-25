// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOOP_GAP, NEW_STOPWATCH, NOTE_GAP, SOUND_NOTES, VIBRATION, addLap, countdown, elapsed, lapList, pauseTimer, readStopwatch, readTimer, resetTimer, setDuration,
  snoozeTimer, startTimer, startWatch, stopWatch, stopwatchTime, timeLeft, timerFraction, timerPhase, type Timer,
} from "@/lib/tools/clock";

const HOUR = 3_600_000;
const START = Date.parse("2026-03-29T00:30:00Z"); // half an hour before the clocks change in Paris
const timer = (duration = HOUR, over: Partial<Timer> = {}): Timer => ({ ...readTimer({ duration })!, ...over });

describe("a timer", () => {
  beforeEach(() => void vi.useFakeTimers({ now: START }));
  afterEach(() => void vi.useRealTimers());

  // Old bug: it counted ticks, and a tab in the background gets few of them.
  it("is right to the millisecond after an hour with hardly any ticks", () => {
    const running = startTimer(timer(), Date.now(), "me");
    let done: number | null = null;
    const look = setInterval(() => {
      if (done === null && timerPhase(running, Date.now()) === "done") done = running.endsAt! - START;
    }, 60_000);
    vi.advanceTimersByTime(HOUR + 60_000);
    clearInterval(look);
    expect(done).toBe(HOUR);
  });
  it("keeps running through a reload", () => {
    const running = startTimer(timer(), START, "me");
    const again = readTimer(JSON.parse(JSON.stringify(running)))!;
    expect(again).toEqual(running);
    expect(timeLeft(again, START + 1_234_567)).toBe(HOUR - 1_234_567);
    const paused = pauseTimer(again, START + 1000);
    expect(timeLeft(readTimer(JSON.parse(JSON.stringify(paused)))!, START + 9 * HOUR)).toBe(HOUR - 1000);
  });
  it("loses nothing over many pauses", () => {
    let current = timer();
    let now = START;
    for (let i = 0; i < 100; i++) {
      current = startTimer(current, now, "me");
      now += 333;
      current = pauseTimer(current, now);
      now += 5000;
    }
    expect(timeLeft(current, now)).toBe(HOUR - 33_300);
    expect(timerFraction(current, now)).toBeCloseTo(1 - 33_300 / HOUR);
  });
  // Old bug: snoozing a 25-minute timer made it a 5-minute timer.
  it("goes back to its own length after a snooze", () => {
    const done = startTimer(timer(25 * 60_000, { snooze: 5 }), START, "me");
    const end = START + 25 * 60_000;
    const snoozed = snoozeTimer(done, end);
    expect(snoozed).toMatchObject({ duration: 25 * 60_000, endsAt: end + 5 * 60_000 });
    expect(timerFraction(snoozed, end)).toBe(1);
    expect(resetTimer(snoozed)).toMatchObject({ duration: 25 * 60_000, endsAt: null, span: 25 * 60_000 });
    expect(snoozeTimer({ ...done, snooze: 0 }, end)).toMatchObject({ endsAt: end });
  });
  // Old bug: the time could be changed under a running countdown.
  it("cannot be set while it runs or is paused", () => {
    const running = startTimer(timer(), START, "me");
    expect(setDuration(running, 1000, START)).toBe(running);
    const paused = pauseTimer(running, START + 5);
    expect(setDuration(paused, 1000, START + 6)).toBe(paused);
    expect(setDuration(timer(), 90_000, START)).toMatchObject({ duration: 90_000, span: 90_000 });
    expect(setDuration(timer(), 0, START).duration).toBe(HOUR);
  });
  it("shows the full time first and 00:00 only when done", () => {
    expect([HOUR, HOUR - 1, 59_001, 1, 0, -5].map(countdown)).toEqual(["1:00:00", "1:00:00", "01:00", "00:01", "00:00", "00:00"]);
  });
  it("does not read nonsense", () => {
    for (const duration of [0, -1, NaN, Infinity, "5", null, 1e12]) expect(readTimer({ duration })).toBeNull();
    expect(readTimer({ duration: 1000, endsAt: "x", left: -5, snooze: 7, sound: {}, name: 5 })).toMatchObject({ endsAt: null, left: null, snooze: 5, sound: "digital", name: "" });
  });
});

describe("the stopwatch", () => {
  it("counts through pauses, sleep and a reload", () => {
    let watch = startWatch(NEW_STOPWATCH, START);
    watch = stopWatch(watch, START + 1500);
    expect(elapsed(watch, START + HOUR)).toBe(1500);
    watch = readStopwatch(JSON.parse(JSON.stringify(startWatch(watch, START + HOUR))));
    expect(elapsed(watch, START + 3 * HOUR)).toBe(2 * HOUR + 1500);
  });
  // Old bug: a lap of 1:02:03 was shown as 02:03.
  it("shows the hours of a lap", () => {
    let watch = startWatch(NEW_STOPWATCH, START);
    for (const time of [HOUR + 123_450, HOUR + 133_450, HOUR + 153_460]) watch = addLap(watch, START + time);
    expect(lapList(watch).map((lap) => [lap.number, stopwatchTime(lap.split), stopwatchTime(lap.total), lap.mark])).toEqual([
      [3, "00:20.01", "1:02:33.46", null],
      [2, "00:10.00", "1:02:13.45", "best"],
      [1, "1:02:03.45", "1:02:03.45", "worst"],
    ]);
  });
  it("names no best of one lap or of equal laps", () => {
    const equal = [1000, 2000].reduce((watch, time) => addLap(watch, START + time), startWatch(NEW_STOPWATCH, START));
    expect(lapList(equal).map((lap) => lap.mark)).toEqual([null, null]);
    expect(lapList(NEW_STOPWATCH)).toEqual([]);
    expect(addLap(NEW_STOPWATCH, START)).toBe(NEW_STOPWATCH);
  });
  it("stays small enough to be saved", () => {
    const laps = Array.from({ length: 5000 }, (_, i) => 1e12 + i);
    expect(JSON.stringify(readStopwatch({ laps })).length).toBeLessThan(60 * 1024);
    expect(readStopwatch({ laps: [5, 3, "x"], elapsed: -1 })).toEqual({ startedAt: null, elapsed: 0, laps: [5] });
  });
});

it("sounds the same on the phone", () => {
  const kotlin = readFileSync(join(process.cwd(), "mobile/android/app/src/main/java/com/famora/mobile/clock/ClockSounds.kt"), "utf8");
  for (const [name, notes] of Object.entries(SOUND_NOTES)) {
    const line = kotlin.split("\n").find((text) => text.includes(`"${name}" to`))!;
    expect(line).toContain(notes[0].wave === "square" ? "SQUARE" : "SINE");
    expect([...line.matchAll(/(\d+) to (\d+)/g)].map((match) => [Number(match[1]), Number(match[2])])).toEqual(notes.map((note) => [note.freq, note.ms]));
    expect(line).toContain(`gap = ${LOOP_GAP[name as keyof typeof LOOP_GAP]}`);
  }
  expect(kotlin).toContain(`NOTE_GAP = ${NOTE_GAP}`);
  expect(kotlin).toContain(`longArrayOf(${VIBRATION.join(", ")})`);
});
