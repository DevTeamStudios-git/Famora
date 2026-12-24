import { describe, expect, it } from "vitest";
import { DEFAULT_QUIET, isMuted, isQuiet, mayInterrupt, muteEnd, type QuietHours } from "@/lib/notifications/settings";

const quiet = (patch: Partial<QuietHours> = {}): QuietHours => ({ ...DEFAULT_QUIET, enabled: true, timeZone: "America/Toronto", ...patch });
const at = (iso: string) => new Date(iso);

describe("quiet hours", () => {
  it("are off until turned on", () => {
    expect(isQuiet(DEFAULT_QUIET, at("2026-12-23T23:00:00Z"))).toBe(false);
  });
  it("follow the member's own clock and end on time", () => {
    // 22:00 in Toronto is 03:00 UTC in winter.
    expect(isQuiet(quiet(), at("2026-12-24T02:59:00Z"))).toBe(false);
    expect(isQuiet(quiet(), at("2026-12-24T03:00:00Z"))).toBe(true);
    expect(isQuiet(quiet(), at("2026-12-24T11:59:00Z"))).toBe(true);
    expect(isQuiet(quiet(), at("2026-12-24T12:00:00Z"))).toBe(false);
  });
  it("give a night to the day it starts on", () => {
    const friday = quiet({ days: [5] });
    expect(isQuiet(friday, at("2026-12-26T04:00:00Z"))).toBe(true); // Friday 23:00
    expect(isQuiet(friday, at("2026-12-26T10:00:00Z"))).toBe(true); // Saturday 05:00
    expect(isQuiet(friday, at("2026-12-27T04:00:00Z"))).toBe(false); // Saturday 23:00
    expect(isQuiet(friday, at("2026-12-25T10:00:00Z"))).toBe(false); // Friday 05:00
  });
  it("can sit inside one day", () => {
    const lunch = quiet({ start: "12:00", end: "13:00", days: [3] });
    expect(isQuiet(lunch, at("2026-12-23T17:30:00Z"))).toBe(true);
    expect(isQuiet(lunch, at("2026-12-23T18:00:00Z"))).toBe(false);
    expect(isQuiet(lunch, at("2026-12-24T17:30:00Z"))).toBe(false);
  });
  it("keep their times when daylight saving starts and ends", () => {
    // 8 March 2026: clocks go from 02:00 to 03:00. 07:00 is 11:00 UTC from then on.
    expect(isQuiet(quiet(), at("2026-03-08T10:59:00Z"))).toBe(true);
    expect(isQuiet(quiet(), at("2026-03-08T11:00:00Z"))).toBe(false);
    // 1 November 2026: 01:30 happens twice, and both are quiet. 07:00 is 12:00 UTC again.
    expect(isQuiet(quiet(), at("2026-11-01T05:30:00Z"))).toBe(true);
    expect(isQuiet(quiet(), at("2026-11-01T06:30:00Z"))).toBe(true);
    expect(isQuiet(quiet(), at("2026-11-01T11:59:00Z"))).toBe(true);
    expect(isQuiet(quiet(), at("2026-11-01T12:00:00Z"))).toBe(false);
  });
});

describe("what may interrupt", () => {
  const night = at("2026-12-24T04:00:00Z");
  const noon = at("2026-12-24T17:00:00Z");
  const dm = { type: "NEW_DM", direct: true };
  const chat = { type: "NEW_FAMILY_MESSAGE", direct: false };
  const mention = { type: "MENTION", direct: false };
  const alert = { type: "SECURITY_ALERT", direct: false };
  const allowed = (mode: string, settings: QuietHours, now: Date) =>
    [dm, chat, mention, alert].map((item) => mayInterrupt(item, { mode, quiet: settings }, now));

  it("lets everything through normally", () => {
    for (const mode of ["AUTOMATIC", "AWAY", "INVISIBLE"]) expect(allowed(mode, quiet(), noon)).toEqual([true, true, true, true]);
  });
  it("keeps only direct messages and mentions when busy", () => {
    expect(allowed("BUSY", quiet(), noon)).toEqual([true, false, true, true]);
  });
  it("keeps only security alerts with do not disturb or in quiet hours", () => {
    expect(allowed("DND", quiet({ allowDirect: true }), noon)).toEqual([false, false, false, true]);
    expect(allowed("AUTOMATIC", quiet(), night)).toEqual([false, false, false, true]);
  });
  it("lets direct messages through quiet hours when asked, but not through do not disturb", () => {
    expect(allowed("AUTOMATIC", quiet({ allowDirect: true }), night)).toEqual([true, false, false, true]);
    expect(allowed("DND", quiet({ allowDirect: true }), night)).toEqual([false, false, false, true]);
  });
});

describe("muting", () => {
  it("ends by itself, or never", () => {
    const now = Date.parse("2026-12-24T12:00:00Z");
    for (const [choice, hours] of [["1h", 1], ["8h", 8], ["1w", 168]] as const) {
      const row = { muted: true, mutedUntil: muteEnd(choice, now) };
      expect(isMuted(row, now + hours * 3_600_000 - 1)).toBe(true);
      expect(isMuted(row, now + hours * 3_600_000)).toBe(false);
    }
    expect(isMuted({ muted: true, mutedUntil: muteEnd("forever", now) }, now + 1e12)).toBe(true);
    expect(isMuted({ muted: false, mutedUntil: null }, now)).toBe(false);
    expect(isMuted(null, now)).toBe(false);
  });
});
