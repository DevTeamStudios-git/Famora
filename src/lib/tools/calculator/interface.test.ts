import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LOCALE_CODES } from "@/lib/i18n/config";
import { comboOf, readList, readSettings, type SettingValue } from "@/lib/tools/settings";
import { CALC_ERRORS } from "./errors";
import { evaluate, newScope } from "./evaluate";
import { formatNumber } from "./format";
import { gridLines, HOME, move, strokes, zoom } from "./grid";
import { calcEngine, newKeypad, pressAll, type Key } from "./keypad";
import { activeKey, KEY_OPTIONS, mirrored, PAD_KEYS, SCIENTIFIC_PAD, STANDARD_PADS } from "./keys";
import { newLine, redo, rewriteLine, step, undo } from "./line";
import { fraction, numToText, whole, type Num } from "./number";
import { outdated, readDefinition, readEntry, readMemory, searchEntries, sortEntries, toCsv, writeMemory, type Entry } from "./saved";
import { CALCULATOR_SETTINGS } from "./settings";
import { startsDefinition, typedKey, typedWordKey } from "./typing";
import { UNIT_CATEGORIES } from "./units";

const engine = calcEngine(newScope({ functions: new Map([["tva", { params: ["x"], text: "x*1.2" }]]) }));
const type = (text: string, decimal: "." | "," = ".") =>
  [...text].reduce((state, char) => {
    const key = typedKey<Num>(char === "\n" ? "Enter" : char, state.phase === "edit" ? state.text.slice(0, state.start) : "", decimal);
    return key ? pressAll(engine, [key], state) : state;
  }, newKeypad(engine));

describe("typing", () => {
  it("spells names, numbers and functions the way they are written", () => {
    expect(type("log2(8)+1").text).toBe("log2(8)+1");
    expect(type("2pi*3").text).toBe("2pi*3");
    expect(type("5e3").text).toBe("5e3");
    expect(type("tva(100)\n").value).toEqual(whole(120));
    expect(type("max(1,5;2)", ",").text).toBe("max(1.5,2)");
    expect(type("1.5+1,5\n", ",").value).toEqual(whole(3));
    expect(type("1/0\n2+2\n").value).toEqual(whole(4));
    expect(typedKey("F5", "", ".")).toBeNull();
    expect(typedKey(" ", "", ".")).toBeNull();
  });
  it("knows a definition from a calculation", () => {
    expect(type("rate=0.2").text).toBe("rate=0.2");
    expect(type("f(x)=x^2").text).toBe("f(x)=x^2");
    expect(type("2+3=").value).toEqual(whole(5));
    expect(["a", "f(x, y)", "é_1"].map(startsDefinition)).toEqual([true, true, true]);
    expect(["pi", "sin(x)", "2a", "a+1", "f(2)", ""].map(startsDefinition)).toEqual([false, false, false, false, false, false]);
  });
  it("types programmer keys", () => {
    expect(typedWordKey("a")).toEqual({ type: "digit", digit: "A" });
    expect(typedWordKey("&")).toEqual({ type: "operator", op: "AND" });
    expect(typedWordKey("Enter")).toEqual({ type: "equals" });
    expect(typedWordKey("z")).toBeNull();
  });
  it("puts a recalled value in, also when it cannot be written exactly", () => {
    const recall = (value: Num): Key => ({ type: "recall", value });
    expect(pressAll(engine, [recall(fraction(1, 3))]).text).toBe("(1/3)");
    const root = pressAll(engine, [recall(evaluate("√2", newScope())), { type: "postfix", text: "²" }, { type: "equals" }]);
    expect(formatNumber(root.value!).text).toBe("2");
  });
});

