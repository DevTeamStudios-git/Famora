/**
 * The calculator's numbers. A number is an exact fraction for as long as it can
 * be one, so 0.1 + 0.2 is 0.3 and 1 ÷ 3 × 3 is 1. Roots, logarithms and
 * trigonometry give 60 digits, of which at most 50 are trusted.
 */
import { Decimal as Base } from "decimal.js";
import { CalcError } from "./errors";

const CONFIG = { rounding: 4, toExpNeg: -40, toExpPos: 60, minE: -9e15, maxE: 9e15 } as const;
const Decimal = Base.clone({ ...CONFIG, precision: 60 });
/** For the steps inside a function, so that its result is good to 60 digits. */
const Wide = Base.clone({ ...CONFIG, precision: 115 });

export type Exact = { readonly n: bigint; readonly d: bigint };
export type Near = { readonly near: Base };
export type Num = Exact | Near;
export type Angle = "deg" | "rad" | "grad";

// The TypeScript target has no bigint literals.
const O = BigInt(0);
const I = BigInt(1);
const II = BigInt(2);
const X = BigInt(10);

const TRUSTED = 50;
const MAX_INTEGER_BITS = 130_000;
const MAX_FRACTION_BITS = 4_000;
const MAX_EXPONENT = 999_999;
export const MAX_FACTORIAL = 10_000;

export const isExact = (a: Num): a is Exact => "n" in a;
export const ZERO: Exact = { n: O, d: I };
export const ONE: Exact = { n: I, d: I };
export const whole = (value: number | bigint): Exact => ({ n: BigInt(value), d: I });

const abs = (n: bigint) => (n < O ? -n : n);
const bits = (n: bigint) => abs(n).toString(16).length * 4;
export function gcdOf(a: bigint, b: bigint): bigint {
  a = abs(a);
  b = abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}

function exact(n: bigint, d: bigint = I): Num {
  if (d < O) {
    n = -n;
    d = -d;
  }
  if (d !== I) {
    const common = gcdOf(n, d);
    n /= common;
    d /= common;
  }
  if (d === I ? bits(n) <= MAX_INTEGER_BITS : bits(n) <= MAX_FRACTION_BITS && bits(d) <= MAX_FRACTION_BITS)
    return { n, d };
  return near(toDecimal({ n, d }));
}
export const fraction = (n: number | bigint, d: number | bigint): Num => exact(BigInt(n), BigInt(d));

/** Turns 2.000…0001 from √2 × √2 back into the exact 2 it stands for. */
function near(value: Base): Num {
  if (value.isNaN()) throw new CalcError("notExact");
  if (value.isZero() || value.e < -MAX_EXPONENT) return ZERO;
  if (!value.isFinite() || value.e > MAX_EXPONENT) throw new CalcError("overflow");
  if (Math.abs(value.e) < 1000) {
    const short = value.toSignificantDigits(TRUSTED);
    if (short.sd() <= 30) return parseNum(short.toString());
  }
  return { near: new Decimal(value.toSignificantDigits(Decimal.precision)) };
}

/** Reads "12", "-.5", "1.2E-7". Only plain digits: grouping and decimal commas are handled in input.ts. */
export function parseNum(text: string): Num {
  const parts = /^([+-]?)(\d*)\.?(\d*)(?:[eE]([+-]?\d+))?$/.exec(text);
  if (!parts || !(parts[2] || parts[3])) throw new CalcError("badNumber", { text });
  const digits = BigInt(parts[1].replace("+", "") + (parts[2] + parts[3]));
  if (digits === O) return ZERO;
  const exponent = Number(parts[4] ?? 0) - parts[3].length;
  if (Math.abs(exponent) > MAX_EXPONENT + parts[2].length + parts[3].length) {
    if (exponent > 0) throw new CalcError("overflow");
    return ZERO;
  }
  if (Math.abs(exponent) > 40_000) return near(new Decimal(`${digits}e${exponent}`));
  const power = X ** BigInt(Math.abs(exponent));
  return exponent < 0 ? exact(digits, power) : exact(digits * power);
}

export function toDecimal(a: Num, Kind: typeof Decimal = Decimal): Base {
  if (!isExact(a)) return new Kind(a.near);
  const n = new Kind(a.n.toString());
  return a.d === I ? n.toSignificantDigits(Kind.precision) : n.div(new Kind(a.d.toString()));
}
export const toNumber = (a: Num): number => toDecimal(a).toNumber();
export function fromNumber(value: number): Num {
  if (!Number.isFinite(value)) throw new CalcError("notExact");
  return parseNum(String(value));
}

