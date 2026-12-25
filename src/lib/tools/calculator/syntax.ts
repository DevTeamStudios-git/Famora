/**
 * The one tokenizer and parser. Every mode reads its input here: the keypads,
 * the graphs and the programmer calculator. Text is only ever turned into a
 * tree that evaluate.ts and plot.ts walk; it is never run as code.
 *
 * Canonical text uses "." for decimals and "," between values; input.ts
 * translates to and from what a member types and sees.
 */
import { CalcError } from "./errors";

export type Token = {
  type: "number" | "name" | "op" | "postfix" | "root" | "(" | ")" | ",";
  text: string;
  at: number;
  end: number;
};
export type BinaryOp =
  | "+" | "-" | "*" | "/" | "^" | "mod" | "yroot" | "logbase" | "AND" | "OR" | "XOR" | "LSH" | "RSH";
export type Node =
  | { type: "number"; text: string; at: number }
  | { type: "name"; name: string; at: number }
  | { type: "call"; name: string; args: Node[]; at: number }
  | { type: "negate" | "not" | "percent" | "factorial" | "group"; arg: Node; at: number }
  | { type: "binary"; op: BinaryOp; left: Node; right: Node; at: number };

export type Base = 2 | 8 | 10 | 16;
export type Names = { isFunction(name: string): boolean; isValue(name: string): boolean };
/** `base` switches to the programmer calculator: whole numbers in that base and bitwise operators. */
export type Syntax = { names?: Names; base?: Base };

const MAX_LENGTH = 2000;
const MAX_DEPTH = 400;

const SYMBOLS: Record<string, string> = {
  "+": "+", "-": "-", "−": "-", "–": "-", "*": "*", "×": "*", "·": "*", "⋅": "*", "/": "/", "÷": "/", "∕": "/",
  "^": "^", "**": "^",
};
const BIT_SYMBOLS: Record<string, string> = { "&": "AND", "|": "OR", "^": "XOR", "~": "NOT", "<<": "LSH", ">>": "RSH", "%": "mod" };
const BIT_WORDS = ["AND", "OR", "XOR", "NOT", "LSH", "RSH", "MOD"];
const WORDS = ["mod", "yroot", "logbase"];
const DIGITS: Record<Base, RegExp> = { 2: /^[01]+$/, 8: /^[0-7]+$/, 10: /^\d+$/, 16: /^[\dA-F]+$/i };

const NUMBER = /(?:\d+\.?\d*|\.\d+)(?:E[+\-−]?\d*|e[+\-−]?\d+)?/y;
const WORD = /[\p{L}_][\p{L}\p{M}\p{N}_]*/uy;
const DIGIT_RUN = /[\dA-Za-z]+/y;

export function tokenize(text: string, base?: Base): Token[] {
  if (text.length > MAX_LENGTH) throw new CalcError("tooComplex");
  const tokens: Token[] = [];
  let at = 0;
  const take = (pattern: RegExp) => {
    pattern.lastIndex = at;
    return pattern.exec(text)?.[0];
  };
  const push = (type: Token["type"], value: string, length: number) => {
    tokens.push({ type, text: value, at, end: at + length });
    at += length;
  };
  while (at < text.length) {
    const char = text[at];
    const pair = text.slice(at, at + 2);
    if (/\s/.test(char)) {
      at++;
    } else if (char === "(" || char === ")" || char === ",") {
      push(char, char, 1);
    } else if (base && (BIT_SYMBOLS[pair] || BIT_SYMBOLS[char])) {
      push("op", BIT_SYMBOLS[pair] ?? BIT_SYMBOLS[char], BIT_SYMBOLS[pair] ? 2 : 1);
    } else if (SYMBOLS[pair] || SYMBOLS[char]) {
      push("op", SYMBOLS[pair] ?? SYMBOLS[char], SYMBOLS[pair] ? 2 : 1);
    } else if (base) {
      const run = take(DIGIT_RUN);
      if (!run) throw new CalcError("unexpected", { text: char }, at);
      const word = run.toUpperCase();
      if (BIT_WORDS.includes(word)) push("op", word === "MOD" ? "mod" : word, run.length);
      else if (DIGITS[base].test(run)) push("number", word, run.length);
      else if (/^[\dA-F]+$/.test(word)) throw new CalcError("badDigit", { text: run, base }, at);
      else throw new CalcError("unexpected", { text: run }, at);
    } else if (/[\d.]/.test(char)) {
      const number = take(NUMBER);
      const next = number ? text[at + number.length] : undefined;
      if (!number || next === ".") throw new CalcError("badNumber", { text: /^[\d.]+/.exec(text.slice(at))![0] }, at);
      if (/E[+\-−]?$/.test(number)) throw new CalcError("badExponent", {}, at + number.length);
      push("number", number.replace("−", "-"), number.length);
    } else if (pair === "⁻¹") {
      push("postfix", "⁻¹", 2);
    } else if ("!%²³".includes(char)) {
      push("postfix", char, 1);
    } else if (char === "√" || char === "∛") {
      push("root", char === "√" ? "sqrt" : "cbrt", 1);
    } else if (char === "π") {
      push("name", "pi", 1);
    } else {
      const word = take(WORD);
      if (!word) throw new CalcError("unexpected", { text: String.fromCodePoint(text.codePointAt(at)!) }, at);
      // "2π" and "xπ" are products, so π ends a word.
      const name = word.split("π")[0];
      if (WORDS.includes(name.toLowerCase())) push("op", name.toLowerCase(), name.length);
      else push("name", name, name.length);
    }
  }
  return tokens;
}

