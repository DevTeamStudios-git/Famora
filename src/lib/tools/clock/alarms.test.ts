// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import cases from "./schedule-cases.json";
import {
  dayFor, isActive, mathsProblem, nextRing, readAlarm, readRingState, saveAlarm, snoozeAlarm, solves, switchAlarm, takeDue, upcoming,
  type Alarm, type RingState, type SavedAlarm,
} from "@/lib/tools/clock";

const PARIS = "Europe/Paris";
const at = (iso: string) => Date.parse(iso);
const alarm = (over: Partial<Alarm> = {}): Alarm => ({ ...readAlarm({ hour: 7, minute: 0, repeat: "daily", on: true })!, ...over });
const saved = (id: string, over: Partial<Alarm> = {}): SavedAlarm => ({ id, ...alarm(over) });
const looked = (iso: string): RingState => ({ checked: at(iso), snoozed: {} });

describe("when an alarm rings", () => {
  it.each(cases)("$name", ({ zone, after, alarm, next }) => {
    const read = readAlarm(alarm);
    const found = read && nextRing(read, at(after), zone);
    expect(found === null ? null : new Date(found).toISOString().replace(".000", "")).toBe(next);
  });
  it("aims a new alarm at today, or at tomorrow when the time has passed", () => {
    expect(dayFor(7, 0, at("2026-12-31T05:59:00Z"), PARIS)).toBe("2026-12-31");
    expect(dayFor(7, 0, at("2026-12-31T06:00:00Z"), PARIS)).toBe("2027-01-01");
  });
});

describe("a day with a fake clock", () => {
  beforeEach(() => void vi.useFakeTimers({ now: at("2026-12-25T05:00:00Z") }));
  afterEach(() => void vi.useRealTimers());
  const run = (alarms: SavedAlarm[], every: number, until: string) => {
    const rung: string[] = [];
    let state = readRingState(null, Date.now());
    const timer = setInterval(() => {
      const found = takeDue(alarms, state, Date.now(), PARIS);
      state = found.state;
      rung.push(...found.due.map((due) => `${due.id} ${new Date(due.at).toISOString().slice(8, 16)}${due.missed ? " missed" : ""}`));
    }, every);
    vi.advanceTimersByTime(at(until) - Date.now());
    clearInterval(timer);
    return rung;
  };

  // Old bug: it only rang when the page happened to look during second 0.
  it("rings once, however rarely or often the page looks", () => {
    for (const [every, until, expected] of [
      [250, "2026-12-25T06:03:00Z", ["a 25T06:00"]],
      [7_001, "2026-12-25T06:03:00Z", ["a 25T06:00"]],
      [61_000, "2026-12-26T07:00:00Z", ["a 25T06:00", "a 26T06:00"]],
    ] as const) {
      vi.setSystemTime(at("2026-12-25T05:57:00Z"));
      expect(run([saved("a")], every, until)).toEqual(expected);
    }
  });
  // Old bug: the second alarm of the same minute was lost.
  it("rings every alarm of the same minute", () => {
    expect(run([saved("a"), saved("b"), saved("c", { repeat: "weekends" })], 60_000, "2026-12-26T07:00:00Z")).toEqual([
      "a 25T06:00", "b 25T06:00", "a 26T06:00", "b 26T06:00", "c 26T06:00",
    ]);
  });
  it("says what was missed after a long sleep, without ringing a week of alarms", () => {
    expect(run([saved("a")], 5 * 86_400_000, "2026-12-30T06:00:00Z")).toEqual(["a 29T06:00 missed"]);
  });
});

describe("looking for due alarms", () => {
  it("survives a reload: the last look is saved", () => {
    const state = readRingState(JSON.parse(JSON.stringify(looked("2026-12-25T05:59:58Z"))), at("2026-12-25T06:00:03Z"));
    expect(takeDue([saved("a")], state, at("2026-12-25T06:00:03Z"), PARIS).due).toMatchObject([{ id: "a", missed: false }]);
  });
  it("does not ring for a time that had passed when the alarm was made", () => {
    const late = saved("a", { since: at("2026-12-25T06:05:00Z") });
    expect(takeDue([late], looked("2026-12-25T05:59:00Z"), at("2026-12-25T06:05:01Z"), PARIS).due).toEqual([]);
  });
  it("still rings after the clock was set back", () => {
    const state = readRingState(looked("2027-06-01T00:00:00Z"), at("2026-12-25T05:59:59Z"));
    expect(takeDue([saved("a")], state, at("2026-12-25T06:00:00Z"), PARIS).due).toHaveLength(1);
  });
  it("throws away a broken state", () => {
    const now = at("2026-12-25T06:00:00Z");
    for (const broken of [null, 5, "x", { checked: "a", snoozed: { a: null, b: { until: "1" } } }])
      expect(readRingState(broken, now)).toEqual({ checked: now, snoozed: {} });
  });
});

