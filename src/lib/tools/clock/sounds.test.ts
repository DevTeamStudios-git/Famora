import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CLOCK_SETTINGS } from "@/lib/tools/clock-settings";
import { RECORD_LIMITS } from "@/lib/tools/records";
import { readSettings, writeSetting } from "@/lib/tools/settings";
import {
  dropOwnSound, isOwnSound, OWN_MS, OWN_RATE, ownSoundRecords, PART_BYTES, partData, PATTERNS, readAlarm, readOwnSound, readSound, readTimer,
  renderPattern, SOUND_NAMES, soundName, SOUNDS, VIBRATION,
} from "@/lib/tools/clock";
import { decodeSound, encodeSound, fromParts, levelSound, toParts } from "@/lib/tools/clock/codec";

const ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const CASES = join(process.cwd(), "src/lib/tools/clock/sound-cases.json");
const round = (value: number) => Math.round(value * 1e4) / 1e4 + 0;
/** Something like a voice: two tones that swell, with a loud click. */
const recording = (length: number, strength = 1) =>
  Float32Array.from({ length }, (_, i) => strength * (i === 700 ? 1 : 0.4 * Math.sin(i / 9) * Math.sin(i / 400) + 0.2 * Math.sin(i / 2.3)));
const power = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);

describe("the built-in sounds", () => {
  // ClockTonesTest.kt reads the same file. Delete it and run this test to make it again.
  it("are the same on the phone", () => {
    const quiet = recording(3000, 0.1);
    levelSound(quiet, 1000);
    const now = {
      sounds: Object.fromEntries(SOUNDS.map((sound) => {
        const samples = renderPattern(PATTERNS[sound], 8000);
        return [sound, { length: samples.length, every97: [...samples].filter((_, i) => i % 97 === 0).map(round) }];
      })),
      recording: [...recording(1500)].map(round),
      encoded: toParts(encodeSound(recording(1500).map(round)), 1e6)[0],
      decodedEvery7: [...decodeSound(encodeSound(recording(1500).map(round)))].filter((_, i) => i % 7 === 0).map(round),
      quiet: [...recording(3000, 0.1)].map((value) => Math.round(value * 1e6) / 1e6),
      leveledEvery11: [...quiet].filter((_, i) => i % 11 === 0).map(round),
    };
    if (!existsSync(CASES)) writeFileSync(CASES, `${JSON.stringify(now)}\n`);
    expect(JSON.parse(readFileSync(CASES, "utf8"))).toEqual(now);
    const kotlin = readFileSync(join(process.cwd(), "mobile/android/app/src/main/java/com/famora/mobile/clock/ClockSounds.kt"), "utf8");
    expect(kotlin).toContain(`longArrayOf(${VIBRATION.join(", ")})`);
    const store = readFileSync(join(process.cwd(), "mobile/android/app/src/main/java/com/famora/mobile/clock/ClockStore.kt"), "utf8");
    expect(store).toContain(`getInt("volume", ${CLOCK_SETTINGS["clock.volume"].default})`);
  });
  // The complaint: Android 1.7 was too quiet. Over half a second its "digital" had a power of 0.13 and its "loud" 0.17.
  it("are loud, and never too loud to play", () => {
    for (const sound of SOUNDS) {
      const samples = renderPattern(PATTERNS[sound], OWN_RATE);
      expect(samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0)).toBeLessThanOrEqual(0.96);
      const second = Math.max(...Array.from({ length: Math.ceil(samples.length / 11025) }, (_, i) => power(samples.slice(i * 11025, (i + 1) * 11025))));
      expect(second, sound).toBeGreaterThan({ loud: 0.7, digital: 0.6 }[sound as string] ?? 0.2);
    }
  });
  it("are all in the settings", () => {
    expect(CLOCK_SETTINGS["clock.sound"].options).toEqual(SOUND_NAMES);
  });
});

