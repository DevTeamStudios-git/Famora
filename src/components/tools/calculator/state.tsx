"use client";

import * as React from "react";
import { toast } from "sonner";
import { useLocale, useT } from "@/lib/i18n/client";
import type { RecordData } from "@/lib/tools/records";
import { numberStyle } from "@/lib/tools/settings";
import { attempt, CALC_ERRORS, type CalcError } from "@/lib/tools/calculator/errors";
import { calculate, newScope, type Calculation, type Scope } from "@/lib/tools/calculator/evaluate";
import { formatNumber, type NumberFormat } from "@/lib/tools/calculator/format";
import { showExpression, type DecimalSign } from "@/lib/tools/calculator/input";
import { calcEngine, newKeypad, press as pressKey, type Key, type Keypad } from "@/lib/tools/calculator/keypad";
import type { Command } from "@/lib/tools/calculator/keys";
import { newLine, redo, rewriteLine, step, undo, type Line } from "@/lib/tools/calculator/line";
import { addTo, recall, store as storeIn, takeFrom, type Memory } from "@/lib/tools/calculator/memory";
import { numFromText, numToText, type Angle, type Num } from "@/lib/tools/calculator/number";
import {
  keepValue, outdated, readDefinition, readEntry, readMemory, scopeOf, sortEntries, writeMemory, type Definition, type Entry,
} from "@/lib/tools/calculator/saved";
import { CALCULATOR_SETTINGS, type CalculatorSettings, type Mode } from "@/lib/tools/calculator/settings";
import { readList } from "@/lib/tools/settings";
import { useSuiteSettings, useToolRecords, useToolSettings, useToolStore } from "@/components/tools/provider";

const MEMORY = "00000000-0000-4000-8000-0000000000c1";
const LAST_MODE = "famora-calculator-mode";
export type Panel = "history" | "memory" | "names" | "palette" | "keys" | null;

