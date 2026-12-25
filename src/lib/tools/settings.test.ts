import { describe, expect, it } from "vitest";
import {
  ACCENTS, LOOKS, SUITE_SETTINGS, accentOf, readSetting, comboConflicts, comboOf, contrast, formatDate, formatDecimal, lookOf,
  normalizeCombo, numberStyle, readSettings, readable, resetSection, searchSettings, timeOptions, writeSetting, type Look, type SettingDefs,
} from "@/lib/tools/settings";
import { BackupError, makeBackup, readBackup } from "@/lib/tools/backup";
import fr from "@/lib/i18n/messages/fr.json";

const key = (name: string, held: Partial<KeyboardEvent> = {}) => ({ key: name, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...held });

describe("settings", () => {
  it("falls back to the default for anything invalid", () => {
    const values = readSettings(SUITE_SETTINGS, { theme: "<script>", textSize: 9999, radius: Number.NaN, glass: "yes", accent: "red;}", volume: 52 });
    expect(values).toMatchObject({ theme: "system", textSize: 150, radius: 100, glass: true, accent: "blue", volume: 50 });
    expect(readSettings(SUITE_SETTINGS, null).font).toBe("tempo");
    expect(readSettings(SUITE_SETTINGS, { accent: "#12ab9F" }).accent).toBe("#12ab9F");
  });
  it("stores only what differs from the default", () => {
    const changed = writeSetting(SUITE_SETTINGS, {}, "theme", "amoled");
    expect(changed).toEqual({ theme: "amoled" });
    expect(writeSetting(SUITE_SETTINGS, changed, "theme", "system")).toEqual({});
    expect(writeSetting(SUITE_SETTINGS, changed, "unknown", 1)).toBe(changed);
  });
  it("resets one section and leaves other tools alone", () => {
    const stored = { theme: "dark", textSize: 120, "clock.face": "flip" };
    expect(resetSection(SUITE_SETTINGS, stored, "Text")).toEqual({ theme: "dark", "clock.face": "flip" });
  });
  it("finds settings in both languages, without accents", () => {
    const t = (text: string) => (fr as Record<string, string>)[text] ?? text;
    expect(searchSettings(SUITE_SETTINGS, "dark", t)).toContain("theme");
    expect(searchSettings(SUITE_SETTINGS, "theme sombre", t)).toContain("theme");
    expect(searchSettings(SUITE_SETTINGS, "zzz", t)).toEqual([]);
    expect(searchSettings(SUITE_SETTINGS, " ", t)).toHaveLength(Object.keys(SUITE_SETTINGS).length);
  });
});

describe("colours", () => {
  it("measures WCAG contrast", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21);
    expect(contrast("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
  });
  it("keeps every preset and every theme readable", () => {
    for (const look of Object.keys(LOOKS) as Look[]) {
      const { surface, bg, ink, muted, danger } = LOOKS[look];
      for (const color of [ink, muted, danger]) for (const under of [surface, bg]) expect(contrast(color, under)).toBeGreaterThanOrEqual(4.5);
      for (const [accent] of ACCENTS) {
        const colors = accentOf(accent, look);
        expect(contrast(colors.fill, colors.ink), `${accent} ${look}`).toBeGreaterThanOrEqual(4.5);
        expect(colors.faint, `${accent} ${look}`).toBe(false);
      }
    }
  });
  it("warns about a faint custom colour and still writes readable text", () => {
    const pale = accentOf("#FFF6C8", "light");
    expect(pale.faint).toBe(true);
    expect(contrast(pale.text, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    for (const color of ["#000000", "#FFFFFF", "#7F7F7F", "#FF0000"]) for (const look of Object.keys(LOOKS) as Look[]) {
      const colors = accentOf(color, look);
      expect(contrast(colors.fill, colors.ink)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colors.text, LOOKS[look].bg)).toBeGreaterThanOrEqual(4.5);
    }
    expect(readable("#0B57D0", ["#FFFFFF"])).toBe("#0B57D0");
  });
  it("follows the system theme only when asked", () => {
    expect([lookOf("system", true), lookOf("system", false), lookOf("amoled", false)]).toEqual(["dark", "light", "amoled"]);
  });
});

describe("numbers, dates and times", () => {
  const auto = { decimal: "auto", grouping: "auto" } as const;
  it("follows the language until the member chooses", () => {
    expect(formatDecimal("1234567.50", numberStyle(auto, "en"))).toBe("1,234,567.50");
    expect(formatDecimal("-1234.5", numberStyle(auto, "de"))).toBe("−1.234,5");
    expect(formatDecimal("1234.5", numberStyle({ decimal: "comma", grouping: "space" }, "en"))).toBe("1\u202F234,5");
    expect(formatDecimal("1234.5", numberStyle({ decimal: "point", grouping: "none" }, "fr"))).toBe("1234.5");
  });
  it("never uses one character for both separators", () => {
    for (const decimal of ["auto", "point", "comma"] as const) for (const grouping of ["auto", "none", "comma", "point"] as const) for (const locale of ["en", "fr", "de", "es", "pt", "it"]) {
      const style = numberStyle({ decimal, grouping }, locale);
      expect(style.group).not.toBe(style.decimal);
    }
  });
  it("keeps every digit of a long number", () => {
    expect(formatDecimal("12345678901234567890.123456789012345678901", numberStyle(auto, "en"))).toBe("12,345,678,901,234,567,890.123456789012345678901");
  });
  it("writes dates in the chosen order and time zone", () => {
    const date = new Date("2026-12-25T03:00:00Z");
    expect(formatDate(date, { dateFormat: "ymd" }, "fr", "America/Toronto")).toBe("2026-12-24");
    expect(formatDate(date, { dateFormat: "dmy" }, "fr", "UTC")).toBe("25/12/2026");
    expect(formatDate(date, { dateFormat: "mdy" }, "fr", "UTC")).toBe("12/25/2026");
  });
  it("writes midnight as 00:00", () => {
    for (const locale of ["en", "fr", "de"])
      expect(new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: "UTC", ...timeOptions({ timeFormat: "24h" }) }).format(new Date(0))).toBe("00:00");
  });
});