const WIDE_PI = new Wide(-1).acos();
export const PI: Num = near(WIDE_PI);
export const E: Num = near(new Wide(1).exp());

export const signOf = (a: Num): -1 | 0 | 1 =>
  isExact(a) ? (a.n > O ? 1 : a.n < O ? -1 : 0) : a.near.isNegative() ? -1 : 1;
export const isZero = (a: Num) => isExact(a) && a.n === O;
export const isWhole = (a: Num): a is Exact => isExact(a) && a.d === I;
export const negate = (a: Num): Num => (isExact(a) ? { n: -a.n, d: a.d } : { near: a.near.neg() });
export const absolute = (a: Num): Num => (signOf(a) < 0 ? negate(a) : a);

export function add(a: Num, b: Num): Num {
  if (isExact(a) && isExact(b)) return exact(a.n * b.d + b.n * a.d, a.d * b.d);
  const [x, y] = [toDecimal(a), toDecimal(b)];
  const sum = x.plus(y);
  // What is left when two rounded numbers cancel out is only rounding.
  return sum.isZero() || sum.e < Math.max(x.e, y.e) - TRUSTED ? ZERO : near(sum);
}
export const subtract = (a: Num, b: Num) => add(a, negate(b));
export const compare = (a: Num, b: Num) => signOf(subtract(a, b));

export function multiply(a: Num, b: Num): Num {
  if (isExact(a) && isExact(b)) return exact(a.n * b.n, a.d * b.d);
  return isZero(a) || isZero(b) ? ZERO : near(toDecimal(a).times(toDecimal(b)));
}
export function divide(a: Num, b: Num): Num {
  if (isZero(b)) throw new CalcError("divideByZero");
  if (isExact(a) && isExact(b)) return exact(a.n * b.d, a.d * b.n);
  return isZero(a) ? ZERO : near(toDecimal(a).div(toDecimal(b)));
}

function floorDivide(n: bigint, d: bigint) {
  const q = n / d;
  return n % d !== O && n < O !== d < O ? q - I : q;
}
export function floor(a: Num): Num {
  if (isExact(a)) return exact(floorDivide(a.n, a.d));
  if (a.near.e >= TRUSTED - 2) throw new CalcError("notExact");
  return parseNum(a.near.floor().toFixed());
}
export const ceil = (a: Num) => negate(floor(negate(a)));
/** Halves go away from zero: 2.5 is 3 and −2.5 is −3. */
export function round(a: Num, places: Num = ZERO): Num {
  if (!isWhole(places) || abs(places.n) > BigInt(1000)) throw new CalcError("wholeNumber", { text: "round" });
  const scale = power(whole(10), places);
  const rounded = floor(add(multiply(absolute(a), scale), fraction(1, 2)));
  return divide(signOf(a) < 0 ? negate(rounded) : rounded, scale);
}
/** The remainder has the sign of `b`: −7 mod 3 is 2. */
export function modulo(a: Num, b: Num): Num {
  if (isZero(b)) throw new CalcError("divideByZero");
  return subtract(a, multiply(b, floor(divide(a, b))));
}

/** The whole k-th root of n when there is one. */
function wholeRoot(n: bigint, k: number): bigint | null {
  if (n < II) return n;
  const size = n.toString(2).length;
  if (k >= size) return null;
  const degree = BigInt(k);
  let x = I << BigInt(Math.ceil(size / k));
  for (;;) {
    const next = ((degree - I) * x + n / x ** (degree - I)) / degree;
    if (next >= x) break;
    x = next;
  }
  return x ** degree === n ? x : null;
}

