/**
 * The settings every tool shares, and the pieces a tool needs to describe its
 * own. No browser code in here. Labels are English message keys.
 *
 * A profile stores only what a member changed, so a better default reaches
 * everyone who never touched the setting, and "reset" means "forget".
 */
import type { Json, RecordData } from "./records";

type Common = {
  section: string; label: string; hint?: string; words?: string;
  /** Only shown while another setting of the same tool has one of these values. */
  when?: readonly [key: string, ...values: (string | boolean)[]];
};
export type SettingDef = Common &
  (
    | { type: "choice"; options: readonly (readonly [value: string, label: string])[]; default: string; /** Values that are not in the list, like an uploaded sound. */ other?: (value: unknown) => value is string }
    | { type: "toggle"; default: boolean }
    | { type: "range"; min: number; max: number; step: number; unit?: string; default: number }
    | { type: "color"; presets: readonly (readonly [value: string, label: string])[]; default: string }
    | { type: "shortcut"; default: string }
    /** Some of the options, in the member's order: "a,b,c". */
    | { type: "list"; options: readonly (readonly [value: string, label: string])[]; min: number; default: string }
  );
export type SettingDefs = Record<string, SettingDef>;
export type SettingValue = string | number | boolean;
export type SettingValues<T extends SettingDefs> = {
  [K in keyof T]: T[K] extends { type: "list" } ? string : T[K] extends { options: readonly (readonly [infer V, string])[]; other: (value: unknown) => value is infer O } ? V | O : T[K] extends { options: readonly (readonly [infer V, string])[] }
    ? V
    : T[K] extends { type: "toggle" }
      ? boolean
      : T[K] extends { type: "range" }
        ? number
        : string;
};

export const readList = (value: string) => (value ? value.split(",") : []);
const HEX = /^#[0-9a-f]{6}$/i;
/** The stored value when it is a valid one, otherwise the default. */
export function readSetting(def: SettingDef, stored: Json | undefined): SettingValue {
  switch (def.type) {
    case "choice":
      return def.options.some(([value]) => value === stored) || def.other?.(stored) ? (stored as string) : def.default;
    case "toggle":
      return typeof stored === "boolean" ? stored : def.default;
    case "range": {
      if (typeof stored !== "number" || !Number.isFinite(stored)) return def.default;
      const stepped = def.min + Math.round((stored - def.min) / def.step) * def.step;
      return Number(Math.min(def.max, Math.max(def.min, stepped)).toFixed(4));
    }
    case "color":
      if (typeof stored !== "string") return def.default;
      return HEX.test(stored) || def.presets.some(([value]) => value === stored) ? stored : def.default;
    case "list": {
      if (typeof stored !== "string") return def.default;
      const known = [...new Set(readList(stored))].filter((item) => def.options.some(([value]) => value === item));
      return known.length >= def.min ? known.join(",") : def.default;
    }
    case "shortcut":
      return stored === "" ? "" : typeof stored === "string" ? (normalizeCombo(stored) ?? def.default) : def.default;
  }
}
export function readSettings<const T extends SettingDefs>(defs: T, stored: RecordData | null | undefined) {
  return Object.fromEntries(
    Object.entries(defs).map(([key, def]) => [key, readSetting(def, stored?.[key])]),
  ) as SettingValues<T>;
}
/** A changed setting; going back to the default removes it. */
export function writeSetting(defs: SettingDefs, stored: RecordData, key: string, value: SettingValue): RecordData {
  const def = defs[key];
  if (!def) return stored;
  const next = { ...stored };
  const clean = readSetting(def, value);
  if (clean === def.default) delete next[key];
  else next[key] = clean;
  return next;
}
/** Forgets one section. Keys of other tools, or of a newer version, stay. */
export function resetSection(defs: SettingDefs, stored: RecordData, section: string): RecordData {
  return Object.fromEntries(Object.entries(stored).filter(([key]) => defs[key]?.section !== section));
}