describe("shortcuts", () => {
  it("reads what was pressed", () => {
    expect(comboOf(key("z", { ctrlKey: true }))).toBe("Ctrl+Z");
    expect(comboOf(key("Z", { metaKey: true, shiftKey: true }))).toBe("Ctrl+Shift+Z");
    expect(comboOf(key("+", { shiftKey: true }))).toBe("Plus");
    expect(comboOf(key("%", { shiftKey: true }))).toBe("%");
    expect(comboOf(key(" "))).toBe("Space");
    expect(comboOf(key("ArrowLeft", { altKey: true }))).toBe("Alt+ArrowLeft");
    expect(comboOf(key("Shift", { shiftKey: true }))).toBeNull();
    expect(comboOf(key("Dead"))).toBeNull();
  });
  it("round-trips through storage", () => {
    for (const combo of ["Ctrl+Shift+Z", "Plus", "Ctrl+Plus", "Alt+ArrowLeft", "Escape", "Space", "%", "F2"]) expect(normalizeCombo(combo)).toBe(combo);
    expect(normalizeCombo("Hyper+A")).toBeNull();
    expect(normalizeCombo("")).toBeNull();
  });
  it("finds conflicts and allows no shortcut at all", () => {
    const defs = { a: { type: "shortcut", section: "S", label: "A", default: "Ctrl+A" }, b: { type: "shortcut", section: "S", label: "B", default: "Ctrl+B" } } as const satisfies SettingDefs;
    expect(comboConflicts(defs, readSettings(defs, {}), "b", "Ctrl+A")).toEqual(["a"]);
    const off = readSettings(defs, { a: "" });
    expect(off.a).toBe("");
    expect(comboConflicts(defs, off, "b", "")).toEqual([]);
  });
});

describe("backup", () => {
  const id = "3f2b8c1e-9a55-4e0d-8a51-0d6f5f0f2a11";
  const record = { id, tool: "clock", kind: "alarm", data: { label: "Up" }, rev: 4, base: null, dirty: 0, editedAt: 1 } as const;
  it("comes back the same", () => {
    const file = JSON.stringify(makeBackup([record, { ...record, id: "x", data: null }], new Date(0)));
    expect(readBackup(file)).toEqual({ items: [{ id, tool: "clock", kind: "alarm", data: { label: "Up" } }], skipped: 0 });
  });
  it("leaves out bad entries and refuses other files", () => {
    const records = [null, 5, { id: "1" }, { id, tool: "admin", kind: "a", data: {} }, { id, tool: "clock", kind: "a", data: [] }, { id, tool: "clock", kind: "a", data: { x: "y".repeat(70_000) } }, { id, tool: "clock", kind: "a", data: {} }];
    expect(readBackup(JSON.stringify({ format: "famora-tools", version: 1, records }))).toMatchObject({ skipped: 6 });
    for (const bad of ["", "[]", "null", "{}", '{"format":"famora-tools","version":1}']) expect(() => readBackup(bad)).toThrow(BackupError);
    expect(() => readBackup('{"format":"famora-tools","version":2,"records":[]}')).toThrow("newer");
  });
});

describe("a list setting", () => {
  const def = { type: "list", section: "s", label: "l", min: 1, default: "a,b", options: [["a", "A"], ["b", "B"], ["c", "C"]] } as const;
  it("keeps the order and drops what is unknown or double", () => {
    expect(readSetting(def, "c,a,x,c")).toBe("c,a");
    expect(readSetting(def, "")).toBe("a,b");
    expect(readSetting(def, 5)).toBe("a,b");
  });
});
