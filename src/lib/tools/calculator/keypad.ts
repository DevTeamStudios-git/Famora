/**
 * What each key does to the expression line. All keypads, the keyboard and the
 * floating window use this one function, so they cannot behave differently.
 *
 * The line is ordinary text with a cursor. A function key takes the number in
 * front of the cursor (5 + 9 √ is 5 + √(9)), so whatever was pending stays.
 */
import { attempt, CalcError } from "./errors";
import { evaluate, type Scope } from "./evaluate";
import { exactText, longText } from "./format";
import { ZERO, type Num } from "./number";
import { canType, evaluateWord, toBase, type Word } from "./programmer";
import type { Base } from "./syntax";

export type Engine<V> = {
  /** Whether this digit exists here. */
  isDigit(digit: string): boolean;
  /** Whether a number may be typed as far as this. */
  accepts(number: string): boolean;
  decimals: boolean;
  evaluate(text: string, ans: V): V;
  /** The value written out in full, or null when only "ans" is exact. */
  write(value: V): string | null;
  /** The value as closely as text can hold it, for when `write` has none. */
  approximate(value: V): string;
  zero: V;
};

export type Keypad<V> = {
  text: string;
  start: number;
  end: number;
  /** After "=", `text` is still the calculation and `value` its result. */
  phase: "edit" | "done" | "error";
  value: V | null;
  error: CalcError | null;
  /** The last result, for "ans". */
  ans: V;
};

export type Key<V = Num> =
  | { type: "digit"; digit: string }
  | { type: "operator"; op: "+" | "-" | "*" | "/" | "^" | "mod" | "yroot" | "logbase" | "AND" | "OR" | "XOR" | "LSH" | "RSH" }
  /** Goes around the number in front: sin, √, ln, NOT. `after` closes it. */
  | { type: "wrap"; before: string; after?: string }
  /** Goes behind it: ² ³ ⁻¹ ! % */
  | { type: "postfix"; text: string }
  /** A value of its own: π, e, ans, a variable, random(). */
  | { type: "name"; text: string }
  /** From memory or history: takes the place of a number being typed. */
  | { type: "recall"; value: V }
  | { type: "paste"; text: string }
  | { type: "decimal" | "sign" | "exponent" | "open" | "close" | "equals" | "clear" | "clearEntry" | "backspace" };

export const newKeypad = <V>(engine: Engine<V>, ans: V = engine.zero): Keypad<V> => ({
  text: "", start: 0, end: 0, phase: "edit", value: null, error: null, ans,
});

export const calcEngine = (scope: Scope): Engine<Num> => ({
  isDigit: (digit) => /^\d$/.test(digit),
  accepts: (number) => number.length <= 100,
  decimals: true,
  evaluate: (text, ans) => evaluate(text, { ...scope, ans }),
  write: exactText,
  approximate: longText,
  zero: ZERO,
});
export const programmerEngine = (base: Base, word: Word): Engine<bigint> => ({
  isDigit: (digit) => /^[\dA-F]$/.test(digit) && parseInt(digit, 16) < base,
  accepts: (number) => canType(number, base, word),
  decimals: false,
  evaluate: (text) => evaluateWord(text, base, word),
  write: (value) => toBase(value, base, word),
  approximate: (value) => toBase(value, base, word),
  zero: BigInt(0),
});

const MOST = 2000;
const WORD_OPS = "mod|yroot|logbase|AND|OR|XOR|LSH|RSH";
const TRAILING_OPS = new RegExp(`(?:\\s*(?:[-+*/^]|\\b(?:${WORD_OPS})\\b)\\s*)+$`);
const SIGNED = /\(-([\d.A-F]+(?:E[+-]?\d*)?)\)$/;