/** How tightly each operator holds. Implicit multiplication holds like ×, so 1/2π is (1/2)·π. */
const LEVELS: Record<string, number> = {
  OR: 1, XOR: 2, AND: 3, LSH: 4, RSH: 4, "+": 5, "-": 5, "*": 6, "/": 6, mod: 6,
};
const PRODUCT = 6;
const POWERS = ["^", "yroot", "logbase"];
const NO_NAMES: Names = { isFunction: () => false, isValue: () => false };

export function parse(text: string, { names = NO_NAMES, base }: Syntax = {}): Node {
  const tokens = tokenize(text, base).flatMap((token) => (token.type === "name" ? splitName(token, names) : [token]));
  if (!tokens.length) throw new CalcError("empty");
  let index = 0;
  let depth = 0;
  const peek = (): Token | undefined => tokens[index];
  const nested = (read: () => Node): Node => {
    if (++depth > MAX_DEPTH) throw new CalcError("tooComplex");
    const node = read();
    depth--;
    return node;
  };

  const startsValue = (token: Token | undefined) =>
    token?.type === "name" || token?.type === "root" || token?.type === "(";
  /** 2x, 2(3), (3)2. Two numbers in a row, or a number after %, is a mistake. */
  const isProduct = () => {
    const token = peek();
    const before = tokens[index - 1];
    if (startsValue(token)) return true;
    return token?.type === "number" && (before.type === ")" || before.type === "name");
  };

  function expression(level = 1): Node {
    let left = nested(unary);
    for (;;) {
      const token = peek();
      if (!token) return left;
      const explicit = token.type === "op" ? LEVELS[token.text] : undefined;
      if (explicit === undefined && !isProduct()) return left;
      const own = explicit ?? PRODUCT;
      if (own < level) return left;
      if (explicit !== undefined) index++;
      left = {
        type: "binary",
        op: explicit === undefined ? "*" : (token.text as BinaryOp),
        left,
        right: expression(own + 1),
        at: token.at,
      };
    }
  }

  function unary(): Node {
    const token = peek();
    if (token?.type === "op" && (token.text === "-" || token.text === "+" || token.text === "NOT")) {
      index++;
      const arg = nested(unary);
      if (token.text === "+") return arg;
      return { type: token.text === "-" ? "negate" : "not", arg, at: token.at };
    }
    const left = postfix();
    const power = peek();
    if (power?.type !== "op" || !POWERS.includes(power.text)) return left;
    index++;
    return { type: "binary", op: power.text as BinaryOp, left, right: nested(unary), at: power.at };
  }

  function postfix(): Node {
    let node = primary();
    for (let token = peek(); token?.type === "postfix"; token = peek()) {
      index++;
      const { at } = token;
      if (token.text === "%") node = { type: "percent", arg: node, at };
      else if (token.text === "!") node = { type: "factorial", arg: node, at };
      else {
        const two: Node = { type: "number", text: token.text === "³" ? "3" : token.text === "²" ? "2" : "-1", at };
        node = { type: "binary", op: "^", left: node, right: two, at };
      }
    }
    return node;
  }

  function primary(): Node {
    const token = peek();
    if (!token) throw new CalcError("incomplete", {}, text.length);
    index++;
    const { at } = token;
    if (token.type === "number") return { type: "number", text: token.text, at };
    if (token.type === "(") {
      if (peek()?.type === ")") throw missing(peek()!);
      const arg = nested(expression);
      close();
      return { type: "group", arg, at };
    }
    if (token.type === "root") {
      const arg = nested(peek()?.type === "(" ? primary : postfix);
      return { type: "call", name: token.text, args: [arg], at };
    }
    if (token.type === "name") {
      if (!names.isFunction(token.text)) return { type: "name", name: token.text, at };
      return { type: "call", name: token.text, args: peek()?.type === "(" ? list() : [bareArgument()], at };
    }
    throw missing(token);
  }

  function list(): Node[] {
    index++;
    const args: Node[] = [];
    if (peek()?.type !== ")") {
      do args.push(nested(expression));
      while (peek()?.type === "," && ++index);
    }
    close();
    return args;
  }
  /** "sin 2x" is sin(2x), but "sin x cos x" is sin(x)·cos(x). */
  function bareArgument(): Node {
    let left = nested(unary);
    for (let token = peek(); token; token = peek()) {
      const isValue = token.type === "name" && !names.isFunction(token.text);
      if (!isValue) break;
      left = { type: "binary", op: "*", left, right: nested(unary), at: token.at };
    }
    return left;
  }
  /** Parentheses still open at the very end are closed for the member. */
  function close() {
    const token = peek();
    if (!token) return;
    if (token.type !== ")") throw stray(token);
    index++;
  }
  function stray(token: Token) {
    if (token.type === ")") return new CalcError("unmatchedParen", {}, token.at);
    if (token.type === "number") return new CalcError("missingOperator", { text: token.text }, token.at);
    return new CalcError("unexpected", { text: text.slice(token.at, token.end) }, token.at);
  }
  function missing(token: Token) {
    return new CalcError("missingValue", { text: text.slice(token.at, token.end) }, token.at);
  }

  const tree = expression();
  const rest = peek();
  if (rest) throw stray(rest);
  return tree;
}

