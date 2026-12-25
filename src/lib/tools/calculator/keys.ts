/** Every key a keypad can have, and the arrangements to start from. */
import type { Key } from "./keypad";

export type Command =
  | "second" | "hyp" | "angle" | "notation" | "undo" | "redo" | "left" | "right" | "copy"
  | "memoryClear" | "memoryRecall" | "memoryAdd" | "memorySubtract" | "memoryStore" | "memoryList";
export type KeyTone = "digit" | "operator" | "function" | "equals";
export type PadKey = {
  /** What it is called, for screen readers and lists. A message key. */
  label: string;
  face: string;
  tone: KeyTone;
  press?: Key<never>;
  command?: Command;
  /** The key it turns into while 2nd or hyp is on. */
  second?: string;
  hyp?: string;
};

const wrap = (label: string, face: string, before: string, more: Partial<PadKey> = {}, after?: string): PadKey => ({
  label, face, tone: "function", press: { type: "wrap", before, ...(after ? { after } : {}) }, ...more,
});
const postfix = (label: string, face: string, text: string, more: Partial<PadKey> = {}): PadKey => ({ label, face, tone: "function", press: { type: "postfix", text }, ...more });
const operator = (label: string, face: string, op: Extract<Key, { type: "operator" }>["op"], more: Partial<PadKey> = {}): PadKey => ({
  label, face, tone: "operator", press: { type: "operator", op }, ...more,
});
const name = (label: string, face: string, text: string): PadKey => ({ label, face, tone: "function", press: { type: "name", text } });
const plain = (label: string, face: string, type: "decimal" | "sign" | "exponent" | "open" | "close" | "clear" | "clearEntry" | "backspace" | "equals", tone: KeyTone = "function"): PadKey => ({ label, face, tone, press: { type } });
const command = (label: string, face: string, does: Command): PadKey => ({ label, face, tone: "function", command: does });

const digits = Object.fromEntries([..."0123456789"].map((digit): [string, PadKey] => [digit, { label: digit, face: digit, tone: "digit", press: { type: "digit", digit } }]));

export const PAD_KEYS: Readonly<Record<string, PadKey>> = {
  ...digits,
  dot: plain("Decimal separator", ".", "decimal", "digit"),
  sign: plain("Change sign", "±", "sign", "digit"),
  add: operator("Plus", "+", "+"),
  sub: operator("Minus", "−", "-"),
  mul: operator("Times", "×", "*"),
  div: operator("Divided by", "÷", "/"),
  eq: { label: "Equals", face: "=", tone: "equals", press: { type: "equals" } },
  c: plain("Clear all", "C", "clear"),
  ce: plain("Clear entry", "CE", "clearEntry"),
  back: plain("Backspace", "⌫", "backspace"),
  pct: postfix("Percent", "%", "%"),
  sq: postfix("Squared", "x²", "²", { second: "cube" }),
  cube: postfix("Cubed", "x³", "³"),
  inv: postfix("Reciprocal", "1/x", "⁻¹"),
  sqrt: wrap("Square root", "√x", "√(", { second: "cbrt" }),
  cbrt: wrap("Cube root", "∛x", "∛("),
  pow: operator("Power", "xʸ", "^", { tone: "function", second: "root" }),
  root: operator("Root of any degree", "ʸ√x", "yroot", { tone: "function" }),
  ten: wrap("Ten to the power", "10ˣ", "(10^(", { second: "two" }, "))"),
  two: wrap("Two to the power", "2ˣ", "(2^(", {}, "))"),
  exp: wrap("e to the power", "eˣ", "exp("),
  ln: wrap("Natural logarithm", "ln", "ln(", { second: "exp" }),
  log: wrap("Logarithm", "log", "log(", { second: "logy" }),
  logy: operator("Logarithm to any base", "logᵧx", "logbase", { tone: "function" }),
  log2: wrap("Logarithm to base 2", "log₂", "log2("),
  fact: postfix("Factorial", "n!", "!"),
  abs: wrap("Absolute value", "|x|", "abs("),
  mod: operator("Remainder", "mod", "mod", { tone: "function" }),
  pi: name("Pi", "π", "π"),
  e: name("Euler's number", "e", "e"),
  ee: plain("Times ten to the power", "EXP", "exponent"),
  open: plain("Opening parenthesis", "(", "open"),
  close: plain("Closing parenthesis", ")", "close"),
  sin: wrap("Sine", "sin", "sin(", { second: "asin", hyp: "sinh" }),
  cos: wrap("Cosine", "cos", "cos(", { second: "acos", hyp: "cosh" }),
  tan: wrap("Tangent", "tan", "tan(", { second: "atan", hyp: "tanh" }),
  asin: wrap("Inverse sine", "sin⁻¹", "asin("),
  acos: wrap("Inverse cosine", "cos⁻¹", "acos("),
  atan: wrap("Inverse tangent", "tan⁻¹", "atan("),
  sinh: wrap("Hyperbolic sine", "sinh", "sinh(", { second: "asinh" }),
  cosh: wrap("Hyperbolic cosine", "cosh", "cosh(", { second: "acosh" }),
  tanh: wrap("Hyperbolic tangent", "tanh", "tanh(", { second: "atanh" }),
  asinh: wrap("Inverse hyperbolic sine", "sinh⁻¹", "asinh("),
  acosh: wrap("Inverse hyperbolic cosine", "cosh⁻¹", "acosh("),
  atanh: wrap("Inverse hyperbolic tangent", "tanh⁻¹", "atanh("),
  floor: wrap("Round down", "⌊x⌋", "floor("),
  ceil: wrap("Round up", "⌈x⌉", "ceil("),
  round: wrap("Round to a whole number", "rnd", "round("),
  sgn: wrap("Sign of a number", "sgn", "sign("),
  rand: name("Random number", "rand", "random()"),
  ans: name("Last answer", "ans", "ans"),
  second: command("Second functions", "2nd", "second"),
  hyp: command("Hyperbolic functions", "hyp", "hyp"),
  angle: command("Angle unit", "DEG", "angle"),
  fe: command("Scientific notation", "F-E", "notation"),
  undo: command("Undo", "↶", "undo"),
  redo: command("Redo", "↷", "redo"),
  left: command("Cursor left", "◂", "left"),
  right: command("Cursor right", "▸", "right"),
  copy: command("Copy result", "⧉", "copy"),
  mc: command("Clear memory", "MC", "memoryClear"),
  mr: command("Recall memory", "MR", "memoryRecall"),
  mplus: command("Add to memory", "M+", "memoryAdd"),
  mminus: command("Subtract from memory", "M−", "memorySubtract"),
  ms: command("Store in memory", "MS", "memoryStore"),
  ml: command("Memory list", "M▾", "memoryList"),
};
export type PadKeyId = string;
export const KEY_OPTIONS: readonly (readonly [string, string])[] = Object.entries(PAD_KEYS).map(([id, key]) => [id, key.label] as const);

