/** Turns an expression in x into a fast function for drawing. Built from closures, never from code. */
import { attempt, CalcError } from "./errors";
import { evaluator, isDeskPercent, namesIn, type Scope } from "./evaluate";
import { checkCount, fastFactorial, fastRoot, FUNCTIONS } from "./functions";
import { isExact, toNumber } from "./number";
import { parse, type Node } from "./syntax";

export type Plot = (x: number) => number;
type Fast = (x: number) => number;

const MAX_CALL_DEPTH = 40;
const MAX_NODES = 5_000;

/** Reads "x^2", "y = x^2" or "f(x) = x^2". Throws a CalcError. Points without a value are NaN. */
export function compilePlot(text: string, scope: Scope): Plot {
  const body = text.replace(/^\s*(?:y|[a-z]\s*\(\s*x\s*\))\s*=/i, "");
  const exact = evaluator(scope);
  let nodes = 0;

  function compile(node: Node, params: ReadonlyMap<string, Fast>, depth: number): Fast {
    if (++nodes > MAX_NODES) throw new CalcError("tooComplex");
    const go = (child: Node) => compile(child, params, depth);
    // A part without x is worked out once, exactly.
    if (node.type !== "number" && isConstant(node, params)) {
      const value = attempt(() => toNumber(exact(node)));
      if (!value.ok && ["unknownName", "unknownFunction", "argumentCount", "recursive"].includes(value.error.code))
        throw value.error;
      const constant = value.ok ? value.value : NaN;
      return () => constant;
    }
    switch (node.type) {
      case "number": {
        const value = Number(node.text);
        return () => value;
      }
      case "name": {
        const param = params.get(node.name);
        if (!param) throw new CalcError("unknownName", { text: node.name }, node.at);
        return param;
      }
      case "group":
        return go(node.arg);
      case "negate": {
        const arg = go(node.arg);
        return (x) => -arg(x);
      }
      case "percent": {
        const arg = go(node.arg);
        return (x) => arg(x) / 100;
      }
      case "factorial": {
        const arg = go(node.arg);
        return (x) => fastFactorial(arg(x));
      }
      case "call": {
        const args = node.args.map(go);
        const own = scope.functions.get(node.name);
        if (own) {
          checkCount(node.name, args.length, own.params.length, own.params.length, node.at);
          if (depth >= MAX_CALL_DEPTH) throw new CalcError("recursive", { text: node.name }, node.at);
          const inner = parse(own.text, { names: namesIn(scope, own.params) });
          return compile(inner, new Map(own.params.map((param, i) => [param, args[i]])), depth + 1);
        }
        const builtin = FUNCTIONS.get(node.name);
        if (!builtin) throw new CalcError("unknownFunction", { text: node.name }, node.at);
        checkCount(node.name, args.length, builtin.min, builtin.max, node.at);
        return (x) => builtin.fast(args.map((arg) => arg(x)), scope);
      }
      case "binary": {
        const [left, right] = [go(node.left), go(node.right)];
        switch (node.op) {
          case "+":
          case "-": {
            const sign = node.op === "+" ? 1 : -1;
            if (scope.percent === "desk" && isDeskPercent(node.right))
              return (x) => left(x) * (1 + sign * right(x));
            return (x) => left(x) + sign * right(x);
          }
          case "*": return (x) => left(x) * right(x);
          case "/": return (x) => left(x) / right(x);
          case "mod": return (x) => {
            const [a, b] = [left(x), right(x)];
            return a - b * Math.floor(a / b);
          };
          case "yroot": return (x) => fastRoot(left(x), right(x));
          case "logbase": return (x) => Math.log(left(x)) / Math.log(right(x));
          case "^": {
            // x^(1/3) also exists left of zero.
            if (isConstant(node.right, params)) {
              const power = attempt(() => exact(node.right));
              if (power.ok && isExact(power.value) && power.value.d !== BigInt(1) && power.value.d % BigInt(2) !== BigInt(0)) {
                const value = toNumber(power.value);
                const flip = power.value.n % BigInt(2) !== BigInt(0) ? -1 : 1;
                return (x) => {
                  const a = left(x);
                  return a < 0 ? flip * (-a) ** value : a ** value;
                };
              }
            }
            return (x) => left(x) ** right(x);
          }
        }
      }
    }
    throw new CalcError("unexpected", { text: node.type }, node.at);
  }

  function isConstant(node: Node, params: ReadonlyMap<string, Fast>): boolean {
    switch (node.type) {
      case "number": return true;
      case "name": return !params.has(node.name);
      case "call":
        return node.name !== "random" && !scope.functions.has(node.name) && node.args.every((arg) => isConstant(arg, params));
      case "binary": return isConstant(node.left, params) && isConstant(node.right, params);
      default: return isConstant(node.arg, params);
    }
  }

  return compile(parse(body, { names: namesIn(scope, ["x"]) }), new Map([["x", (x: number) => x]]), 0);
}