export function power(a: Num, b: Num): Num {
  if (isZero(b)) return ONE;
  if (isZero(a)) {
    if (signOf(b) < 0) throw new CalcError("divideByZero");
    return ZERO;
  }
  const negative = signOf(a) < 0;
  if (isExact(b)) {
    if (b.d === I) {
      const flip = negative && b.n % II !== O;
      if (isExact(a)) {
        if (abs(a.n) === I && a.d === I) return flip ? a : ONE;
        const times = Number(abs(b.n));
        const limit = a.d === I ? MAX_INTEGER_BITS : MAX_FRACTION_BITS;
        if ((Math.max(bits(a.n), bits(a.d)) - 3) * times <= limit) {
          const n = a.n ** abs(b.n);
          const d = a.d ** abs(b.n);
          return b.n > O ? exact(n, d) : exact(d, n);
        }
      }
      const size = nearPower(absolute(a), b);
      return flip ? negate(size) : size;
    }
    // A fraction such as 2/3: the third root, squared. −8 has a third root, −4 has no second.
    if (negative && b.d % II === O) throw new CalcError("evenRoot");
    const size = absolute(a);
    const flip = negative && b.n % II !== O;
    if (isExact(size) && b.d <= BigInt(1000)) {
      const [n, d] = [wholeRoot(size.n, Number(b.d)), wholeRoot(size.d, Number(b.d))];
      if (n !== null && d !== null) {
        const result = power({ n, d }, { n: b.n, d: I });
        return flip ? negate(result) : result;
      }
    }
    const result = nearPower(size, b);
    return flip ? negate(result) : result;
  }
  if (negative) throw new CalcError("evenRoot");
  return nearPower(a, b);
}
function nearPower(a: Num, b: Num): Num {
  const [base, exponent] = [toDecimal(a, Wide), toDecimal(b, Wide)];
  const size = exponent.toNumber() * (base.e + Math.log10(base.times(`1e${-base.e}`).toNumber()));
  if (size > MAX_EXPONENT + 1) throw new CalcError("overflow");
  if (size < -MAX_EXPONENT - 1) return ZERO;
  return near(base.pow(exponent));
}
export function root(a: Num, degree: Num): Num {
  return power(a, divide(ONE, degree));
}

export function factorial(a: Num): Num {
  if (!isWhole(a) || a.n < O || a.n > BigInt(MAX_FACTORIAL))
    throw new CalcError("factorialRange", { max: MAX_FACTORIAL });
  const product = (from: number, to: number): bigint => {
    if (from > to) return I;
    if (to - from < 8) {
      let result = BigInt(from);
      for (let i = from + 1; i <= to; i++) result *= BigInt(i);
      return result;
    }
    const middle = (from + to) >> 1;
    return product(from, middle) * product(middle + 1, to);
  };
  return exact(product(2, Number(a.n)));
}

export function exponential(a: Num): Num {
  if (isZero(a)) return ONE;
  const x = toDecimal(a, Wide);
  if (x.gt((MAX_EXPONENT + 1) * Math.LN10)) throw new CalcError("overflow");
  if (x.lt(-(MAX_EXPONENT + 1) * Math.LN10)) return ZERO;
  return near(x.exp());
}
const naturalLog = (a: Num, name: string) => {
  if (signOf(a) <= 0) throw new CalcError("outOfDomain", { text: name });
  return toDecimal(a, Wide).ln();
};
export const ln = (a: Num) => near(naturalLog(a, "ln"));
export function logarithm(a: Num, base: Num = whole(10)): Num {
  const below = naturalLog(base, "log");
  if (below.isZero()) throw new CalcError("divideByZero");
  return near(naturalLog(a, "log").div(below));
}

const FULL_TURN = { deg: 360, grad: 400 } as const;
/** The angle in radians, less than one turn when that can be done exactly. */
function radians(a: Num, angle: Angle): Base {
  if (angle === "rad") {
    const x = toDecimal(a, Wide);
    if (x.e > (isExact(a) ? 40 : 10)) throw new CalcError("angleTooLarge");
    return x;
  }
  const full = whole(FULL_TURN[angle]);
  if (!isExact(a) && a.near.e > 10) throw new CalcError("angleTooLarge");
  return toDecimal(modulo(a, full), Wide).times(WIDE_PI).times(2).div(FULL_TURN[angle]);
}
/** sin π is 0, not the 10⁻⁶⁰ that is left because π itself was rounded. */
const clean = (value: Base, x: Base) =>
  value.isZero() || value.abs().lt(x.abs().times("1e-50")) ? new Wide(0) : value;

export function sine(a: Num, angle: Angle): Num {
  const x = radians(a, angle);
  return near(clean(x.sin(), x));
}
export function cosine(a: Num, angle: Angle): Num {
  const x = radians(a, angle);
  return near(clean(x.cos(), x));
}
export function tangent(a: Num, angle: Angle): Num {
  const bottom = cosine(a, angle);
  if (isZero(bottom)) throw new CalcError("tangent");
  const x = radians(a, angle);
  return near(clean(x.sin(), x).div(x.cos()));
}

function fromRadians(x: Base, angle: Angle): Num {
  if (angle !== "rad") x = x.times(FULL_TURN[angle] / 2).div(WIDE_PI);
  return near(x);
}
function withinOne(a: Num, name: string): Base {
  const x = toDecimal(a, Wide);
  if (x.abs().gt(1)) throw new CalcError("outOfDomain", { text: name });
  return x;
}
export const arcsine = (a: Num, angle: Angle) => fromRadians(withinOne(a, "asin").asin(), angle);
export const arccosine = (a: Num, angle: Angle) => fromRadians(withinOne(a, "acos").acos(), angle);
export const arctangent = (a: Num, angle: Angle) => fromRadians(toDecimal(a, Wide).atan(), angle);