describe("an own sound", () => {
  it("keeps its shape in our format", () => {
    const samples = recording(OWN_RATE);
    const back = decodeSound(encodeSound(samples));
    expect(back).toHaveLength(OWN_RATE - (OWN_RATE % 2));
    expect(power(back.map((value, i) => value - samples[i]))).toBeLessThan(power(samples) / 10);
  });
  it("is made loud without breaking up, and silence is told", () => {
    const quiet = recording(OWN_RATE * 2, 0.05);
    expect(levelSound(quiet, OWN_RATE)).toBe(true);
    expect(power(quiet)).toBeGreaterThan(0.2);
    expect(quiet.reduce((max, value) => Math.max(max, Math.abs(value)), 0)).toBeLessThanOrEqual(0.951);
    expect(levelSound(new Float32Array(1000), OWN_RATE)).toBe(false);
  });
  it("fits in records the server takes, also at its longest", () => {
    const bytes = new Uint8Array(((OWN_MS / 1000) * OWN_RATE) / 2).map((_, i) => (i * 7919) >> 3);
    const parts = toParts(bytes, PART_BYTES);
    const records = ownSoundRecords(ID, " Morning\nsong ", OWN_MS, parts, 5);
    for (const { change } of records) expect(JSON.stringify(change()).length).toBeLessThan(RECORD_LIMITS.dataBytes);
    const info = readOwnSound(records[0].change())!;
    expect(info).toMatchObject({ name: "Morning song", ms: OWN_MS, added: 5 });
    expect(info.parts).toEqual(records.slice(1).map((record) => record.id));
    expect(fromParts(records.slice(1).map((record) => partData(record.change())!))).toEqual(bytes);
    expect(dropOwnSound(ID, info.parts).map((record) => [record.id, record.change()])).toEqual(records.map((record) => [record.id, null]));
  });
  it("is refused when it is broken or hostile", () => {
    const good = { name: "A", ms: 1000, parts: [ID] };
    expect(readOwnSound(good)).not.toBeNull();
    for (const bad of [null, {}, { ...good, ms: 1e9 }, { ...good, ms: "1" }, { ...good, parts: [] }, { ...good, parts: ["../../x"] }, { ...good, parts: Array(9).fill(ID) }, { ...good, parts: "x" }])
      expect(readOwnSound(bad)).toBeNull();
    for (const bad of [null, {}, { data: 5 }, { data: "" }, { data: "<b>" }, { data: "A".repeat(70_000) }]) expect(partData(bad)).toBeNull();
  });
  it("is known by alarms, timers and settings; anything else rings with the first sound", () => {
    const own = `own:${ID}`;
    expect(readAlarm({ hour: 7, minute: 0, sound: own })?.sound).toBe(own);
    expect(readTimer({ duration: 1000, sound: own })?.sound).toBe(own);
    expect(readSettings(CLOCK_SETTINGS, { "clock.sound": own })["clock.sound"]).toBe(own);
    expect(writeSetting(CLOCK_SETTINGS, {}, "clock.sound", own)).toEqual({ "clock.sound": own });
    for (const bad of ["own:", "own:../../secret", `own:${ID}/..`, `own:${ID}\n`, "x", 5, null, {}]) {
      expect(isOwnSound(bad)).toBe(false);
      expect(readSound(bad)).toBe("digital");
    }
    expect(readSettings(CLOCK_SETTINGS, { "clock.sound": "own:../x" })["clock.sound"]).toBe("digital");
  });
  it("is named after its file", () => {
    expect(soundName("Morning_song.final.mp3")).toBe("Morning song.final");
    expect(soundName("\u202e<b>.wav")).toBe("<b>");
  });
});

it("keeps the volume in its limits", () => {
  const volume = (stored?: number) => readSettings(CLOCK_SETTINGS, stored === undefined ? {} : { "clock.volume": stored })["clock.volume"];
  expect([volume(), volume(0), volume(47), volume(500)]).toEqual([80, 10, 50, 100]);
});
