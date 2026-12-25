/** The calculator's settings, described for the shared settings page. */
import { ACCENTS, type SettingDefs, type SettingValues } from "@/lib/tools/settings";
import { KEY_OPTIONS, SCIENTIFIC_PAD, STANDARD_PADS } from "./keys";

export const MODES = [
  ["standard", "Standard"], ["scientific", "Scientific"], ["graph", "Graphing"], ["programmer", "Programmer"], ["date", "Date"], ["units", "Units"],
] as const;
export type Mode = (typeof MODES)[number][0];

const GENERAL = "Calculator";
const KEYS = "Keys";
const DISPLAY = "Display";
const NUMBERS = "Results";
const HISTORY = "Calculator history";
const WINDOW = "Floating window";
const SHORTCUTS = "Calculator shortcuts";
const color = (label: string, preset: string) => ({
  type: "color", section: KEYS, label, default: preset, presets: ACCENTS, words: "colour", when: ["calculator.colors", "custom"],
} as const);
const shortcut = (label: string, combo: string) => ({ type: "shortcut", section: SHORTCUTS, label, default: combo, words: "keyboard hotkey" } as const);

export const CALCULATOR_SETTINGS = {
  "calculator.start": {
    type: "choice", section: GENERAL, label: "Open in", default: "last", words: "default mode",
    options: [["last", "The last one used"], ...MODES],
  },
  "calculator.modes": { type: "list", section: GENERAL, label: "Modes to show", options: MODES, min: 1, default: MODES.map(([mode]) => mode).join(","), words: "order hide tabs" },
  "calculator.angle": {
    type: "choice", section: GENERAL, label: "Angle unit", default: "deg", words: "degrees radians gradians trigonometry",
    options: [["deg", "Degrees"], ["rad", "Radians"], ["grad", "Gradians"]],
  },
  "calculator.percent": {
    type: "choice", section: GENERAL, label: "200 + 10% is", default: "desk", words: "percent percentage",
    options: [["desk", "220, like a desk calculator"], ["math", "200.1, as in maths"]],
  },
  "calculator.overflow": {
    type: "choice", section: GENERAL, label: "31 January + 1 month is", default: "clamp", words: "date calendar",
    options: [["clamp", "The last day of February"], ["overflow", "The first days of March"]],
  },
  "calculator.weeks": {
    type: "choice", section: GENERAL, label: "Week numbers", default: "iso", words: "date calendar",
    options: [["iso", "ISO (from Monday)"], ["us", "US (from Sunday)"]],
  },
  "calculator.awake": { type: "toggle", section: GENERAL, label: "Keep the screen on", default: false, words: "sleep awake" },

  "calculator.layout": {
    type: "choice", section: KEYS, label: "Keypad", default: "classic", words: "layout arrange phone", hint: "For the standard calculator.",
    options: [["classic", "Classic"], ["phone", "Phone"], ["scientific", "Scientific"], ["compact", "Compact"], ["custom", "My own"]],
  },
  "calculator.keys": { type: "list", section: KEYS, label: "My standard keys", options: KEY_OPTIONS, min: 1, default: STANDARD_PADS.classic.keys.join(","), words: "rearrange hide add customize", when: ["calculator.layout", "custom"] },
  "calculator.columns": { type: "range", section: KEYS, label: "Keys in a row", min: 3, max: 8, step: 1, default: 4, when: ["calculator.layout", "custom"] },
  "calculator.sciLayout": {
    type: "choice", section: KEYS, label: "Scientific keypad", default: "full", words: "layout arrange",
    options: [["full", "All keys"], ["custom", "My own"]],
  },
  "calculator.sciKeys": { type: "list", section: KEYS, label: "My scientific keys", options: KEY_OPTIONS, min: 1, default: SCIENTIFIC_PAD.keys.join(","), words: "rearrange hide add customize", when: ["calculator.sciLayout", "custom"] },
  "calculator.sciColumns": { type: "range", section: KEYS, label: "Scientific keys in a row", min: 3, max: 8, step: 1, default: 6, when: ["calculator.sciLayout", "custom"] },
  "calculator.mirror": { type: "toggle", section: KEYS, label: "Left-handed keypad", default: false, words: "mirror left hand" },
  "calculator.memoryKeys": { type: "toggle", section: KEYS, label: "Memory keys", default: true, words: "MC MR M+ MS" },
  "calculator.shape": {
    type: "choice", section: KEYS, label: "Key shape", default: "soft", words: "round square button",
    options: [["soft", "Soft corners"], ["round", "Round"], ["square", "Square corners"], ["flat", "No border"]],
  },
  "calculator.height": { type: "range", section: KEYS, label: "Key height", min: 44, max: 96, step: 4, unit: "px", default: 44, words: "size button" },
  "calculator.gap": { type: "range", section: KEYS, label: "Space between keys", min: 2, max: 16, step: 1, unit: "px", default: 6, words: "gap" },
  "calculator.press": {
    type: "choice", section: KEYS, label: "When a key is pressed", default: "shrink", words: "animation effect",
    options: [["none", "Nothing"], ["shrink", "It shrinks"], ["ripple", "It ripples"], ["glow", "It glows"]],
  },
  "calculator.colors": {
    type: "choice", section: KEYS, label: "Key colors", default: "theme", words: "colour",
    options: [["theme", "Follow the theme"], ["custom", "My own"]],
  },
  "calculator.digitColor": color("Digits", "graphite"),
  "calculator.operatorColor": color("Operators", "orange"),
  "calculator.functionColor": color("Functions", "teal"),
  "calculator.equalsColor": color("Equals key", "blue"),

  "calculator.displayFont": {
    type: "choice", section: DISPLAY, label: "Font of the result", default: "theme", words: "seven segment lcd digital typeface",
    options: [["theme", "Same as the tools"], ["mono", "Monospace"], ["serif", "Serif"], ["segment", "Seven-segment"]],
  },
  "calculator.displaySize": { type: "range", section: DISPLAY, label: "Size of the result", min: 60, max: 180, step: 10, unit: "%", default: 100 },
  "calculator.align": {
    type: "choice", section: DISPLAY, label: "Alignment", default: "right",
    options: [["left", "Left"], ["center", "Center"], ["right", "Right"]],
  },
  "calculator.preview": { type: "toggle", section: DISPLAY, label: "Show the result while typing", default: true, words: "live preview" },
  "calculator.grouping": { type: "toggle", section: DISPLAY, label: "Separate thousands", default: true, words: "digit grouping", hint: "The sign for it is under Region and numbers." },

  "calculator.decimals": { type: "range", section: NUMBERS, label: "Most decimals", min: 0, max: 15, step: 1, default: 15, words: "precision digits", hint: "15 shows as many as fit." },
  "calculator.pad": { type: "toggle", section: NUMBERS, label: "Always show that many decimals", default: false, words: "zeros fixed" },
  "calculator.rounding": {
    type: "choice", section: NUMBERS, label: "Rounding", default: "half-up",
    options: [["half-up", "Half up"], ["half-even", "Half to even"], ["down", "Toward zero"], ["up", "Away from zero"]],
  },
  "calculator.notation": {
    type: "choice", section: NUMBERS, label: "Notation", default: "auto", words: "scientific engineering exponent",
    options: [["auto", "Automatic"], ["scientific", "Scientific"], ["engineering", "Engineering"]],
  },

  "calculator.historyLimit": {
    type: "choice", section: HISTORY, label: "Calculations to keep", default: "500", words: "history limit",
    options: [["50", "50"], ["100", "100"], ["500", "500"], ["2000", "2000"]],
  },
  "calculator.historyAge": {
    type: "choice", section: HISTORY, label: "Delete history after", default: "never", words: "auto clear automatic", hint: "Pinned calculations always stay.",
    options: [["never", "Never"], ["1", "1 day"], ["7", "7 days"], ["30", "30 days"]],
  },
  "calculator.incognito": { type: "toggle", section: HISTORY, label: "Private mode", default: false, words: "incognito history", hint: "New calculations are not saved." },

  "calculator.pipSize": {
    type: "choice", section: WINDOW, label: "Window size", default: "medium", words: "picture in picture pip",
    options: [["small", "Small"], ["medium", "Medium"], ["large", "Large"]],
  },
  "calculator.pipKeys": {
    type: "choice", section: WINDOW, label: "Keys in the window", default: "compact", words: "picture in picture pip",
    options: [["compact", "Compact"], ["same", "Same as the keypad"], ["none", "Only the display"]],
  },
  "calculator.pipOpacity": { type: "range", section: WINDOW, label: "Opacity", min: 40, max: 100, step: 5, unit: "%", default: 100, words: "transparent picture pip", hint: "For the panel inside the page. A window of its own cannot be see-through." },

  "calculator.key.palette": shortcut("Find a command", "Alt+K"),
  "calculator.key.undo": shortcut("Undo", "Ctrl+Z"),
  "calculator.key.redo": shortcut("Redo", "Ctrl+Y"),
  "calculator.key.clear": shortcut("Clear all", "Escape"),
  "calculator.key.clearEntry": shortcut("Clear entry", "Ctrl+Backspace"),
  "calculator.key.sign": shortcut("Change sign", "F9"),
  "calculator.key.copy": shortcut("Copy result", "Ctrl+Shift+C"),
  "calculator.key.history": shortcut("Show history", "Alt+H"),
  "calculator.key.window": shortcut("Floating window", "Alt+W"),
  "calculator.key.names": shortcut("Variables and functions", "Alt+V"),
  "calculator.key.memoryStore": shortcut("Store in memory", "Alt+S"),
  "calculator.key.memoryRecall": shortcut("Recall memory", "Alt+R"),
  "calculator.key.memoryAdd": shortcut("Add to memory", "Alt+P"),
  "calculator.key.memorySubtract": shortcut("Subtract from memory", "Alt+Q"),
  "calculator.key.memoryClear": shortcut("Clear memory", "Alt+L"),
  "calculator.key.standard": shortcut("Standard", "Alt+1"),
  "calculator.key.scientific": shortcut("Scientific", "Alt+2"),
  "calculator.key.graph": shortcut("Graphing", "Alt+3"),
  "calculator.key.programmer": shortcut("Programmer", "Alt+4"),
  "calculator.key.date": shortcut("Date", "Alt+5"),
  "calculator.key.units": shortcut("Units", "Alt+6"),
} as const satisfies SettingDefs;
export type CalculatorSettings = SettingValues<typeof CALCULATOR_SETTINGS>;