/** Near 0 these functions are x itself to more digits than we keep. */
const tiny = (x: Base) => x.e < -30;
function exponentials(a: Num): [Base, Base, Base] {
  const x = toDecimal(a, Wide);
  if (x.abs().gt((MAX_EXPONENT + 1) * Math.LN10)) throw new CalcError("overflow");
  return [x, x.exp(), x.neg().exp()];
}
export function sinh(a: Num): Num {
  const [x, up, down] = exponentials(a);
  return tiny(x) ? a : near(up.minus(down).div(2));
}
export function cosh(a: Num): Num {
  const [, up, down] = exponentials(a);
  return near(up.plus(down).div(2));
}
export function tanh(a: Num): Num {
  if (compare(absolute(a), whole(200)) > 0) return whole(signOf(a));
  const [x, up, down] = exponentials(a);
  return tiny(x) ? a : near(up.minus(down).div(up.plus(down)));
}
export function arsinh(a: Num): Num {
  const x = toDecimal(a, Wide).abs();
  if (tiny(x)) return a;
  const result = near(x.plus(x.times(x).plus(1).sqrt()).ln());
  return signOf(a) < 0 ? negate(result) : result;
}
export function arcosh(a: Num): Num {
  const x = toDecimal(a, Wide);
  if (x.lt(1)) throw new CalcError("outOfDomain", { text: "acosh" });
  return near(x.plus(x.times(x).minus(1).sqrt()).ln());
}
export function artanh(a: Num): Num {
  const x = toDecimal(a, Wide);
  if (x.abs().gte(1)) throw new CalcError("outOfDomain", { text: "atanh" });
  return tiny(x) ? a : near(x.plus(1).div(x.neg().plus(1)).ln().div(2));
}

export function greatestCommonDivisor(a: Num, b: Num): Num {
  if (!isWhole(a) || !isWhole(b)) throw new CalcError("wholeNumber", { text: "gcd" });
  return whole(gcdOf(a.n, b.n));
}
export function leastCommonMultiple(a: Num, b: Num): Num {
  if (!isWhole(a) || !isWhole(b)) throw new CalcError("wholeNumber", { text: "lcm" });
  return a.n === O || b.n === O ? ZERO : exact(abs(a.n * b.n) / gcdOf(a.n, b.n));
}

/** |a| × 10^places as a whole number, and whether digits were lost. */
export type RoundingMode = "half-up" | "half-even" | "down" | "up";
export function scaled(a: Num, places: number, mode: RoundingMode): { digits: bigint; rounded: boolean } {
  if (isExact(a)) {
    const scale = X ** BigInt(Math.abs(places));
    const top = abs(a.n) * (places > 0 ? scale : I);
    const bottom = a.d * (places < 0 ? scale : I);
    const digits = top / bottom;
    const rest = top % bottom;
    if (rest === O) return { digits, rounded: false };
    const half = rest * II - bottom;
    const up =
      mode === "up" || (mode !== "down" && (half > O || (half === O && (mode === "half-up" || digits % II === I))));
    return { digits: up ? digits + I : digits, rounded: true };
  }
  const shifted = a.near.abs().times(new Decimal(`1e${places}`));
  const modes = { "half-up": 4, "half-even": 6, down: 1, up: 0 } as const;
  return { digits: BigInt(shifted.toDecimalPlaces(0, modes[mode]).toFixed()), rounded: true };
}

/** For storing: "3", "-1/3" or "~1.41421…". */
export const numToText = (a: Num): string =>
  isExact(a) ? (a.d === I ? `${a.n}` : `${a.n}/${a.d}`) : `~${a.near.toString()}`;
export function numFromText(text: unknown): Num | null {
  if (typeof text !== "string" || text.length > 50_000) return null;
  try {
    const parts = /^(-?\d+)(?:\/(\d+))?$/.exec(text);
    if (parts) return parts[2] && !/[1-9]/.test(parts[2]) ? null : exact(BigInt(parts[1]), BigInt(parts[2] ?? 1));
    return /^~-?\d+(\.\d+)?(e[+-]\d{1,7})?$/.test(text) ? near(new Decimal(text.slice(1))) : null;
  } catch {
    return null;
  }
}