describe("snoozing", () => {
  // Old bug: snoozing made a second alarm called "Snooze", without a snooze of its own.
  it("keeps the alarm as it is, and rings again and again", () => {
    const wake = saved("a", { label: "Wake up", repeat: "once", date: "2026-12-25", snooze: 10 });
    const before = structuredClone(wake);
    let now = at("2026-12-25T06:00:00Z");
    let { due, state } = takeDue([wake], looked("2026-12-25T05:59:59Z"), now, PARIS);
    for (let round = 1; round <= 3; round++) {
      now += 20_000;
      state = snoozeAlarm(state, wake, due[0], now)!;
      expect(upcoming([wake], state, now, PARIS)).toEqual({ alarm: wake, at: now + 600_000 });
      expect(takeDue([wake], state, now + 599_999, PARIS).due).toEqual([]);
      now += 600_000;
      ({ due, state } = takeDue([wake], state, now, PARIS));
      expect(due).toEqual([{ id: "a", at: now, first: at("2026-12-25T06:00:00Z"), snoozed: round, missed: false }]);
    }
    expect(wake).toEqual(before);
  });
  it("is not there when it is off, and ends when the alarm is turned off", () => {
    const [none, some] = [saved("a", { snooze: 0 }), saved("b")];
    const now = at("2026-12-25T06:00:00Z");
    expect(snoozeAlarm(looked("2026-12-25T06:00:00Z"), none, { first: now, snoozed: 0 }, now)).toBeNull();
    const state = snoozeAlarm(looked("2026-12-25T06:00:00Z"), some, { first: now, snoozed: 0 }, now)!;
    expect(takeDue([{ ...some, on: false }], state, now + 600_000, PARIS)).toMatchObject({ due: [], state: { snoozed: {} } });
  });
});

describe("saving an alarm", () => {
  const now = at("2026-12-25T10:00:00Z");
  // Old bug: 18:30 became 6:30 after editing it with the 24-hour clock.
  it("keeps 18:30 at 18:30, whatever clock is shown", () => {
    const evening = alarm({ hour: 18, minute: 30 });
    expect(saveAlarm(evening, { ...evening, label: "Study" }, now, PARIS)).toMatchObject({ hour: 18, minute: 30, label: "Study" });
  });
  // Old bug: saving turned a disabled alarm on.
  it("leaves an alarm that is off, off", () => {
    const off = alarm({ on: false, repeat: "once" });
    expect(saveAlarm(off, { ...off, label: "x" }, now, PARIS)).toMatchObject({ on: false, label: "x" });
    const over = alarm({ repeat: "once", date: "2026-12-24" });
    expect(saveAlarm(over, { ...over, label: "x" }, now, PARIS).on).toBe(false);
    expect(saveAlarm(alarm(), alarm({ hour: 8 }), now, PARIS).on).toBe(true);
    expect(saveAlarm(null, alarm({ on: false }), now, PARIS).on).toBe(true);
  });
  // Old bug: custom days without a day was saved and never rang.
  it("does not take custom days without a day", () => {
    const none = alarm({ repeat: "custom", days: [] });
    expect(() => saveAlarm(null, none, now, PARIS)).toThrow("days");
    expect(switchAlarm({ ...none, on: false }, true, now, PARIS).on).toBe(false);
  });
  it("aims a once alarm again when it is changed or turned on", () => {
    const once = saveAlarm(null, alarm({ repeat: "once" }), now, PARIS);
    expect(once.date).toBe("2026-12-26");
    expect(isActive(once, at("2026-12-26T06:00:00Z"), PARIS)).toBe(false);
    const again = switchAlarm(once, true, at("2026-12-26T06:00:00Z"), PARIS);
    expect(again.date).toBe("2026-12-27");
    expect(saveAlarm(once, { ...once, hour: 23 }, now, PARIS).date).toBe("2026-12-25");
    expect(saveAlarm(once, { ...once, repeat: "daily" }, now, PARIS).date).toBeNull();
  });
});

describe("reading a saved alarm", () => {
  it("repairs what it can and refuses a time that is none", () => {
    expect(readAlarm({ hour: 7, minute: 5, label: `  ${"é".repeat(50)}`, repeat: "never", days: [9, 1, "2", 1], on: 1, sound: "x", snooze: -4, date: "soon" })).toEqual({
      hour: 7, minute: 5, label: "é".repeat(30), repeat: "once", days: [1], date: null, on: false, sound: "digital", snooze: 10, vibrate: true, challenge: "none", since: 0,
    });
    for (const time of [{}, { hour: 24, minute: 0 }, { hour: 7, minute: 60 }, { hour: "7", minute: 0 }, { hour: 1.5, minute: 0 }]) expect(readAlarm(time)).toBeNull();
    expect(readAlarm(null)).toBeNull();
  });
  it("cuts a label between characters, and takes out what is not text", () => {
    expect([...readAlarm({ hour: 1, minute: 1, label: "😀".repeat(31) })!.label]).toHaveLength(30);
    expect(readAlarm({ hour: 1, minute: 1, label: "a\n\u202eb" })!.label).toBe("a b");
    // It stays text; the screens show it as text too.
    expect(readAlarm({ hour: 1, minute: 1, label: "<img src=x onerror=1>" })!.label).toBe("<img src=x onerror=1>");
  });
});

describe("the sum that stops an alarm", () => {
  // Old bug: the screen for it crashed, and the alarm could not be stopped.
  it("always has an answer that can be typed", () => {
    for (let i = 0; i < 2000; i++) {
      const problem = mathsProblem();
      const [, a, sign, b] = /^(\d+) ([+−×]) (\d+)$/.exec(problem.text)!;
      expect(problem.answer).toBe(sign === "+" ? +a + +b : sign === "×" ? +a * +b : +a - +b);
      expect(problem.answer).toBeGreaterThanOrEqual(0);
      expect(solves(problem, ` ${problem.answer} `)).toBe(true);
    }
    expect(["", " ", "5", "4e0", "4.0"].some((typed) => solves({ text: "2 + 2", answer: 4 }, typed))).toBe(false);
  });
});
