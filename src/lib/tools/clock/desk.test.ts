// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  look, nextLook, readAlarm, readDesk, readTimer, snoozeRinging, startTimer, stopRinging, timerRings, saveAlarm,
  shownHour, typedHour, typedNumber, step, until, withHalf, type Alarm, type SavedAlarm,
} from "@/lib/tools/clock";

const ZONE = "Europe/Paris";
const at = (iso: string) => Date.parse(iso);
const MINUTE = 60_000;
const saved = (id: string, over: Partial<Alarm> = {}): SavedAlarm => ({ id, ...readAlarm({ hour: 7, minute: 0, repeat: "daily", on: true, snooze: 5 })!, ...over });
const SEVEN = at("2026-12-25T06:00:00Z");
const before = readDesk({ checked: SEVEN - MINUTE }, SEVEN);

describe("ringing in a browser", () => {
  it("rings both alarms of one minute, also after a reload", () => {
    const { desk, started, changed } = look([saved("a"), saved("b")], before, SEVEN + 200, ZONE);
    expect(started.map((item) => item.id)).toEqual(["a", "b"]);
    expect(changed).toBe(true);
    const reloaded = readDesk(JSON.parse(JSON.stringify(desk)), SEVEN + 5000);
    const next = look([saved("a"), saved("b")], reloaded, SEVEN + 5000, ZONE);
    expect(next.desk.ringing).toHaveLength(2);
    expect(next.started).toEqual([]);
    expect(next.changed).toBe(false);
  });
  it("snoozes one alarm, keeps its name and settings, and rings it again", () => {
    const alarms = [saved("a", { label: "Up" }), saved("b")];
    const { desk } = look(alarms, before, SEVEN, ZONE);
    const snoozed = snoozeRinging(desk, alarms[0], SEVEN + 1000);
    expect(snoozed.ringing.map((item) => item.id)).toEqual(["b"]);
    const again = look(alarms, stopRinging(snoozed, "b"), SEVEN + 1000 + 5 * MINUTE, ZONE);
    expect(again.started).toMatchObject([{ id: "a", first: SEVEN, snoozed: 1 }]);
  });
  it("does not snooze an alarm without a snooze", () => {
    const { desk } = look([saved("a", { snooze: 0 })], before, SEVEN, ZONE);
    expect(snoozeRinging(desk, saved("a", { snooze: 0 }), SEVEN)).toBe(desk);
  });
  it("stops when the alarm is deleted, turned off or changed elsewhere", () => {
    const { desk } = look([saved("a")], before, SEVEN, ZONE);
    for (const alarms of [[], [saved("a", { on: false })], [saved("a", { since: SEVEN + 500 })]])
      expect(look(alarms, desk, SEVEN + 1000, ZONE)).toMatchObject({ desk: { ringing: [] }, changed: true });
  });
  it("gives up after ten minutes and says so", () => {
    const { desk } = look([saved("a")], before, SEVEN, ZONE);
    const later = look([saved("a")], desk, SEVEN + 10 * MINUTE + 1, ZONE).desk;
    expect(later.ringing).toEqual([]);
    expect(later.missed).toMatchObject([{ id: "a", missed: true }]);
  });
  it("tells about an alarm that came while everything was closed, without noise", () => {
    const { desk, started } = look([saved("a")], before, SEVEN + 3 * 60 * MINUTE, ZONE);
    expect(started).toEqual([]);
    expect(desk.missed).toMatchObject([{ id: "a", at: SEVEN }]);
  });
  it("reads rubbish as an empty desk", () => {
    for (const value of [null, 4, "x", { ringing: 3, missed: {}, snoozed: null, checked: "a" }])
      expect(readDesk(value, 1000)).toEqual({ checked: 1000, snoozed: {}, ringing: [], missed: [] });
  });
  it("knows when to look next", () => {
    const running = startTimer(readTimer({ duration: 5 * MINUTE })!, SEVEN - 10 * MINUTE, "here");
    expect(nextLook([saved("a")], [running], before, SEVEN - 10 * MINUTE, ZONE)).toBe(SEVEN - 5 * MINUTE);
    expect(nextLook([saved("a")], [], before, SEVEN - 10 * MINUTE, ZONE)).toBe(SEVEN);
    expect(nextLook([], [], before, SEVEN, ZONE)).toBeNull();
  });
});

describe("whose timer rings", () => {
  const done = startTimer(readTimer({ duration: MINUTE })!, 0, "here");
  it("only where it was started, and for ten minutes", () => {
    expect(timerRings(done, MINUTE - 1, "here")).toBe(false);
    expect(timerRings(done, MINUTE, "here")).toBe(true);
    expect(timerRings(done, MINUTE, "there")).toBe(false);
    expect(timerRings({ ...done, device: null }, MINUTE, null)).toBe(false);
    expect(timerRings(done, 12 * MINUTE, "here")).toBe(false);
  });
});

describe("entering a time", () => {
  it("keeps 18:30 in the evening whatever the clock shows (old bug)", () => {
    const evening = saved("a", { hour: 18, minute: 30 });
    for (const twelve of [true, false]) {
      const shown = shownHour(evening.hour, twelve);
      expect(typedHour(String(shown), twelve, evening.hour)).toBe(18);
    }
    expect(saveAlarm(evening, { ...evening, label: "x" }, SEVEN, ZONE)).toMatchObject({ hour: 18, minute: 30 });
  });
  it.each([["12", true, 3, 0], ["12", true, 15, 12], ["6", true, 9, 6], ["6", true, 21, 18], ["18", true, 3, 18], ["0", true, 15, 0], ["7", false, 20, 7], ["23", false, 0, 23], ["24", false, 0, null], ["", true, 0, null], ["-1", false, 0, null], ["1e1", false, 0, null]] as const)(
    "reads %s (12-hour: %s, now %i) as %s", (text, twelve, current, hour) => expect(typedHour(text, twelve, current)).toBe(hour));
  it("steps around the end", () => {
    expect(step(59, 1, 59)).toBe(0);
    expect(step(0, -1, 23)).toBe(23);
    expect(typedNumber("60", 59)).toBeNull();
    expect([withHalf(12, false), withHalf(12, true), withHalf(18, false)]).toEqual([0, 12, 6]);
  });
  it("counts a started minute", () => {
    expect(until(1)).toEqual({ days: 0, hours: 0, minutes: 1 });
    expect(until(26 * 60 * MINUTE + 1)).toEqual({ days: 1, hours: 2, minutes: 1 });
  });
});
