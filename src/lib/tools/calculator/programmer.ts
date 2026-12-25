/**
 * Whole-number maths on 8, 16, 32 or 64 bits. Values are BigInt and every step
 * wraps to the chosen size, negatives in two's complement.
 */
import { CalcError } from "./errors";
import { parse, tokenize, type Base, type Node } from "./syntax";

export type WordSize = 8 | 16 | 32 | 64;
export const WORD_SIZES = [["QWORD", 64], ["DWORD", 32], ["WORD", 16], ["BYTE", 8]] as const satisfies readonly [string, WordSize][];
export type Word = { size: WordSize; signed: boolean };

const O = BigInt(0);
const I = BigInt(1);

export const wrap = (value: bigint, { size, signed }: Word) =>
  signed ? BigInt.asIntN(size, value) : BigInt.asUintN(size, value);

/** The digits a base shows. Below zero that is the bit pattern, except in base 10. */
export function toBase(value: bigint, base: Base, { size }: Word): string {
  return (base === 10 ? value : BigInt.asUintN(size, value)).toString(base).toUpperCase();
}
export function groupDigits(text: string, base: Base, separator = " "): string {
  const size = base === 2 || base === 16 ? 4 : 3;
  return text.replace(new RegExp(`\\B(?=(?:[\\dA-F]{${size}})+$)`, "g"), separator);
}

const PREFIX: Record<Base, string> = { 2: "0b", 8: "0o", 10: "", 16: "0x" };
/** Reads digits and refuses those the base or the size does not have. */
export function fromBase(text: string, base: Base, word: Word, negative = false): bigint {
  const valid = { 2: /^[01]+$/, 8: /^[0-7]+$/, 10: /^\d+$/, 16: /^[\dA-F]+$/i }[base];
  if (!valid.test(text)) throw new CalcError("badDigit", { text, base });
  const size = BigInt(PREFIX[base] + text);
  const limit =
    base === 10 && word.signed ? (I << BigInt(word.size - 1)) - (negative ? O : I) : (I << BigInt(word.size)) - I;
  if (size > limit) throw new CalcError("tooBigForSize", { text, bits: word.size });
  return wrap(negative ? -size : size, word);
}
export function canType(text: string, base: Base, word: Word): boolean {
  try {
    fromBase(text, base, word, true);
    return true;
  } catch {
    return false;
  }
}

export function evaluateWord(text: string, base: Base, word: Word): bigint {
  const run = (node: Node): bigint => wrap(step(node), word);
  const step = (node: Node): bigint => {
    switch (node.type) {
      case "number":
        return fromBase(node.text, base, word);
      case "group":
        return run(node.arg);
      case "negate":
        // −128 fits in a byte although 128 does not.
        return node.arg.type === "number" ? fromBase(node.arg.text, base, word, true) : -run(node.arg);
      case "not":
        return ~run(node.arg);
      case "binary":
        return operate(node.op, run(node.left), run(node.right), word);
      default:
        throw new CalcError("unexpected", { text: node.type }, node.at);
    }
  };
  return run(parse(text, { base }));
}

function operate(op: string, a: bigint, b: bigint, { size }: Word): bigint {
  switch (op) {
    case "+": return a + b;
    case "-": return a - b;
    case "*": return a * b;
    case "/":
    case "mod":
      if (b === O) throw new CalcError("divideByZero");
      // The remainder has the sign of `a`, as in C and in every processor.
      return op === "/" ? a / b : a % b;
    case "AND": return a & b;
    case "OR": return a | b;
    case "XOR": return a ^ b;
    case "LSH":
    case "RSH": {
      if (b < O) throw new CalcError("negativeShift");
      if (b >= BigInt(size)) return op === "RSH" && a < O ? -I : O;
      return op === "LSH" ? a << b : a >> b;
    }
    default: throw new CalcError("unexpected", { text: op });
  }
}

/** The same calculation in another base, or cut down to another size. */
export function rewrite(text: string, from: Base, to: Base, word: Word): string {
  let result = "";
  let at = 0;
  for (const token of tokenize(text, from)) {
    if (token.type !== "number") continue;
    const value = BigInt.asUintN(word.size, BigInt(PREFIX[from] + token.text));
    const shown = wrap(value, word);
    result += text.slice(at, token.at);
    result += to === 10 && shown < O ? `(${shown})` : value.toString(to).toUpperCase();
    at = token.end;
  }
  return result + text.slice(at);
}