describe("undo and redo", () => {
  it("steps through changes of the text, not of the cursor", () => {
    const start = newLine(newKeypad(engine));
    const one = rewriteLine(start, "1", 1, 1);
    const two = rewriteLine(one, "12", 2, 2);
    const moved = rewriteLine(two, "12", 0, 0);
    expect(moved.past).toHaveLength(2);
    expect(undo(moved).now.text).toBe("1");
    expect(redo(undo(moved)).now.text).toBe("12");
    expect(undo(undo(undo(moved))).now.text).toBe("");
    expect(redo(moved)).toBe(moved);
    expect(step(undo(moved), { ...moved.now, text: "9" }).future).toEqual([]);
  });
});

describe("keypads", () => {
  it("use known keys, once each, in full rows", () => {
    for (const pad of [...Object.values(STANDARD_PADS), SCIENTIFIC_PAD]) {
      expect(pad.keys.filter((key) => !PAD_KEYS[key])).toEqual([]);
      expect(new Set(pad.keys).size).toBe(pad.keys.length);
      expect(pad.keys.length % pad.columns).toBe(0);
      for (const key of [..."0123456789", "dot", "add", "sub", "mul", "div", "eq"]) expect(pad.keys).toContain(key);
    }
  });
  it("keep 7 8 9 in reading order when mirrored", () => {
    expect(mirrored(STANDARD_PADS.classic).keys.slice(8, 12)).toEqual(["mul", "7", "8", "9"]);
    expect([...mirrored(SCIENTIFIC_PAD).keys].sort()).toEqual([...SCIENTIFIC_PAD.keys].sort());
  });
  it("reach every function of the old calculator", () => {
    const reach = new Set(SCIENTIFIC_PAD.keys.flatMap((key) => [false, true].flatMap((second) => [false, true].map((hyp) => activeKey(key, second, hyp)))));
    for (const key of ["sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "floor", "ceil", "round", "log2", "sgn", "rand", "fact", "mod", "open", "close", "sq", "cube", "sqrt", "cbrt", "pow", "root", "ten", "two", "log", "logy", "ln", "exp", "inv", "abs", "ee", "pi", "e", "sign", "angle", "fe"])
      expect(reach, key).toContain(key);
  });
});

describe("history", () => {
  const entry = (data: Partial<Entry>): Entry => ({ id: "1", text: "2+2", result: "4", value: "4", mode: "standard", at: 1000, pinned: false, name: "", note: "", tags: [], ...data });
  it("reads damaged records without trusting them", () => {
    expect(readEntry("1", { text: "2+2" })).toBeNull();
    expect(readEntry("1", { text: "2+2", result: "4", at: "x", tags: [1, "a"], pinned: "yes" })).toMatchObject({ at: 0, tags: ["a"], pinned: false, value: null });
    expect(readDefinition("1", { name: "sin", value: "1" })).toBeNull();
    expect(readDefinition("1", { name: "a", value: "1/0" })).toBeNull();
    expect(readDefinition("1", { name: "f", params: ["x", 2], text: "x" })).toBeNull();
    expect(readMemory({ values: ["1/3", "bad", 4] }).map(numToText)).toEqual(["1/3"]);
    expect(readMemory(writeMemory([whole(5)]))).toEqual([whole(5)]);
  });
  it("finds by text, result, name, note and tag", () => {
    const list = [entry({ id: "a", name: "Loyer été" }), entry({ id: "b", text: "7*8", result: "56", tags: ["tax", "home"] }), entry({ id: "c", note: "for the trip" })];
    const ids = (query: string) => searchEntries(list, query).map((item) => item.id);
    expect(ids("ete")).toEqual(["a"]);
    expect(ids("56")).toEqual(["b"]);
    expect(ids("#tax")).toEqual(["b"]);
    expect(ids("trip")).toEqual(["c"]);
    expect(ids("#trip")).toEqual([]);
    expect(ids("")).toHaveLength(3);
  });
  it("lets go of what is too much or too old, but never of a pinned one", () => {
    const day = 86_400_000;
    const list = [entry({ id: "old", at: 0 }), entry({ id: "pin", at: 0, pinned: true }), entry({ id: "new", at: 10 * day }), entry({ id: "mid", at: 9 * day })];
    expect(outdated(list, 50, 7, 10 * day)).toEqual(["old"]);
    expect(outdated(list, 1, null, 10 * day)).toEqual(["mid", "old"]);
    expect(sortEntries(list).map((item) => item.id)).toEqual(["pin", "new", "mid", "old"]);
  });
  it("exports a file that a spreadsheet cannot run", () => {
    const csv = toCsv([entry({ text: "-5+2", result: "-3", name: "=HYPERLINK(1)", note: 'a "b", c' })], ["time", "calculation"]);
    expect(csv.split("\r\n")[1]).toBe(`1970-01-01T00:00:01.000Z,'-5+2,-3,'=HYPERLINK(1),"a ""b"", c",,`);
  });
});

describe("graph view", () => {
  it("never draws more grid lines than asked, however far out", () => {
    for (const width of [1e-8, 0.03, 1, 20, 12345, 1e11]) {
      const { values, step: apart } = gridLines(-width, width, 10);
      expect(values.length).toBeLessThanOrEqual(11);
      expect(values.length).toBeGreaterThan(3);
      expect(apart).toBeGreaterThan(0);
    }
    expect(gridLines(-10, 10, 10).values).toEqual([-10, -8, -6, -4, -2, 0, 2, 4, 6, 8, 10]);
    expect(gridLines(5, 5, 10).values).toEqual([]);
  });
  it("zooms and moves within what numbers can hold", () => {
    let view = HOME;
    for (let i = 0; i < 500; i++) view = zoom(view, 2);
    expect(view.xMax).toBeLessThan(1e13);
    for (let i = 0; i < 500; i++) view = zoom(view, 0.5);
    expect(view.xMax - view.xMin).toBeGreaterThan(0);
    expect(zoom(HOME, 0.5, 10, 6)).toEqual({ xMin: 0, xMax: 10, yMin: 0, yMax: 6 });
    expect(move(HOME, 1, 2)).toEqual({ xMin: -9, xMax: 11, yMin: -4, yMax: 8 });
  });
  it("breaks the curve at a pole and keeps a steep one whole", () => {
    expect(strokes(Math.tan, HOME, 1000).length).toBe(7);
    expect(strokes((x) => 1 / x, HOME, 1000).length).toBe(2);
    expect(strokes((x) => 1000 * x, HOME, 1001).length).toBe(1);
    expect(strokes(Math.sqrt, HOME, 1000)[0][0][0]).toBeCloseTo(0, 1);
  });
});

describe("settings and words", () => {
  it("has no two shortcuts on the same keys", () => {
    const values = readSettings(CALCULATOR_SETTINGS, {}) as Record<string, SettingValue>;
    const combos = Object.keys(values).filter((key) => key.startsWith("calculator.key.")).map((key) => values[key]);
    expect(new Set(combos).size).toBe(combos.length);
    expect(readList(values["calculator.modes"] as string)).toHaveLength(6);
  });
  it("reads Alt shortcuts on French and Mac keyboards", () => {
    const event = { ctrlKey: false, metaKey: false, altKey: true, shiftKey: false };
    expect(comboOf({ ...event, key: "&", code: "Digit1" })).toBe("Alt+1");
    expect(comboOf({ ...event, key: "˙", code: "KeyH" })).toBe("Alt+H");
    expect(comboOf({ ...event, key: "a", code: "KeyQ" })).toBe("Alt+A");
  });
  it("has every key, error and unit in every language", () => {
    const words = [...KEY_OPTIONS.map(([, label]) => label), ...Object.values(CALC_ERRORS), ...UNIT_CATEGORIES.flatMap(({ name, units }) => [name, ...units.map((unit) => unit.name)])];
    for (const code of LOCALE_CODES) {
      const messages = JSON.parse(readFileSync(`src/lib/i18n/messages/${code}.json`, "utf8")) as Record<string, string>;
      expect(words.filter((word) => !messages[word]), code).toEqual([]);
    }
  });
});