export const ACCENTS = [
  ["blue", "Blue"], ["teal", "Teal"], ["green", "Green"], ["amber", "Amber"], ["orange", "Orange"],
  ["red", "Red"], ["pink", "Pink"], ["purple", "Purple"], ["indigo", "Indigo"], ["graphite", "Graphite"],
] as const;
/** Each preset has one shade for light surfaces and one for dark ones. */
const ACCENT_SHADES: Record<string, readonly [light: string, dark: string]> = {
  blue: ["#0B57D0", "#A8C7FA"], teal: ["#00696F", "#6FD6DD"], green: ["#2E6B34", "#9AD59B"],
  amber: ["#7D5700", "#F5C04E"], orange: ["#9A4600", "#FFB786"], red: ["#B3261E", "#FFB4AB"],
  pink: ["#A8306A", "#FFB0CE"], purple: ["#7442B3", "#D7BAFF"], indigo: ["#4A53B8", "#BFC2FF"],
  graphite: ["#474A50", "#C6C8CE"],
};
export const GRADIENTS = [
  ["dawn", "Dawn"], ["lagoon", "Lagoon"], ["meadow", "Meadow"], ["dusk", "Dusk"], ["paper", "Paper"],
] as const;

export const SECTIONS = ["Appearance", "Background", "Text", "Motion and effects", "Sound and vibration", "Region and numbers"] as const;

export const SUITE_SETTINGS = {
  theme: {
    type: "choice", section: "Appearance", label: "Theme", default: "system", words: "dark light night oled black contrast",
    options: [["system", "System"], ["light", "Light"], ["dark", "Dark"], ["amoled", "Black (AMOLED)"], ["contrast", "High contrast"]],
  },
  accent: { type: "color", section: "Appearance", label: "Accent color", default: "blue", presets: ACCENTS, words: "colour" },
  radius: { type: "range", section: "Appearance", label: "Corner roundness", min: 0, max: 200, step: 10, unit: "%", default: 100, words: "radius square round" },
  density: {
    type: "choice", section: "Appearance", label: "Density", default: "comfortable", words: "spacing size",
    options: [["compact", "Compact"], ["comfortable", "Comfortable"], ["spacious", "Spacious"]],
  },
  background: {
    type: "choice", section: "Background", label: "Background", default: "solid", words: "wallpaper photo picture",
    options: [["solid", "Plain"], ["gradient", "Gradient"], ["image", "Picture"]],
  },
  gradient: { type: "choice", section: "Background", label: "Gradient", default: "dawn", options: GRADIENTS },
  backgroundBlur: { type: "range", section: "Background", label: "Blur the picture", min: 0, max: 40, step: 2, unit: "px", default: 0 },
  backgroundDim: { type: "range", section: "Background", label: "Dim the picture", min: 0, max: 90, step: 5, unit: "%", default: 30 },
  font: {
    type: "choice", section: "Text", label: "Font", default: "tempo", words: "typeface dyslexia dyslexic reading",
    options: [["tempo", "Standard"], ["rounded", "Rounded"], ["serif", "Serif"], ["mono", "Monospace"], ["dyslexia", "Easier to read (dyslexia)"]],
  },
  textSize: { type: "range", section: "Text", label: "Text size", min: 80, max: 150, step: 5, unit: "%", default: 100, words: "zoom large bigger" },
  motion: {
    type: "choice", section: "Motion and effects", label: "Animations", default: "full", words: "motion movement",
    options: [["off", "Off"], ["reduced", "Reduced"], ["full", "Full"]],
    hint: "Your device's own reduced motion setting always wins.",
  },
  glass: { type: "toggle", section: "Motion and effects", label: "Glass effect", default: true, words: "blur transparency" },
  sound: { type: "toggle", section: "Sound and vibration", label: "Button sounds", default: false, words: "audio click" },
  soundPack: {
    type: "choice", section: "Sound and vibration", label: "Sound", default: "soft",
    options: [["soft", "Soft"], ["click", "Click"], ["wood", "Wood"], ["retro", "Retro"]],
  },
  volume: { type: "range", section: "Sound and vibration", label: "Volume", min: 0, max: 100, step: 5, unit: "%", default: 50, words: "loud quiet" },
  haptics: { type: "toggle", section: "Sound and vibration", label: "Vibrate on tap", default: true, words: "haptic", hint: "On phones that allow it." },
  dateFormat: {
    type: "choice", section: "Region and numbers", label: "Date format", default: "auto",
    options: [["auto", "Automatic"], ["ymd", "2026-12-25"], ["dmy", "25/12/2026"], ["mdy", "12/25/2026"]],
  },
  timeFormat: {
    type: "choice", section: "Region and numbers", label: "Time format", default: "auto", words: "clock 24 hour am pm",
    options: [["auto", "Automatic"], ["12h", "12-hour"], ["24h", "24-hour"]],
  },
  decimal: {
    type: "choice", section: "Region and numbers", label: "Decimal separator", default: "auto", words: "comma point",
    options: [["auto", "Automatic"], ["point", "Point (1.5)"], ["comma", "Comma (1,5)"]],
  },
  grouping: {
    type: "choice", section: "Region and numbers", label: "Thousands separator", default: "auto", words: "digit group",
    options: [["auto", "Automatic"], ["none", "None"], ["space", "Space (1 000)"], ["comma", "Comma (1,000)"], ["point", "Point (1.000)"], ["apostrophe", "Apostrophe (1’000)"]],
  },
} as const satisfies SettingDefs;
export type SuiteSettings = SettingValues<typeof SUITE_SETTINGS>;

