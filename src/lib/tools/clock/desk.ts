import { LATE, nextRing, readRingState, takeDue, type Due, type RingState, type SavedAlarm } from "./alarms";
import { overtime, timerPhase, type Timer } from "./timers";

/**
 * What a browser keeps about ringing, on that browser only. It is saved, so an
 * alarm that rings still rings after a reload, and every open tab shows it.
 */
export type Ringing = Due & { /** When this browser started to ring. */ since: number };
export type Desk = RingState & { ringing: Ringing[]; missed: Due[] };
const MISSED_LIMIT = 20;

export function readDesk(value: unknown, now: number): Desk {
  const from = value && typeof value === "object" ? (value as Partial<Desk>) : {};
  return {
    ...readRingState(value, now),
    ringing: Array.isArray(from.ringing) ? from.ringing : [],
    missed: Array.isArray(from.missed) ? from.missed : [],
  };
}

/** Looks what is due now. `started` is what begins to ring with this look. */
export function look(alarms: readonly SavedAlarm[], desk: Desk, now: number, zone: string): { desk: Desk; started: Ringing[]; changed: boolean } {
  const { due, state } = takeDue(alarms, desk, now, zone);
  const started = due.filter((item) => !item.missed).map((item) => ({ ...item, since: now }));
  const again = new Set(due.map((item) => item.id));
  const still = desk.ringing.filter((item) => {
    const alarm = alarms.find((other) => other.id === item.id);
    // Deleted, turned off or changed meanwhile, maybe on another device.
    return alarm?.on && alarm.since <= item.since && !again.has(item.id);
  });
  const given = still.filter((item) => now - item.since > LATE);
  const missed = [...due.filter((item) => item.missed), ...given.map((item) => ({ ...item, missed: true }))];
  const next: Desk = {
    ...state,
    ringing: [...still.filter((item) => !given.includes(item)), ...started],
    missed: missed.length ? [...desk.missed, ...missed].slice(-MISSED_LIMIT) : desk.missed,
  };
  const changed = due.length > 0 || next.ringing.length !== desk.ringing.length || Object.keys(next.snoozed).length !== Object.keys(desk.snoozed).length;
  return { desk: next, started, changed };
}
export const stopRinging = (desk: Desk, id: string): Desk => ({ ...desk, ringing: desk.ringing.filter((item) => item.id !== id) });
export function snoozeRinging(desk: Desk, alarm: SavedAlarm, now: number): Desk {
  const item = desk.ringing.find((other) => other.id === alarm.id);
  if (!item || !alarm.snooze) return desk;
  const snooze = { until: now + alarm.snooze * 60_000, first: item.first, count: item.snoozed + 1 };
  return { ...stopRinging(desk, alarm.id), snoozed: { ...desk.snoozed, [alarm.id]: snooze } };
}

/** A timer makes noise on the device that started it, and not for ever. */
export const timerRings = (timer: Timer, now: number, device: string | null) =>
  timerPhase(timer, now) === "done" && timer.device !== null && timer.device === device && overtime(timer, now) <= LATE;

/** The next moment something changes by itself; null when nothing waits. */
export function nextLook(alarms: readonly SavedAlarm[], timers: readonly Timer[], desk: Desk, now: number, zone: string): number | null {
  const moments = [
    ...alarms.map((alarm) => nextRing(alarm, now, zone)),
    ...Object.values(desk.snoozed).map((item) => item.until),
    ...desk.ringing.map((item) => item.since + LATE + 1),
    ...timers.flatMap(({ endsAt }) => (endsAt === null ? [] : [endsAt, endsAt + LATE + 1])),
  ].filter((at): at is number => at !== null && at > now);
  return moments.length ? Math.min(...moments) : null;
}
