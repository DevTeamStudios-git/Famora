import { CalcError } from "./errors";
import { checkCount, CONSTANTS, FUNCTIONS, type Context } from "./functions";
import * as N from "./number";
import type { Angle, Num } from "./number";
import { parse, readStatement, type Names, type Node } from "./syntax";

export type UserFunction = { params: readonly string[]; text: string };
/** What a calculation can use besides the built-in functions. */
export type Scope = {
  angle: Angle;
  /** "desk": 200 + 10% is 220, as on a desk calculator. "math": 10% is always 0.1. */
  percent: "desk" | "math";
  ans: Num;
  variables: ReadonlyMap<string, Num>;
  functions: ReadonlyMap<string, UserFunction>;
  random: () => number;
};
export const newScope = (scope: Partial<Scope> = {}): Scope => ({
  angle: "deg",
  percent: "desk",
  ans: N.ZERO,
  variables: new Map(),
  functions: new Map(),
  random: Math.random,
  ...scope,
});

const RESERVED = ["ans", "mod", "yroot", "logbase", "and", "or", "xor", "not", "lsh", "rsh"];
export const isReserved = (name: string) => {
  const lower = name.toLowerCase();
  return FUNCTIONS.has(lower) || CONSTANTS.has(lower) || RESERVED.includes(lower) || name.includes("π");
};

export const namesIn = (scope: Pick<Scope, "variables" | "functions">, params: readonly string[] = []): Names => ({
  isFunction: (name) => !params.includes(name) && (FUNCTIONS.has(name) || scope.functions.has(name)),
  isValue: (name) => params.includes(name) || name === "ans" || CONSTANTS.has(name) || scope.variables.has(name),
});

/** Desk percent applies to a percentage added or taken off, written without parentheses. */
export function isDeskPercent(node: Node): boolean {
  return node.type === "percent" || (node.type === "negate" && isDeskPercent(node.arg));
}

const MAX_CALL_DEPTH = 40;
const MAX_STEPS = 50_000;

export type Evaluator = (node: Node, params?: ReadonlyMap<string, Num>) => Num;
export function evaluator(scope: Scope): Evaluator {
  const context: Context = scope;
  const bodies = new Map<string, Node>();
  let steps = 0;

  function call(name: string, args: Num[], at: number, depth: number): Num {
    const own = scope.functions.get(name);
    if (own) {
      checkCount(name, args.length, own.params.length, own.params.length, at);
      if (depth >= MAX_CALL_DEPTH) throw new CalcError("recursive", { text: name }, at);
      let body = bodies.get(name);
      if (!body) bodies.set(name, (body = parse(own.text, { names: namesIn(scope, own.params) })));
      return run(body, new Map(own.params.map((param, i) => [param, args[i]])), depth + 1);
    }
    const builtin = FUNCTIONS.get(name);
    if (!builtin) throw new CalcError("unknownFunction", { text: name }, at);
    checkCount(name, args.length, builtin.min, builtin.max, at);
    return builtin.exact(args, context);
  }

  function run(node: Node, params: ReadonlyMap<string, Num> | undefined, depth: number): Num {
    if (++steps > MAX_STEPS) throw new CalcError("tooComplex");
    const go = (child: Node) => run(child, params, depth);
    switch (node.type) {
      case "number":
        return N.parseNum(node.text);
      case "group":
        return go(node.arg);
      case "negate":
        return N.negate(go(node.arg));
      case "percent":
        return N.divide(go(node.arg), N.whole(100));
      case "factorial":
        return N.factorial(go(node.arg));
      case "call":
        return call(node.name, node.args.map(go), node.at, depth);
      case "name": {
        const { name, at } = node;
        const value =
          params?.get(name) ?? (name === "ans" ? scope.ans : (scope.variables.get(name) ?? CONSTANTS.get(name)));
        if (!value) throw new CalcError("unknownName", { text: name }, at);
        return value;
      }
      case "binary": {
        const left = go(node.left);
        let right = go(node.right);
        if ((node.op === "+" || node.op === "-") && scope.percent === "desk" && isDeskPercent(node.right))
          right = N.multiply(left, right);
        return apply(node.op, left, right);
      }
      default:
        throw new CalcError("unexpected", { text: node.type }, node.at);
    }
  }
  return (node, params) => run(node, params, 0);
}

function apply(op: string, a: Num, b: Num): Num {
  switch (op) {
    case "+": return N.add(a, b);
    case "-": return N.subtract(a, b);
    case "*": return N.multiply(a, b);
    case "/": return N.divide(a, b);
    case "^": return N.power(a, b);
    case "mod": return N.modulo(a, b);
    case "yroot": return N.root(a, b);
    case "logbase": return N.logarithm(a, b);
    default: throw new CalcError("unexpected", { text: op });
  }
}

export function evaluate(text: string, scope: Scope): Num {
  return evaluator(scope)(parse(text, { names: namesIn(scope) }));
}

export type Calculation =
  | { type: "value"; value: Num }
  | { type: "variable"; name: string; value: Num }
  | { type: "function"; name: string; params: string[]; text: string };

/** Runs one line: a calculation, "a = 5" or "tva(x) = x*1.2". Throws a CalcError. */
export function calculate(text: string, scope: Scope): Calculation {
  const statement = readStatement(text);
  if (statement.type === "expression") return { type: "value", value: evaluate(statement.text, scope) };
  const { name } = statement;
  for (const word of [name, ...(statement.type === "function" ? statement.params : [])])
    if (isReserved(word)) throw new CalcError("badName", { text: word });
  if (statement.type === "variable") return { type: "variable", name, value: evaluate(statement.text, scope) };

  // Names inside the body must exist now, not when the function is first used.
  const { params } = statement;
  const body = parse(statement.text, { names: namesIn(scope, params) });
  const check = (node: Node) => {
    if (node.type === "name" && !namesIn(scope, params).isValue(node.name))
      throw new CalcError(node.name === name ? "recursive" : "unknownName", { text: node.name }, undefined);
    if (node.type === "call" && node.name === name) throw new CalcError("recursive", { text: name });
    if (node.type === "call") node.args.forEach(check);
    else if (node.type === "binary") [node.left, node.right].forEach(check);
    else if ("arg" in node) check(node.arg);
  };
  check(body);
  return { type: "function", name, params, text: statement.text.trim() };
}