/* ------------------------------------------------------------- finding */
const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
/** Keys of the settings that match every word, in the member's language or English. */
export function searchSettings(defs: SettingDefs, query: string, t: (key: string) => string): string[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return Object.entries(defs)
    .filter(([, def]) => {
      const options = "options" in def ? def.options : "presets" in def ? def.presets : [];
      const text = plain(
        [def.label, def.section, def.hint ?? "", def.words ?? "", ...options.map(([, label]) => label)]
          .flatMap((part) => (part ? [part, t(part)] : []))
          .join(" "),
      );
      return words.every((word) => text.includes(word));
    })
    .map(([key]) => key);
}

/* -------------------------------------------------------------- colours */
type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
const hex = (color: Rgb) => `#${color.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
function luminance(color: string) {
  const [r, g, b] = rgb(color).map((part) => {
    const value = part / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG contrast, from 1 to 21. */
export function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}
/** The nearest shade of a colour that can be read as text on every surface. */
export function readable(color: string, surfaces: readonly string[], ratio = 4.5) {
  const enough = (candidate: string) => surfaces.every((surface) => contrast(candidate, surface) >= ratio);
  if (enough(color)) return color.toUpperCase();
  const target = rgb(luminance(surfaces[0]) > 0.18 ? "#000000" : "#FFFFFF");
  const from = rgb(color);
  for (let step = 1; step <= 50; step++) {
    const shade = hex(from.map((part, i) => part + ((target[i] - part) * step) / 50) as Rgb);
    if (enough(shade)) return shade;
  }
  return hex(target);
}

export type Look = "light" | "dark" | "amoled" | "contrast";
/** Tempo's own colours; keep in step with tempo.css. */
export const LOOKS: Record<Look, { bg: string; surface: string; ink: string; muted: string; line: string; danger: string }> = {
  light: { bg: "#F8FAFD", surface: "#FFFFFF", ink: "#1F1F1F", muted: "#5F6368", line: "#DADCE0", danger: "#B3261E" },
  dark: { bg: "#131314", surface: "#1E1F20", ink: "#FFFFFF", muted: "#C4C7C5", line: "#3C4043", danger: "#F2B8B5" },
  amoled: { bg: "#000000", surface: "#000000", ink: "#FFFFFF", muted: "#BDC1C6", line: "#33363A", danger: "#F2B8B5" },
  contrast: { bg: "#000000", surface: "#000000", ink: "#FFFFFF", muted: "#FFFFFF", line: "#FFFFFF", danger: "#FFB4AB" },
};
export function lookOf(theme: SuiteSettings["theme"], systemDark: boolean): Look {
  return theme === "system" ? (systemDark ? "dark" : "light") : theme;
}
export function accentOf(accent: string, look: Look) {
  const { surface, bg, ink } = LOOKS[look];
  const dark = look !== "light";
  const fill = (ACCENT_SHADES[accent]?.[dark ? 1 : 0] ?? (HEX.test(accent) ? accent : ACCENT_SHADES.blue[dark ? 1 : 0])).toUpperCase();
  const inks = ["#FFFFFF", "#131314"].sort((a, b) => contrast(b, fill) - contrast(a, fill));
  return {
    fill,
    /** Text and icons on a button of this colour. */
    ink: inks[0],
    /** The accent used as text. Always readable, also for a pale custom colour. */
    text: readable(fill, [surface, bg]),
    ringed: look === "contrast" ? ink : readable(fill, [surface, bg], 3),
    /** The colour itself is hard to tell from the page behind it. */
    faint: contrast(fill, surface) < 3,
  };
}

/* ------------------------------------------------- numbers, dates, times */
export type NumberStyle = { decimal: string; group: string; sizes: readonly number[] };
/** Separators for this language with the member's own choices on top. */
export function numberStyle(settings: Pick<SuiteSettings, "decimal" | "grouping">, locale: string): NumberStyle {
  const parts = new Intl.NumberFormat(locale, { useGrouping: true }).formatToParts(-1234567890.5);
  const own = (type: string) => parts.find((part) => part.type === type)?.value;
  const decimal = settings.decimal === "auto" ? (own("decimal") ?? ".") : settings.decimal === "comma" ? "," : ".";
  const groups = { none: "", space: "\u202F", comma: ",", point: ".", apostrophe: "’" };
  let group = settings.grouping === "auto" ? (own("group") ?? "") : groups[settings.grouping];
  // 1,234,5 could mean anything: the decimal separator was chosen first.
  if (group === decimal) group = decimal === "," ? "." : ",";
  if (settings.grouping === "none") group = "";
  return { decimal, group, sizes: [3] };
}
/** Writes a plain decimal string ("-1234.5") without going through a float. */
export function formatDecimal(value: string, { decimal, group }: NumberStyle) {
  const match = /^([+-]?)(\d+)(?:\.(\d*))?([^]*)$/.exec(value);
  if (!match) return value;
  const [, sign, whole, fraction, rest] = match;
  const grouped = group ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, group) : whole;
  return `${sign === "-" ? "−" : sign}${grouped}${fraction === undefined ? "" : decimal + fraction}${rest}`;
}
export function formatDate(
  date: Date, settings: Pick<SuiteSettings, "dateFormat">, locale: string, timeZone?: string,
) {
  if (settings.dateFormat === "auto") return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(date);
  const parts = new Intl.DateTimeFormat("en-US-u-ca-gregory-nu-latn", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  const [y, m, d] = [part("year").padStart(4, "0"), part("month"), part("day")];
  return { ymd: `${y}-${m}-${d}`, dmy: `${d}/${m}/${y}`, mdy: `${m}/${d}/${y}` }[settings.dateFormat];
}
export function timeOptions(settings: Pick<SuiteSettings, "timeFormat">): Intl.DateTimeFormatOptions {
  if (settings.timeFormat === "auto") return {};
  // h23, not hour12: false, which writes midnight as 24:00 in some languages.
  return settings.timeFormat === "24h" ? { hourCycle: "h23" } : { hourCycle: "h12" };
}

/* ------------------------------------------------------------- shortcuts */
const MODIFIERS = ["Ctrl", "Alt", "Shift"] as const;
/** What is needed of a KeyboardEvent; the phone app, which shares this file, has no such type. */
type KeyPress = { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; code?: string };
const NAMED: Record<string, string> = { " ": "Space", "+": "Plus", esc: "Escape", del: "Delete" };
const keyName = (key: string) => NAMED[key] ?? NAMED[key.toLowerCase()] ?? (key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1));
/** "ctrl+shift+z" as "Ctrl+Shift+Z"; null when it is not a key. */
export function normalizeCombo(combo: string): string | null {
  if (combo.length > 40) return null;
  const parts = combo.split("+").map((part) => part.trim());
  const key = parts.pop();
  if (!key || /^(ctrl|control|alt|shift|meta|cmd|altgraph|dead|unidentified|process)$/i.test(key)) return null;
  const held = new Set(parts.map((part) => (/^(ctrl|control|cmd|meta)$/i.test(part) ? "Ctrl" : keyName(part.toLowerCase()))));
  if ([...held].some((part) => !(MODIFIERS as readonly string[]).includes(part))) return null;
  return [...MODIFIERS.filter((part) => held.has(part)), keyName(key)].join("+");
}
/** The combination just pressed. ⌘ on a Mac counts as Ctrl. */
export function comboOf(event: KeyPress): string | null {
  // Alt+H is "˙" on a Mac, and Alt+1 is "Alt+&" on a French keyboard.
  const place = event.altKey ? /^(?:Key([A-Z])|(?:Digit|Numpad)(\d))$/.exec(event.code ?? "") : null;
  const key = place?.[2] ?? (place && /[^\x20-\x7e]/.test(event.key) ? place[1] : event.key);
  // Shift only counts where it does not already change the character.
  const shift = event.shiftKey && (key.length > 1 || /\p{L}/u.test(key) || key === " ");
  return normalizeCombo(
    [event.ctrlKey || event.metaKey ? "Ctrl" : "", event.altKey ? "Alt" : "", shift ? "Shift" : "", key === "+" ? "Plus" : key === " " ? "Space" : key]
      .filter(Boolean)
      .join("+"),
  );
}
/** Which other shortcuts already use this combination. */
export function comboConflicts(defs: SettingDefs, values: Record<string, SettingValue>, key: string, combo: string) {
  return Object.keys(defs).filter((other) => other !== key && defs[other].type === "shortcut" && combo !== "" && values[other] === combo);
}
