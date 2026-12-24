import { describe, expect, it } from "vitest";
import { endOfDay } from "./end-of-day";
import { shownState, statusLine, type DeviceActivity } from "./status";

const NOW = Date.parse("2026-12-24T12:00:00Z");
const device = (heartbeat: number, touched: number, foreground = true): DeviceActivity => ({
  heartbeatAt: new Date(NOW - heartbeat * 60_000),
  lastActiveAt: new Date(NOW - touched * 60_000),
  foreground,
});
const state = (devices: DeviceActivity[], mode: Parameters<typeof shownState>[0]["mode"] = "AUTOMATIC", sharing = true) =>
  shownState({ mode, devices, sharing }, NOW);

describe("what others see", () => {
  it("is offline without a heartbeat for 5 minutes, whatever was chosen", () => {
    expect(state([])).toBe("OFFLINE");
    expect(state([device(5, 5)])).toBe("OFFLINE");
    expect(state([device(6, 6)], "AVAILABLE")).toBe("OFFLINE");
    expect(state([device(4.9, 5)])).toBe("ONLINE");
  });
  it("is offline while sharing is off", () => {
    expect(state([device(0, 0)], "BUSY", false)).toBe("OFFLINE");
  });
  it("is the chosen status before anything automatic", () => {
    for (const mode of ["AVAILABLE", "BUSY", "DND", "AWAY"] as const) expect(state([device(0, 0)], mode)).toBe(mode);
    expect(state([device(0, 60, false)], "AVAILABLE")).toBe("AVAILABLE");
  });
  it("is away after 10 minutes without activity, or in the background", () => {
    expect(state([device(0, 9.9)])).toBe("ONLINE");
    expect(state([device(0, 10)])).toBe("AWAY");
    expect(state([device(0, 0, false)])).toBe("AWAY");
  });
  it("counts as active when any device is", () => {
    expect(state([device(0, 30), device(0, 1, false), device(1, 1)])).toBe("ONLINE");
    expect(state([device(0, 30), device(9, 1)])).toBe("AWAY");
  });
});

describe("the end of today", () => {
  const end = (at: string, zone: string) => endOfDay(new Date(at), zone).toISOString();
  it("follows the time zone", () => {
    expect(end("2026-12-24T12:00:00Z", "UTC")).toBe("2026-12-25T00:00:00.000Z");
    expect(end("2026-12-25T03:00:00Z", "America/Toronto")).toBe("2026-12-25T05:00:00.000Z");
    expect(end("2026-12-24T12:00:00Z", "Asia/Kolkata")).toBe("2026-12-24T18:30:00.000Z");
  });
  it("gets the days right when the clocks change", () => {
    expect(end("2027-03-14T05:30:00Z", "America/Toronto")).toBe("2027-03-15T04:00:00.000Z");
    expect(end("2026-11-01T04:00:00Z", "America/Toronto")).toBe("2026-11-02T05:00:00.000Z");
  });
  it("refuses an unknown time zone", () => expect(() => end("2026-12-24T12:00:00Z", "Mars/Base")).toThrow());
});

it("writes a status in one line", () => {
  expect(statusLine("Busy")).toBe("Busy");
  expect(statusLine("Busy", { emoji: "🎧", message: null })).toBe("Busy · 🎧");
  expect(statusLine("Busy", { emoji: "🎧", message: "Studying" })).toBe("Busy · 🎧 Studying");
});
