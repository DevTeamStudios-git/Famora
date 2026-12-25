/** What a key of the keyboard means on the expression line. */
import type { DecimalSign } from "./input";
import type { Key } from "./keypad";
import { isReserved } from "./evaluate";

const WORD_END = /[\p{L}_][\p{L}\p{M}\p{N}_]*$/u;
const NEW_NAME = /^\s*([\p{L}_][\p{L}\p{M}\p{N}_]*)\s*(\(\s*[\p{L}\p{M}\p{N}_\s,]*\))?\s*$/u;

/** "tva(x)" or "a" followed by "=" defines something; anything else is worked out. */
export const startsDefinition = (text: string) => {
  const name = NEW_NAME.exec(text);
  return name !== null && !isReserved(name[1]) && !/[(,]\s*\d/.test(name[2] ?? "");
};

const OPERATORS: Record<string, "+" | "-" | "*" | "/" | "^"> = { "+": "+", "-": "-", "−": "-", "*": "*", "×": "*", "/": "/", "÷": "/", "^": "^" };
/** null leaves the key to the browser. `before` is the text in front of the cursor. */
export function typedKey<V>(key: string, before: string, decimal: DecimalSign): Key<V> | null {
  if (key === "Enter") return { type: "equals" };
  if (key === "Backspace") return { type: "backspace" };
  if (key.length !== 1 && key !== "⁻¹") return null;
  const word = WORD_END.exec(before)?.[0];
  const spelling = word !== undefined && !word.endsWith("π");
  if (/\d/.test(key)) return spelling ? { type: "paste", text: key } : { type: "digit", digit: key };
  if (key === "=") return startsDefinition(before) ? { type: "paste", text: "=" } : { type: "equals" };
  if (key === ".") return { type: "decimal" };
  if (key === ",") return decimal === "," ? { type: "decimal" } : { type: "paste", text: "," };
  if (key === ";") return { type: "paste", text: "," };
  if (OPERATORS[key]) return { type: "operator", op: OPERATORS[key] };
  if (key === "(") return { type: "open" };
  if (key === ")") return { type: "close" };
  if (key === "!" || key === "%" || key === "²" || key === "³") return { type: "postfix", text: key };
  return /[\p{L}_√∛]/u.test(key) ? { type: "paste", text: key } : null;
}

const BIT_KEYS: Record<string, "AND" | "OR" | "XOR" | "LSH" | "RSH" | "mod"> = { "&": "AND", "|": "OR", "^": "XOR", "<": "LSH", ">": "RSH", "%": "mod" };
export function typedWordKey(key: string): Key<bigint> | null {
  if (key === "Enter" || key === "=") return { type: "equals" };
  if (key === "Backspace") return { type: "backspace" };
  if (key.length !== 1) return null;
  if (/[\dA-F]/i.test(key)) return { type: "digit", digit: key.toUpperCase() };
  if (BIT_KEYS[key]) return { type: "operator", op: BIT_KEYS[key] };
  if (key === "~") return { type: "wrap", before: "NOT(" };
  if (OPERATORS[key]) return { type: "operator", op: OPERATORS[key] };
  if (key === "(") return { type: "open" };
  if (key === ")") return { type: "close" };
  return null;
}