/**
 * Reads a run of letters as known names: exact, then without capitals (phones
 * type "Sin"), then piece by piece, so "xsin" is x·sin and "sin30" is sin 30.
 */
function splitName(token: Token, names: Names): Token[] {
  const known = (name: string) => names.isFunction(name) || names.isValue(name);
  const lower = token.text.toLowerCase();
  if (known(token.text)) return [token];
  if (known(lower)) return [{ ...token, text: lower }];
  const pieces: Token[] = [];
  let rest = token.text;
  let at = token.at;
  while (rest) {
    const digits = /^\d+/.exec(rest)?.[0];
    const last = pieces.at(-1);
    let length = 0;
    if (digits && last && names.isFunction(last.text)) length = digits.length;
    else for (let size = rest.length; size > 0 && !length; size--) if (known(rest.slice(0, size))) length = size;
    if (!length) return [token];
    pieces.push({ type: digits ? "number" : "name", text: rest.slice(0, length), at, end: at + length });
    at += length;
    rest = rest.slice(length);
  }
  return pieces;
}

export type Statement =
  | { type: "expression"; text: string }
  | { type: "variable"; name: string; text: string }
  | { type: "function"; name: string; params: string[]; text: string };

/** Tells "a = 5" and "tva(x) = x*1.2" from a calculation. A closing "=" is ignored. */
export function readStatement(text: string): Statement {
  const calculation = text.replace(/\s*=\s*$/, "");
  const parts = /^\s*([^\s=()]+)\s*(?:\(([^()=]*)\))?\s*=([^=]*)$/.exec(calculation);
  if (!parts) {
    const at = calculation.indexOf("=");
    if (at >= 0) throw new CalcError("unexpected", { text: "=" }, at);
    return { type: "expression", text: calculation };
  }
  const [, name, list, body] = parts;
  const params = list?.split(",").map((param) => param.trim());
  for (const word of [name, ...(params ?? [])])
    if (!/^[\p{L}_][\p{L}\p{M}\p{N}_]*$/u.test(word) || word.length > 40) throw new CalcError("badName", { text: word });
  if (params && new Set(params).size < params.length) throw new CalcError("badName", { text: list });
  return params ? { type: "function", name, params, text: body } : { type: "variable", name, text: body };
}