export type Pad = { columns: number; keys: readonly string[] };
const rows = (columns: number, text: string): Pad => ({ columns, keys: text.trim().split(/\s+/) });

export const MEMORY_KEYS = ["mc", "mr", "mplus", "mminus", "ms", "ml"] as const;
export const SCIENTIFIC_PAD = rows(6, `
  second hyp angle fe c back
  sin cos tan open close div
  sq inv 7 8 9 mul
  sqrt pow 4 5 6 sub
  ten log 1 2 3 add
  fact ln sign 0 dot eq
  pi e ee mod abs pct
  floor ceil round sgn log2 rand`);
export const STANDARD_PADS = {
  classic: rows(4, "pct ce c back inv sq sqrt div 7 8 9 mul 4 5 6 sub 1 2 3 add sign 0 dot eq"),
  phone: rows(4, "pct ce c back inv sq sqrt div 1 2 3 mul 4 5 6 sub 7 8 9 add sign 0 dot eq"),
  scientific: SCIENTIFIC_PAD,
  compact: rows(4, "c back pct div 7 8 9 mul 4 5 6 sub 1 2 3 add sign 0 dot eq"),
} as const satisfies Record<string, Pad>;
export const PROGRAMMER_ROWS = { columns: 5, keys: [
  "AND", "OR", "XOR", "NOT", "clear",
  "A", "LSH", "RSH", "mod", "backspace",
  "B", "open", "close", "clearEntry", "/",
  "C", "7", "8", "9", "*",
  "D", "4", "5", "6", "-",
  "E", "1", "2", "3", "+",
  "F", "undo", "0", "sign", "equals",
] } as const;

/** Left-handed: every row the other way round, digits still read 7 8 9. */
export function mirrored({ columns, keys }: Pad): Pad {
  const result: string[] = [];
  for (let at = 0; at < keys.length; at += columns) {
    const row = keys.slice(at, at + columns);
    const digits = row.filter((key) => /^\d$/.test(key));
    result.push(...[...row].reverse().map((key) => (/^\d$/.test(key) ? digits.shift()! : key)));
  }
  return { columns, keys: result };
}
/** The key to show while 2nd or hyp is on. */
export function activeKey(id: string, second: boolean, hyp: boolean): string {
  const first = (hyp && PAD_KEYS[id]?.hyp) || id;
  return (second && PAD_KEYS[first]?.second) || first;
}