/** Where the number at the end of `text` starts, or -1. */
function numberStart<V>(text: string, engine: Engine<V>): number {
  const pattern = engine.decimals
    ? /(?:^|[^\p{L}\p{N}_.])((?:\d+\.?\d*|\.\d+)(?:E[+-]?\d*)?)$/u
    : /(?:^|[^\dA-Za-z])([\dA-F]+)$/;
  const found = pattern.exec(text);
  return found ? text.length - found[1].length : -1;
}
/** Where the last complete value starts, with its function name and ! or ², or -1. */
function operandStart<V>(text: string, engine: Engine<V>): number {
  const core = text.replace(/(?:[!%²³]|⁻¹)+$/, "");
  if (core.endsWith(")")) {
    let depth = 0;
    for (let i = core.length - 1; i >= 0; i--) {
      if (core[i] === ")") depth++;
      else if (core[i] === "(" && --depth === 0) {
        const name = engine.decimals ? /(?:[√∛]|[\p{L}_][\p{L}\p{N}_]*)$/u.exec(core.slice(0, i)) : /NOT$/.exec(core.slice(0, i));
        return i - (name?.[0].length ?? 0);
      }
    }
    return -1;
  }
  const number = numberStart(core, engine);
  if (number >= 0) return number;
  const name = engine.decimals ? /(?:π|[\p{L}_][\p{L}\p{N}_]*)$/u.exec(core)?.[0] : undefined;
  return name && !new RegExp(`^(?:${WORD_OPS})$`).test(name) ? core.length - name.length : -1;
}

