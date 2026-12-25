// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CITIES, cityId, findCities, readAlarm, readCity, stableId } from "@/lib/tools/clock";
import { EXPORT_SCRIPT, IMPORT_BYTES, readOldClock } from "@/lib/tools/clock/import";

const NOW = Date.parse("2026-12-25T12:00:00Z");
const ZONE = "Europe/Paris";
const old = (over: object = {}) => ({ id: "al_1", h24: 6, min: 45, label: "Gym", repeat: "custom", days: [1, 3], sound: "loud", snooze: 15, vib: true, on: true, ...over });
const SAMPLES = [
  { id: "a1", h24: 7, min: 0, label: "Wake Up", repeat: "weekdays", days: [], sound: "digital", snooze: 10, vib: true, on: true },
  { id: "a2", h24: 9, min: 30, label: "Workout", repeat: "weekends", days: [], sound: "classic", snooze: 5, vib: true, on: false },
  { id: "a3", h24: 18, min: 30, label: "Study", repeat: "daily", days: [], sound: "gentle", snooze: 0, vib: false, on: true },
];
/** As localStorage gives it: text inside the text. */
const file = (parts: { cfg?: unknown; alarms?: unknown; world?: unknown }) => JSON.stringify({
  clk_cfg: parts.cfg === undefined ? null : JSON.stringify(parts.cfg),
  clk_alarms: parts.alarms === undefined ? null : JSON.stringify(parts.alarms),
  clk_world: parts.world === undefined ? null : JSON.stringify(parts.world),
});
const read = (parts: Parameters<typeof file>[0]) => readOldClock(file(parts), NOW, ZONE);

describe("moving over from the old Clock app", () => {
  it("takes over alarms, cities and settings", () => {
    const result = read({
      cfg: { format24h: true, theme: "light", defaultSnooze: 5, challenge: true, vibration: true },
      alarms: [old(), old({ id: "al_2", repeat: "once", days: [], h24: 23, min: 5 })],
      world: ["America/New_York", "Asia/Kolkata", "Europe/Zurich"],
    });
    expect(result.settings).toEqual({ timeFormat: "24h", theme: "light", "clock.snooze": "5", "clock.challenge": true, "clock.vibrate": true });
    expect(result.alarms.map((item) => item.data)).toMatchObject([
      { hour: 6, minute: 45, label: "Gym", repeat: "custom", days: [1, 3], sound: "loud", snooze: 15, vibrate: true, on: true, challenge: "maths" },
      { hour: 23, minute: 5, repeat: "once", date: "2026-12-25", on: true },
    ]);
    expect(result.cities.map((item) => item.data.name)).toEqual(["New York", "Mumbai", "Zurich"]);
    expect(result.skipped).toBe(0);
  });
  it("leaves the untouched examples behind, but keeps one that was changed", () => {
    expect(read({ alarms: SAMPLES })).toMatchObject({ alarms: [], samples: 3 });
    const changed = read({ alarms: [{ ...SAMPLES[0], min: 5 }, { ...SAMPLES[1], on: true }, SAMPLES[2]] });
    expect(changed.alarms).toHaveLength(2);
    expect(changed.samples).toBe(1);
  });
  it("gives the same ids every time, so importing twice adds nothing", () => {
    const parts = { alarms: [old(), old({ label: "Same id" }), old({ id: "al_2" })], world: ["Asia/Tokyo"] };
    const [one, two] = [read(parts), read(parts)];
    expect(one.alarms.map((item) => item.id)).toEqual(two.alarms.map((item) => item.id));
    expect(new Set(one.alarms.map((item) => item.id)).size).toBe(3);
    expect(one.cities[0].id).toBe(cityId("Tokyo"));
  });
  it("brings a custom alarm without days over turned off", () => {
    expect(read({ alarms: [old({ days: [] })] }).alarms[0].data).toMatchObject({ on: false, repeat: "custom" });
  });
  it("keeps hostile text as plain text and cuts it", () => {
    const [alarm] = read({ alarms: [old({ label: "<img src=x onerror=alert(1)>\u202e and more" })] }).alarms;
    expect(alarm.data.label).toBe("<img src=x onerror=alert(1)>");
  });
  it("counts what it cannot read and carries on", () => {
    const result = read({
      cfg: { format24h: "yes", theme: "<b>", defaultSnooze: 9999, challenge: 1 },
      alarms: [null, 4, "x", [], {}, old({ h24: 24 }), old({ h24: "7" }), old({ min: -1 }), old({ min: 1.5 }), old({ snooze: 1e9, sound: {}, repeat: "yearly", days: "all", id: { a: 1 } })],
      world: [null, "Mars/Base", "../../etc", {}, "Asia/Tokyo", "Asia/Tokyo"],
    });
    expect(result.settings).toEqual({});
    expect(result.alarms).toHaveLength(1);
    expect(result.alarms[0].data).toMatchObject({ snooze: 10, sound: "digital", repeat: "once", days: [] });
    expect(result.cities).toHaveLength(1);
    expect(result.skipped).toBe(9 + 4);
  });
  it.each(["", "{oops", "null", "[]", "{}", '"clk_alarms"', '{"alarms":[]}', '{"__proto__":{"clk_alarms":"[]"}}'])("refuses %s", (text) => {
    expect(() => readOldClock(text, NOW, ZONE)).toThrow("This is not data from the old Clock app.");
  });
  it("survives broken text inside, a flood of alarms and a huge file", () => {
    expect(readOldClock('{"clk_alarms":"[{","clk_cfg":"{\\"__proto__\\":{\\"format24h\\":true}}"}', NOW, ZONE)).toMatchObject({ alarms: [], settings: {} });
    const flood = read({ alarms: Array.from({ length: 5000 }, (_, i) => old({ id: `al_${i}` })) });
    expect(flood.alarms).toHaveLength(200);
    expect(flood.skipped).toBe(4800);
    expect(() => readOldClock(" ".repeat(IMPORT_BYTES + 1), NOW, ZONE)).toThrow("too large");
  });
  it("saves nothing the Clock could not read back", () => {
    for (const { data } of read({ alarms: [old()] }).alarms) expect(readAlarm(data)).toEqual(data);
  });
  it("comes with a script that only reads the three keys", () => {
    expect(EXPORT_SCRIPT.match(/clk_\w+/g)).toEqual(["clk_cfg", "clk_alarms", "clk_world"]);
    expect(EXPORT_SCRIPT).not.toMatch(/eval|Function|fetch|setItem|removeItem/);
  });
});

describe("cities", () => {
  it("has the 37 of the old app, each with a zone this browser knows", () => {
    expect(CITIES).toHaveLength(37);
    expect(new Set(CITIES.map(([name]) => cityId(name))).size).toBe(37);
    for (const [name, zone] of CITIES) expect(readCity({ name, zone }), name).toMatchObject({ name, zone });
  });
  it("finds a city in the member's language, in English and without accents", () => {
    const fr = (key: string) => ({ London: "Londres" })[key] ?? key;
    for (const query of ["londr", "LONDON", "europe lon"]) expect(findCities(query, fr).map((city) => city.name)).toContain("London");
    expect(findCities("sao", fr).map((city) => city.name)).toEqual(["São Paulo"]);
    expect(findCities("zzz", fr)).toEqual([]);
  });
  it("refuses a record without a real zone", () => {
    for (const data of [null, {}, { zone: "x" }, { zone: 3 }]) expect(readCity(data)).toBeNull();
  });
  it("makes ids that count as UUIDs", () => {
    for (const text of ["", "a", "é".repeat(500)]) expect(stableId(text)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
