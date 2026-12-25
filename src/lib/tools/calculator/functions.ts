/** The built-in functions and constants, each with an exact form and a fast one for graphs. */
import { CalcError } from "./errors";
import * as N from "./number";
import type { Angle, Num } from "./number";

export type Context = { angle: Angle; random: () => number };
type Builtin = {
  min: number;
  max: number;
  exact: (args: Num[], context: Context) => Num;
  fast: (args: number[], context: Context) => number;
};

const one = (exact: (a: Num) => Num, fast: (a: number) => number): Builtin => ({
  min: 1, max: 1, exact: ([a]) => exact(a), fast: ([a]) => fast(a),
});
const PER_RADIAN = { deg: 180 / Math.PI, grad: 200 / Math.PI, rad: 1 };
const angled = (exact: (a: Num, angle: Angle) => Num, fast: (a: number) => number): Builtin => ({
  min: 1, max: 1,
  exact: ([a], { angle }) => exact(a, angle),
  fast: ([a], { angle }) => fast(a / PER_RADIAN[angle]),
});
const inverse = (exact: (a: Num, angle: Angle) => Num, fast: (a: number) => number): Builtin => ({
  min: 1, max: 1,
  exact: ([a], { angle }) => exact(a, angle),
  fast: ([a], { angle }) => fast(a) * PER_RADIAN[angle],
});
const several = (exact: (a: Num, b: Num) => Num, fast: (a: number, b: number) => number): Builtin => ({
  min: 1, max: 100,
  exact: (args) => args.reduce(exact),
  fast: (args) => args.reduce((a, b) => fast(a, b)),
});
const fastGcd = (a: number, b: number): number => {
  if (!Number.isInteger(a) || !Number.isInteger(b)) return NaN;
  while (b) [a, b] = [b, a % b];
  return Math.abs(a);
};
const fastRound = (a: number, places = 0) =>
  (Math.sign(a) * Math.floor(Math.abs(a) * 10 ** places + 0.5)) / 10 ** places;
export function fastFactorial(a: number): number {
  if (!Number.isInteger(a) || a < 0) return NaN;
  let result = 1;
  for (let i = 2; i <= a && result < Infinity; i++) result *= i;
  return result;
}

export const FUNCTIONS: ReadonlyMap<string, Builtin> = new Map(
  Object.entries({
    sin: angled(N.sine, Math.sin),
    cos: angled(N.cosine, Math.cos),
    tan: angled(N.tangent, Math.tan),
    asin: inverse(N.arcsine, Math.asin),
    acos: inverse(N.arccosine, Math.acos),
    atan: inverse(N.arctangent, Math.atan),
    sinh: one(N.sinh, Math.sinh),
    cosh: one(N.cosh, Math.cosh),
    tanh: one(N.tanh, Math.tanh),
    asinh: one(N.arsinh, Math.asinh),
    acosh: one(N.arcosh, Math.acosh),
    atanh: one(N.artanh, Math.atanh),
    ln: one(N.ln, Math.log),
    log: {
      min: 1, max: 2,
      exact: ([a, base]) => N.logarithm(a, base),
      fast: ([a, base]) => (base === undefined ? Math.log10(a) : Math.log(a) / Math.log(base)),
    },
    log2: one((a) => N.logarithm(a, N.whole(2)), Math.log2),
    exp: one(N.exponential, Math.exp),
    sqrt: one((a) => N.root(a, N.whole(2)), Math.sqrt),
    cbrt: one((a) => N.root(a, N.whole(3)), Math.cbrt),
    root: {
      min: 2, max: 2,
      exact: ([a, degree]) => N.root(a, degree),
      fast: ([a, degree]) => fastRoot(a, degree),
    },
    abs: one(N.absolute, Math.abs),
    floor: one(N.floor, Math.floor),
    ceil: one(N.ceil, Math.ceil),
    round: {
      min: 1, max: 2,
      exact: ([a, places]) => N.round(a, places),
      fast: ([a, places]) => fastRound(a, places),
    },
    sign: one((a) => N.whole(N.signOf(a)), Math.sign),
    fact: one(N.factorial, fastFactorial),
    min: several((a, b) => (N.compare(b, a) < 0 ? b : a), Math.min),
    max: several((a, b) => (N.compare(b, a) > 0 ? b : a), Math.max),
    gcd: several(N.greatestCommonDivisor, fastGcd),
    lcm: several(N.leastCommonMultiple, (a, b) => (a && b ? Math.abs(a * b) / fastGcd(a, b) : 0)),
    random: {
      min: 0, max: 0,
      exact: (_, { random }) => N.fromNumber(random()),
      fast: (_, { random }) => random(),
    },
  }),
);

export function fastRoot(a: number, degree: number) {
  return a < 0 && Math.abs(degree % 2) === 1 ? -((-a) ** (1 / degree)) : a ** (1 / degree);
}

export const CONSTANTS: ReadonlyMap<string, Num> = new Map([
  ["pi", N.PI],
  ["e", N.E],
]);

export function checkCount(name: string, count: number, min: number, max: number, at?: number) {
  if (count < min || count > max) throw new CalcError("argumentCount", { text: name }, at);
}