type CalculatorValue = {
  settings: CalculatorSettings;
  set: ReturnType<typeof useToolSettings<typeof CALCULATOR_SETTINGS>>["set"];
  setAll: ReturnType<typeof useToolSettings<typeof CALCULATOR_SETTINGS>>["setAll"];
  mode: Mode;
  modes: Mode[];
  setMode: (mode: Mode) => void;
  panel: Panel;
  setPanel: (panel: Panel) => void;
  /** The floating calculator, in a window of its own or inside the page. */
  floating: boolean;
  setFloating: (open: boolean) => void;

  line: Keypad<Num>;
  press: (key: Key) => void;
  rewrite: (text: string, start: number, end: number) => void;
  run: (command: Command) => void;
  canUndo: boolean;
  canRedo: boolean;
  preview: Num | null;
  second: boolean;
  hyp: boolean;
  angle: Angle;
  /** F-E: scientific notation until it is switched off again. */
  fixedNotation: boolean;
  scope: Scope;

  decimal: DecimalSign;
  /** A number as the member wants to see it. */
  show: (value: Num) => { text: string; rounded: boolean };
  /** Canonical text with the member's decimal sign and nicer operators. */
  showText: (text: string) => string;
  explain: (error: CalcError) => string;
  copy: (text: string) => void;

  entries: Entry[] | undefined;
  record: (text: string, result: string, value: string | null, mode: Mode) => void;
  editEntries: (ids: readonly string[], change: (data: RecordData) => RecordData | null) => void;
  restore: (entries: readonly Entry[]) => void;
  takeEntry: (entry: Entry, what: "result" | "text") => void;
  memory: Memory;
  setMemory: (memory: Memory) => void;
  definitions: Definition[];
  define: (result: Exclude<Calculation, { type: "value" }>) => void;
  removeDefinition: (id: string) => void;
  /** State of a mode that should survive looking at another one. */
  kept: React.RefObject<Map<string, unknown>>;
};
const CalculatorContext = React.createContext<CalculatorValue | null>(null);
export function useCalculator() {
  const value = React.useContext(CalculatorContext);
  if (!value) throw new Error("Use this inside <CalculatorProvider>.");
  return value;
}
/** Like useState, but the value is still there after switching modes. */
/** Starts in this field also when the panel arrives a moment after its dialog. After the dialog has noted where the focus was. */
export function useStart<T extends HTMLElement>() {
  const field = React.useRef<T>(null);
  React.useEffect(() => {
    const timer = window.setTimeout(() => field.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, []);
  return field;
}

export function useKept<T>(name: string, initial: () => T) {
  const { kept } = useCalculator();
  const [value, setValue] = React.useState<T>(() => (kept.current.has(name) ? (kept.current.get(name) as T) : initial()));
  React.useEffect(() => { kept.current.set(name, value); }, [kept, name, value]);
  return [value, setValue] as const;
}

export function CalculatorProvider({ children }: { children: React.ReactNode }) {
  const t = useT();
  const locale = useLocale();
  const store = useToolStore();
  const { values: suite } = useSuiteSettings();
  const { values: settings, set, setAll } = useToolSettings(CALCULATOR_SETTINGS);
  const modes = readList(settings["calculator.modes"]) as Mode[];

  const [chosen, setChosen] = React.useState<Mode | null>(() => {
    const start = settings["calculator.start"];
    return start === "last" ? (window.localStorage.getItem(LAST_MODE) as Mode | null) : start;
  });
  const mode = chosen && modes.includes(chosen) ? chosen : modes[0];
  const setMode = (next: Mode) => {
    // The shortcut of a hidden mode does nothing.
    if (!modes.includes(next)) return;
    setChosen(next);
    window.localStorage.setItem(LAST_MODE, next);
  };
  const [panel, setPanel] = React.useState<Panel>(null);
  const [floating, setFloating] = React.useState(false);
  const kept = React.useRef(new Map<string, unknown>());

  /* ------------------------------------------------------------- saved */
  const rows = useToolRecords("calculator", "history");
  const names = useToolRecords("calculator", "definition");
  const memories = useToolRecords("calculator", "memory");
  const entries = React.useMemo(() => rows && sortEntries(rows.flatMap((row) => readEntry(row.id, row.data) ?? [])), [rows]);
  // A new name works at once, also before it is stored.
  const [fresh, setFresh] = React.useState<Definition | null>(null);
  const definitions = React.useMemo(() => {
    // Two devices may have made the same name while offline: the later one counts.
    const latest = new Map<string, Definition>();
    for (const row of [...(names ?? [])].sort((a, b) => a.editedAt - b.editedAt)) {
      const definition = readDefinition(row.id, row.data);
      if (definition) latest.set(definition.name, definition);
    }
    if (fresh) latest.set(fresh.name, fresh);
    return [...latest.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [names, fresh]);
  const saved = memories?.find((row) => row.id === MEMORY)?.data;
  const [draft, setDraft] = React.useState<Memory | null>(null);
  const storedMemory = React.useMemo(() => readMemory(saved), [saved]);
  const memory = draft ?? storedMemory;

  const failed = () => toast.error(t("Your change could not be saved on this device."));
  const edit: typeof store.edit = (items) => store.edit(items).catch(failed) as Promise<void>;
  // Reads are answered in order: after this one, the hooks above have the new records too.
  const readBack = (kind: string) => store.list("calculator", kind).catch(() => {});
  const setMemory = (next: Memory) => {
    setDraft(next);
    void edit([{ id: MEMORY, tool: "calculator", kind: "memory", change: () => writeMemory(next) }]).then(() => readBack("memory")).then(() => window.setTimeout(() => setDraft((now) => (now === next ? null : now)), 300));
  };
  const place = { tool: "calculator", kind: "history" } as const;
  const record: CalculatorValue["record"] = (text, result, value, where) => {
    if (settings["calculator.incognito"]) return;
    const newest = entries?.reduce<Entry | null>((a, b) => (a && a.at >= b.at ? a : b), null);
    if (newest?.text === text && newest.result === result && newest.mode === where) return;
    void edit([{ id: crypto.randomUUID(), ...place, change: () => ({ text, result: result.slice(0, 1000), value, mode: where, at: Date.now() }) }]);
  };
  const editEntries: CalculatorValue["editEntries"] = (ids, change) =>
    void edit(ids.map((id) => ({ id, ...place, change: (data: RecordData | null) => data && change(data) })));
  const restore: CalculatorValue["restore"] = (list) =>
    void edit(list.map(({ id, ...data }) => ({ id: crypto.randomUUID(), ...place, change: () => ({ ...data, replaces: id }) as RecordData })));
  const define: CalculatorValue["define"] = (result) => {
    const known = definitions.find((item) => item.name === result.name);
    const data: RecordData = result.type === "variable"
      ? { name: result.name, value: numToText(result.value) }
      : { name: result.name, params: result.params, text: result.text };
    const id = known?.id ?? crypto.randomUUID();
    const next = readDefinition(id, data);
    setFresh(next);
    void edit([{ id, tool: "calculator", kind: "definition", change: () => data }]).then(() => readBack("definition")).then(() => window.setTimeout(() => setFresh((now) => (now === next ? null : now)), 300));
  };
  const removeDefinition = (id: string) => { setFresh(null); void edit([{ id, tool: "calculator", kind: "definition", change: () => null }]); };

  const limit = Number(settings["calculator.historyLimit"]);
  const age = settings["calculator.historyAge"];
  React.useEffect(() => {
    if (!entries) return;
    const old = outdated(entries, limit, age === "never" ? null : Number(age), Date.now());
    if (old.length) store.edit(old.map((id) => ({ id, tool: "calculator", kind: "history", change: () => null }))).catch(() => {});
  }, [entries, limit, age, store]);

  /* ----------------------------------------------------------- numbers */
  const [angleNow, setAngleNow] = React.useState<{ from: Angle; to: Angle } | null>(null);
  // Changing the setting ends what the DEG key chose for this visit.
  const angle = angleNow?.from === settings["calculator.angle"] ? angleNow.to : settings["calculator.angle"];
  const [fixedNotation, setFixedNotation] = React.useState(false);
  const style = numberStyle(suite, locale);
  const decimal: DecimalSign = style.decimal === "," ? "," : ".";
  const decimals = settings["calculator.decimals"];
  const notation = fixedNotation ? "scientific" : settings["calculator.notation"];
  const format: NumberFormat = {
    decimals: decimals === 15 && !settings["calculator.pad"] ? undefined : decimals,
    pad: settings["calculator.pad"], rounding: settings["calculator.rounding"], notation, decimal,
    group: settings["calculator.grouping"] ? style.group : "",
  };
  const show = (value: Num) => {
    const { text, rounded } = formatNumber(value, format);
    return { text: text.replaceAll("-", "−"), rounded };
  };
  const showText = (text: string) => showExpression(text, decimal);
  const explain = (error: CalcError) => t(CALC_ERRORS[error.code], Object.fromEntries(Object.entries(error.detail).map(([key, value]) => [key, typeof value === "string" ? showText(value) : value])));

  /* -------------------------------------------------------------- line */
  const [line, setLine] = React.useState<Line<Num>>(() => newLine(newKeypad(calcEngine(newScope()))));
  // Keys can come faster than React draws.
  const latest = React.useRef(line);
  const put = (next: Line<Num>) => { latest.current = next; setLine(next); };
  const scope = React.useMemo(
    () => newScope({ angle, percent: settings["calculator.percent"], ...scopeOf(definitions) }),
    [angle, settings, definitions],
  );
  const [second, setSecond] = React.useState(false);
  const [hyp, setHyp] = React.useState(false);

  const press = (key: Key) => {
    const before = latest.current;
    const engine = calcEngine(scope);
    if (key.type !== "clear" && key.type !== "backspace") { setSecond(false); setHyp(false); }
    if (key.type === "equals" && before.now.phase === "edit" && before.now.text.includes("=")) {
      const outcome = attempt(() => calculate(before.now.text, { ...scope, ans: before.now.ans }));
      if (!outcome.ok) return put(step(before, { ...before.now, phase: "error", error: outcome.error }));
      if (outcome.value.type !== "value") {
        define(outcome.value);
        if (outcome.value.type === "variable")
          return put(step(before, { ...before.now, phase: "done", value: outcome.value.value, error: null, ans: outcome.value.value }));
        toast.success(t("{name} is ready to use.", { name: showText(outcome.value.name) }));
        return put(step(before, newKeypad(engine, before.now.ans)));
      }
    }
    const next = pressKey(engine, before.now, key);
    put(step(before, next));
    if (key.type === "equals" && next.phase === "done" && before.now.phase === "edit" && next.value)
      record(next.text, formatNumber(next.value).text, keepValue(numToText(next.value)), mode === "scientific" ? "scientific" : "standard");
  };
  const rewrite = (text: string, start: number, end: number) => put(rewriteLine(latest.current, text, start, end));

  const { now } = line;
  const text = React.useDeferredValue(now.text);
  const preview = React.useMemo(() => {
    if (!text.trim() || /random|=/.test(text)) return null;
    const outcome = attempt(() => calcEngine(scope).evaluate(text, now.ans));
    return outcome.ok ? outcome.value : null;
  }, [text, scope, now.ans]);
  const current = now.phase === "done" ? now.value : preview;

  const copy = (value: string) =>
    void navigator.clipboard.writeText(value).then(() => toast.success(t("Copied")), () => toast.error(t("This browser did not allow copying.")));

  const run = (command: Command) => {
    const kept = latest.current;
    const cursor = (at: number) => put({ ...kept, now: { ...kept.now, start: at, end: at } });
    const value = kept.now.phase === "done" ? kept.now.value : current;
    switch (command) {
      case "second": return setSecond(!second);
      case "hyp": return setHyp(!hyp);
      case "angle": return setAngleNow({ from: settings["calculator.angle"], to: angle === "deg" ? "rad" : angle === "rad" ? "grad" : "deg" });
      case "notation": return setFixedNotation(!fixedNotation);
      case "undo": return put(undo(kept));
      case "redo": return put(redo(kept));
      case "left": return cursor(kept.now.end > kept.now.start ? kept.now.start : Math.max(0, kept.now.start - 1));
      case "right": return cursor(kept.now.end > kept.now.start ? kept.now.end : Math.min(kept.now.text.length, kept.now.end + 1));
      case "copy":
        if (value) copy(formatNumber(value, { ...format, group: "" }).text);
        return;
      case "memoryClear": return setMemory([]);
      case "memoryRecall": {
        const first = recall(memory);
        return first ? press({ type: "recall", value: first }) : undefined;
      }
      case "memoryAdd": return value ? setMemory(addTo(memory, value)) : undefined;
      case "memorySubtract": return value ? setMemory(takeFrom(memory, value)) : undefined;
      case "memoryStore": return value ? setMemory(storeIn(memory, value)) : undefined;
      case "memoryList": return setPanel("memory");
    }
  };
  const takeEntry: CalculatorValue["takeEntry"] = (entry, what) => {
    const value = numFromText(entry.value);
    if (what === "text" && entry.mode !== "programmer") {
      const kept = latest.current;
      put(step(kept, { ...newKeypad(calcEngine(scope), kept.now.ans), text: entry.text, start: entry.text.length, end: entry.text.length }));
    } else if (value) press({ type: "recall", value });
    else press({ type: "paste", text: `(${entry.text})` });
    if (mode !== "standard" && mode !== "scientific") setMode(modes.includes("standard") ? "standard" : modes.includes("scientific") ? "scientific" : mode);
  };

  return (
    <CalculatorContext.Provider
      value={{
        settings, set, setAll, mode, modes, setMode, panel, setPanel, floating, setFloating,
        line: now, press, rewrite, run, canUndo: line.past.length > 0, canRedo: line.future.length > 0,
        preview, second, hyp, angle, fixedNotation, scope, decimal, show, showText, explain, copy,
        entries, record, editEntries, restore, takeEntry, memory, setMemory, definitions, define, removeDefinition, kept,
      }}
    >
      {children}
    </CalculatorContext.Provider>
  );
}