export function press<V>(engine: Engine<V>, state: Keypad<V>, key: Key<V>): Keypad<V> {
  if (key.type === "clear") return newKeypad(engine, state.ans);
  if (key.type === "equals") return equals(engine, state);

  const line = editable(engine, state, key);
  const typed = line.text.slice(0, line.start);
  const finishesExponent =
    ["digit", "decimal", "sign", "exponent", "backspace", "paste"].includes(key.type) || (key.type === "operator" && key.op === "-");
  const before = engine.decimals && !finishesExponent ? withoutOpenExponent(typed) : typed;
  const after = line.text.slice(line.end);
  const selected = line.end > line.start;
  /** `before` with new text; `state` stays the same when nothing changes. */
  const put = (text: string, rest = after): Keypad<V> =>
    text.length + rest.length > MOST
      ? state
      : { ...line, text: text + rest, start: text.length, end: text.length };
  /** Two values side by side get a visible ×. */
  const value = (text: string) => put(operandStart(before, engine) >= 0 ? `${before}*${text}` : before + text);

  switch (key.type) {
    case "digit":
      return engine.isDigit(key.digit) ? type(key.digit) : state;
    case "decimal":
      return engine.decimals ? type(".") : state;
    case "name":
      return value(key.text);
    case "open":
      // "sin" may have been typed letter by letter.
      return /[\p{L}_][\p{L}\p{N}_]*$/u.test(before) && engine.decimals ? put(`${before}(`) : value("(");
    case "recall": {
      // The value itself has to go in: "ans" is another number.
      const text = written(engine, key.value) ?? `(${engine.approximate(key.value)})`;
      const start = numberStart(before, engine);
      return start >= 0 ? put(before.slice(0, start) + text) : value(text);
    }
    case "paste":
      return put(before + key.text);
    case "close": {
      const open = before.split("(").length - before.split(")").length;
      return open > 0 && operandStart(before, engine) >= 0 ? put(`${before})`) : state;
    }
    case "wrap": {
      const start = operandStart(before, engine);
      if (start < 0) return put(before + key.before);
      return put(before.slice(0, start) + key.before + bare(before.slice(start)) + (key.after ?? ")"));
    }
    case "postfix":
      return operandStart(before, engine) >= 0 ? put(before + key.text) : state;
    case "operator":
      return operator(key.op);
    case "exponent": {
      if (!engine.decimals) return state;
      const start = numberStart(before, engine);
      if (start >= 0) return before.slice(start).includes("E") ? state : put(`${before}E`);
      return operandStart(before, engine) >= 0 ? put(`${before}*10^`) : put(`${before}1E`);
    }
    case "sign": {
      const signed = SIGNED.exec(before);
      if (signed) return put(before.slice(0, signed.index) + signed[1]);
      const start = operandStart(before, engine);
      if (start < 0) return state;
      const operand = before.slice(start);
      const inner = /^\(-(.*)\)$/.exec(operand)?.[1];
      // Only when the closing parenthesis belongs to the opening one.
      if (inner !== undefined && operandStart(inner, engine) === 0) return put(before.slice(0, start) + inner);
      return put(`${before.slice(0, start)}(-${operand})`);
    }
    case "clearEntry": {
      if (state.phase !== "edit") return newKeypad(engine, state.ans);
      if (selected) return put(before);
      const start = operandStart(before, engine);
      return start >= 0 ? put(before.slice(0, start)) : state;
    }
    case "backspace":
      return selected ? put(before) : put(shorter());
  }

  function type(char: string): Keypad<V> {
    // More digits after a sign change belong inside: (−5) and 2 is (−52).
    const signed = SIGNED.exec(before);
    const head = signed ? `${before.slice(0, signed.index)}(-` : before;
    const tail = signed ? ")" : "";
    const typed = signed ? signed[1] : before.slice(numberStart(before, engine) >= 0 ? numberStart(before, engine) : before.length);
    const lead = signed ? head : before.slice(0, before.length - typed.length);
    if (char === ".") {
      if (/[.E]/.test(typed) && engine.decimals) return state;
      if (!typed) return value("0.");
      return put(`${lead}${typed}.${tail}`);
    }
    if (!typed) return engine.accepts(char) ? value(char) : state;
    const number = typed === "0" ? char : typed + char;
    return engine.accepts(number) ? put(lead + number + tail) : state;
  }

  function operator(op: string): Keypad<V> {
    if (engine.decimals && op === "-" && /\dE$/.test(before)) return put(`${before}-`);
    const text = engine.decimals ? withoutOpenExponent(before) : before;
    const written = /^\w+$/.test(op) ? ` ${op} ` : op;
    if (operandStart(text, engine) >= 0) return put(text + written);
    const pending = TRAILING_OPS.exec(text);
    // 10 × − starts a negative number; any other operator replaces the last one.
    if (op === "-" && (/\($/.test(text) || (pending && !/[-+]\s*$/.test(text)))) return put(`${text}-`);
    const kept = pending ? text.slice(0, pending.index) : text;
    if (operandStart(kept, engine) >= 0) return put(kept + written);
    if (kept) return state;
    return op === "-" ? put("-") : put(`0${written}`);
  }

  function shorter(): string {
    const signed = SIGNED.exec(before);
    if (signed) {
      const rest = signed[1].slice(0, -1);
      return before.slice(0, signed.index) + (rest ? `(-${rest})` : "");
    }
    if (numberStart(before, engine) >= 0) return before.slice(0, -1);
    const unit = /(?:[√∛]\(|[\p{L}_][\p{L}\p{N}_]*\(?| [\p{L}]+ |⁻¹)$/u.exec(before)?.[0];
    return before.slice(0, -(unit?.length ?? 1) || undefined);
  }
}

/** "5E" and "5E-" without a number yet are just 5. */
const withoutOpenExponent = (text: string) => text.replace(/(\d\.?)E[+-]?(\)?)$/, "$1$2");

/** (9) inside √( ) needs no second pair of parentheses; (1+2)·(3+4) does. */
function bare(operand: string): string {
  if (!operand.startsWith("(") || !operand.endsWith(")")) return operand;
  let depth = 0;
  for (let i = 0; i < operand.length - 1; i++) {
    if (operand[i] === "(") depth++;
    if (operand[i] === ")") depth--;
    if (depth === 0) return operand;
  }
  return operand.slice(1, -1);
}

function written<V>(engine: Engine<V>, value: V): string | null {
  const text = engine.write(value);
  return text?.startsWith("-") ? `(${text})` : text;
}

/** The line a key works on: after a result it starts over, or goes on with that result. */
function editable<V>(engine: Engine<V>, state: Keypad<V>, key: Key<V>): Keypad<V> {
  if (state.phase === "edit") return state;
  const fresh = newKeypad(engine, state.ans);
  // Correcting: the calculation comes back as it was typed.
  if (key.type === "backspace") return { ...fresh, text: state.text, start: state.text.length, end: state.text.length };
  const goesOn = ["operator", "wrap", "postfix", "sign", "exponent"].includes(key.type);
  if (state.phase === "error" || state.value === null || !goesOn) return fresh;
  const text = written(engine, state.value) ?? "ans";
  return { ...fresh, text, start: text.length, end: text.length };
}

function equals<V>(engine: Engine<V>, state: Keypad<V>): Keypad<V> {
  if (state.phase !== "edit" || !state.text.trim()) return state;
  const text = engine.decimals ? withoutOpenExponent(state.text) : state.text;
  const result = attempt(() => engine.evaluate(text, state.ans));
  const line = { text, start: text.length, end: text.length };
  return result.ok
    ? { ...line, phase: "done", value: result.value, error: null, ans: result.value }
    : { ...line, phase: "error", value: null, error: result.error, ans: state.ans };
}

export const pressAll = <V>(engine: Engine<V>, keys: readonly Key<V>[], from: Keypad<V> = newKeypad(engine)) =>
  keys.reduce((state, key) => press(engine, state, key), from);
