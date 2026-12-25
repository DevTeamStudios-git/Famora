import { describe, expect, it } from "vitest";
import { attempt, CALC_ERRORS } from "./errors";
import { calculate, evaluate, newScope, type Scope } from "./evaluate";
import { exactText, formatNumber, type NumberFormat } from "./format";
import { FUNCTIONS } from "./functions";
import { cleanPaste, readExpression, showExpression } from "./input";
import { calcEngine, newKeypad, press, pressAll, programmerEngine, type Key } from "./keypad";
import { addTo, forget, recall, store, takeFrom } from "./memory";
import { compare, fraction, fromNumber, numFromText, numToText, parseNum, toNumber, whole, type Num } from "./number";
import { compilePlot } from "./plot";
import { evaluateWord, groupDigits, rewrite, wrap } from "./programmer";
import { addToDate, dateDifference, dateText, dayNumber, fromDayNumber, parseDate, weekday, weekOfYear } from "./dates";
import { convert, UNIT_CATEGORIES } from "./units";

const solve = (text: string, scope: Partial<Scope> = {}, format?: NumberFormat) => {
  const result = attempt(() => evaluate(text, newScope(scope)));
  return result.ok ? formatNumber(result.value, format).text : result.error.code;
};
const table = (rows: Record<string, string>, scope: Partial<Scope> = {}) => {
  for (const [text, expected] of Object.entries(rows)) expect(solve(text, scope), text).toBe(expected);
};
/** Repeatable pseudo-random numbers. */
function sequence(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

describe("parser", () => {
  it("follows the usual order of operations", () => {
    table({
      "2+3*4": "14", "(2+3)*4": "20", "2^3^2": "512", "-2^2": "-4", "(-2)^2": "4", "2^-1": "0.5", "10-4-3": "3",
      "100/10/2": "5", "2*-3": "-6", "2--3": "5", "3!": "6", "2^3!": "64", "-3!": "-6", "5²+1": "26", "2⁻¹": "0.5",
      "17 mod 5": "2", "-7 mod 3": "2", "8 yroot 3": "2", "32 logbase 2": "5", "((((1))))": "1",
    });
  });
  it("multiplies without a sign", () => {
    table({ "2(3+4)": "14", "(1+2)(3+4)": "21", "(3)2": "6", "2√9": "6", "√9+16": "19", "√(9+16)": "5", "1/2(4)": "2", "50%(200)": "100" });
    table({ "2π": "6.283185307179586", "2pi": "6.283185307179586", "πe": "8.539734222673567", "sin 30": "0.5", "sin30": "0.5", "Sin(30)": "0.5", "2 sin 30 cos 60": "0.5" });
  });
  it("reads numbers, exponents and Euler's number", () => {
    table({ ".5+5.": "5.5", "2E3": "2000", "2e3": "2000", "2E-3": "0.002", "2e": "5.43656365691809", "1E3+1": "1001" });
  });
  it("closes what is still open at the end", () => table({ "2*(3+4": "14", "√(9": "3" }));
  it("names what is wrong", () => {
    table({
      "": "empty", "  ": "empty", "2+": "incomplete", "*2": "missingValue", "2+*3": "missingValue", "()": "missingValue",
      "2 3": "missingOperator", "10%3": "missingOperator", "1.2.3": "badNumber", ".": "badNumber", "2E": "badExponent",
      "2)": "unmatchedParen", "foo": "unknownName", "foo(2)": "unknownName", "2#3": "unexpected", "sin()": "argumentCount",
      "sin(1,2)": "argumentCount", "1,2": "unexpected", "√(0-1)": "evenRoot", "ln(0)": "outOfDomain", "asin(2)": "outOfDomain",
      "9^9^9^9": "overflow", "0^(0-1)": "divideByZero", "5 mod 0": "divideByZero", "1=2": "unexpected",
    });
  });
  it("survives nonsense without hanging or crashing", () => {
    const random = sequence(7);
    const pieces = ["1", "2.5", "+", "-", "*", "/", "^", "(", ")", "!", "%", "sin", "√", "π", "e", ",", " ", "E", ".", "ans", "²", "9999", "=", "x", "mod "];
    for (let i = 0; i < 4000; i++) {
      const text = Array.from({ length: 1 + Math.floor(random() * 9) }, () => pieces[Math.floor(random() * pieces.length)]).join("");
      const result = attempt(() => calculate(text, newScope()));
      if (!result.ok) expect(CALC_ERRORS).toHaveProperty(result.error.code);
    }
    expect(solve("(".repeat(1500) + "1")).toBe("tooComplex");
    expect(solve("-".repeat(1500) + "1")).toBe("tooComplex");
    expect(solve("1" + "+1".repeat(999))).toBe("1000");
    expect(solve("1+".repeat(1500))).toBe("tooComplex");
  });
});

describe("exact arithmetic", () => {
  it("keeps fractions, powers and roots exact", () => {
    table({
      "1/3*3": "1", "1/3+1/3+1/3-1": "0", "0.1*3": "0.3", "1.1*1.1": "1.21", "√2*√2": "2", "√2*√2-2": "0", "√8/√2": "2", "√(4/9)*9": "6",
      "8^(1/3)": "2", "27^(2/3)": "9", "(-8)^(1/3)": "-2", "cbrt(-27)": "-3", "(-4)^0.5": "evenRoot", "root(32,5)": "2",
      "2^100": "1267650600228229401496703205376", "2^0.5-√2": "0", "√2+√3-√3-√2": "0", "10^30+1-10^30": "1", "0^0": "1",
      "log(1000)": "3", "log2(1024)": "10", "log(8,2)": "3", "ln(e^5)": "5", "exp(1)-e": "0", "1000 logbase 10": "3",
      "floor(√2*√2)": "2", "floor(-2.5)": "-3", "ceil(-2.5)": "-2", "round(2.5)": "3", "round(-2.5)": "-3", "round(2.345,2)": "2.35",
      "sign(-3)": "-1", "abs(-3)": "3", "gcd(12,18)": "6", "lcm(4,6)": "12", "min(3,1,2)": "1", "max(3,1,2)": "3",
      "100!/99!": "100", "3000!/2999!": "3000", "20000!": "factorialRange", "5000 mod 7": "2", "2^1000 mod 7": "2",
    });
  });
  it("is clean at the angles people use", () => {
    table({ "sin(0)": "0", "sin(180)": "0", "sin(-30)": "-0.5", "sin(360000000030)": "0.5", "cos(60)": "0.5", "cos(270)": "0", "sin(60)^2": "0.75", "tan(135)": "-1", "asin(0.5)": "30", "acos(0)": "90", "atan(1)": "45", "sin(45)^2+cos(45)^2": "1" });
    table({ "sin(π)": "0", "cos(π/2)": "0", "sin(π/6)": "0.5", "cos(2π)": "1", "tan(π/4)": "1", "sin(1000000π)": "0", "asin(1)-π/2": "0", "tan(3π/2)": "tangent", "sin(1E50)": "angleTooLarge" }, { angle: "rad" });
    table({ "sin(200)": "0", "sin(100)": "1", "tan(50)": "1", "atan(1)": "50" }, { angle: "grad" });
  });
  it("matches 30 digits computed elsewhere", () => {
    // Published values of √2, π, e, ln 2, sin 1 and tanh 1.
    const known: Record<string, string> = {
      "√2": "1.414213562373095048801688724209", "π": "3.141592653589793238462643383279", "e": "2.718281828459045235360287471352",
      "ln(2)": "0.693147180559945309417232121458", "sin(1)": "0.841470984807896506652502321630", "tanh(1)": "0.761594155955764888119458282604",
    };
    for (const [text, digits] of Object.entries(known))
      expect(numToText(evaluate(text, newScope({ angle: "rad" }))).slice(1, digits.length + 1), text).toBe(digits);
  });
  it("agrees with the built-in maths for every function", () => {
    const random = sequence(3);
    const domains: Record<string, [number, number]> = { asin: [-1, 1], acos: [-1, 1], atanh: [-0.99, 0.99], acosh: [1, 50], ln: [0, 50], log: [0, 50], log2: [0, 50], sqrt: [0, 50] };
    for (const name of ["sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "ln", "log", "log2", "exp", "sqrt", "cbrt", "abs", "floor", "ceil"]) {
      const [low, high] = domains[name] ?? [-15, 15];
      for (let i = 0; i < 8; i++) {
        const x = low + random() * (high - low);
        for (const angle of /^a?(sin|cos|tan)$/.test(name) ? (["rad", "deg", "grad"] as const) : (["rad"] as const)) {
          const context = { angle, random };
          const exact = toNumber(FUNCTIONS.get(name)!.exact([fromNumber(x)], context));
          const fast = FUNCTIONS.get(name)!.fast([x], context);
          expect(Math.abs(exact - fast), `${name}(${x})`).toBeLessThanOrEqual(1e-12 * Math.max(1, Math.abs(fast)));
        }
      }
    }
  });
  it("obeys the laws of arithmetic on random fractions", () => {
    const random = sequence(11);
    const pick = () => fraction(Math.floor(random() * 2e6) - 1e6, 1 + Math.floor(random() * 999));
    for (let i = 0; i < 200; i++) {
      const [a, b, c] = [pick(), pick(), pick()].map(numToText);
      expect(solve(`((${a})+(${b}))*(${c})-(${a})*(${c})-(${b})*(${c})`)).toBe("0");
    }
  });
  it("stays quick on huge input", () => {
    const start = performance.now();
    for (const text of ["10000!", "9^9^9", "2^130000", "1.0000001^1E9", "(1/3)^5000", "√(10^20000+1)", "sinh(100000)", "1E999999*1E-999999"]) solve(text);
    expect(performance.now() - start).toBeLessThan(2000);
  });
  it("stores a number and gets the same one back", () => {
    for (const text of ["1/3", "-7", "√2", "π*1E500", "10^40", "0-√5"]) {
      const value = evaluate(text, newScope());
      expect(numToText(numFromText(numToText(value))!)).toBe(numToText(value));
    }
    for (const bad of ["", "1/0", "1/00", "x", "~", "~1e99999999", 5, null, "1".repeat(60_000)]) expect(numFromText(bad)).toBeNull();
  });
});

describe("percent, variables and functions", () => {
  it("applies percent as chosen", () => {
    table({ "200+10%": "220", "200-10%": "180", "100+10%+5%": "115.5", "200+(10%)": "200.1", "200+10%*2": "200.2", "50*10%": "5", "50/10%": "500", "10%": "0.1" });
    table({ "200+10%": "200.1" }, { percent: "math" });
  });
  it("defines and uses variables and functions", () => {
    const five = calculate("a = 5", newScope());
    expect(five).toMatchObject({ type: "variable", name: "a" });
    const tva = calculate("tva(x) = x*1.2", newScope());
    expect(tva).toEqual({ type: "function", name: "tva", params: ["x"], text: "x*1.2" });
    const scope = {
      ans: whole(7), variables: new Map([["a", whole(5)], ["taux_é", parseNum("0.2")]]),
      functions: new Map([["tva", { params: ["x"], text: "x*1.2" }], ["f", { params: ["x", "y"], text: "tva(x)+a*y" }], ["r", { params: ["x"], text: "s(x)" }], ["s", { params: ["x"], text: "r(x)" }]]),
    };
    table({ "tva(100)": "120", "2a": "10", "ans+a": "12", "taux_é*10": "2", "f(10,2)": "22", "tva(tva(100))": "144", "tva()": "argumentCount", "r(1)": "recursive" }, scope);
  });
  it("refuses names that are taken, unknown or circular", () => {
    const code = (text: string) => {
      const result = attempt(() => calculate(text, newScope()));
      return result.ok ? result.value.type : result.error.code;
    };
    expect(["pi=3", "sin(x)=x", "2a=3", "ans=1", "f(x,x)=x", "f(x)=y", "f(x)=f(x)+1", "a=", "1+2="].map(code)).toEqual([
      "badName", "badName", "badName", "badName", "badName", "unknownName", "recursive", "unknownName", "value",
    ]);
  });
});

describe("number format", () => {
  const show = (text: string, format?: NumberFormat) => formatNumber(evaluate(text, newScope()), format).text;
  it("shows as much as is certain", () => {
    expect(show("1/3")).toBe("0.3333333333333333");
    expect(show("2/3")).toBe("0.6666666666666667");
    expect(show("1/3000000")).toBe("0.0000003333333333333333");
    expect(show("1/30000000")).toBe("3.333333333333333E-8");
    expect(show("1E-8")).toBe("1E-8");
    expect(show("10^31")).toBe("1" + "0".repeat(31));
    expect(show("10^32")).toBe("1E+32");
    expect(show("123456789012345678.5")).toBe("123456789012345679");
    expect(formatNumber(fraction(1, 3)).rounded).toBe(true);
    expect(formatNumber(fraction(1, 4)).rounded).toBe(false);
  });
  it("follows the settings", () => {
    expect(show("1234567.891", { group: " ", decimal: "," })).toBe("1 234 567,891");
    expect(show("2/3", { decimals: 2 })).toBe("0.67");
    expect(show("2.5", { decimals: 2, pad: true })).toBe("2.50");
    expect(show("0-2/3", { decimals: 0 })).toBe("-1");
    expect(show("1/1000", { decimals: 2 })).toBe("1E-3");
    expect(["half-up", "half-even", "down", "up"].map((rounding) => show("0.125", { decimals: 2, rounding } as NumberFormat))).toEqual(["0.13", "0.12", "0.12", "0.13"]);
    expect(show("1.005", { decimals: 2 })).toBe("1.01");
    expect(show("1234567", { notation: "scientific", decimals: 3 })).toBe("1.235E+6");
    expect(show("12345678", { notation: "engineering" })).toBe("12.345678E+6");
    expect(show("0.00012", { notation: "engineering" })).toBe("120E-6");
    expect(show("999.99", { notation: "scientific", decimals: 1 })).toBe("1E+3");
    expect(show("999999", { notation: "engineering", decimals: 2 })).toBe("1E+6");
    expect(show("0", { notation: "scientific" })).toBe("0E+0");
  });
  it("writes text that reads back as the same number, or none", () => {
    const random = sequence(5);
    for (let i = 0; i < 500; i++) {
      const value: Num = fraction(Math.floor((random() - 0.5) * 1e15), [1, 8, 1000, 7, 1e9][i % 5]);
      const text = exactText(value);
      if (text !== null) expect(compare(evaluate(text, newScope()), value)).toBe(0);
    }
    expect(exactText(fraction(1, 7))).toBeNull();
  });
});

describe("typed and pasted text", () => {
  it("shows a decimal comma without moving the cursor", () => {
    expect(showExpression("max(1.5,2)*3-1", ",")).toBe("max(1,5;2)×3−1");
    expect(readExpression("max(1,5;2)×3−1", ",")).toBe("max(1.5,2)*3-1");
  });
  it("understands pasted numbers from anywhere", () => {
    const rows: [string, "." | ",", string][] = [
      ["$1,234.50", ".", "1234.50"], ["1.234,50 €", ",", "1234.50"], ["1 234,50", ",", "1234.50"], ["1\u202f234\u202f567", ".", "1234567"],
      ["1'234.5", ".", "1234.5"], ["1,234", ".", "1234"], ["1,234", ",", "1.234"], ["1.234", ",", "1234"], ["1.234", ".", "1.234"], ["1,5", ".", "1.5"],
      ["0,123", ".", "0.123"], ["max(1,234)", ".", "max(1,234)"], ["12 × 3 =", ".", "12 * 3"], ["1–2", ".", "1-2"], ["1,234,567.89+1", ".", "1234567.89+1"],
      ["5\n+\n5", ".", "5 + 5"], ["<img src=x onerror=1>", ".", "<img src=x onerror=1>"],
    ];
    for (const [text, decimal, expected] of rows) expect(cleanPaste(text, decimal), text).toBe(expected);
  });
});

describe("keypad", () => {
  const engine = calcEngine(newScope());
  const digits = (text: string): Key[] => [...text].map((digit) => ({ type: "digit", digit }));
  const op = (name: string) => ({ type: "operator", op: name }) as Key;
  const text = (...list: Key[]) => pressAll(engine, list).text;

  it("replaces an operator pressed by mistake, and lets − start a negative number", () => {
    expect(text(...digits("5"), op("+"), op("*"))).toBe("5*");
    expect(text(...digits("5"), op("*"), op("-"), ...digits("2"))).toBe("5*-2");
    expect(text(...digits("5"), op("*"), op("-"), op("+"))).toBe("5+");
    expect(text(...digits("5"), op("mod"), op("+"))).toBe("5+");
    expect(text(op("*"))).toBe("0*");
    expect(text({ type: "open" }, op("*"))).toBe("(");
  });
  it("types numbers sensibly", () => {
    expect(text(...digits("007"))).toBe("7");
    expect(text({ type: "decimal" }, ...digits("5"), { type: "decimal" }, ...digits("1"))).toBe("0.51");
    expect(text(...digits("5"), { type: "exponent" }, op("-"), ...digits("3"))).toBe("5E-3");
    expect(text(...digits("5"), { type: "exponent" }, op("+"))).toBe("5+");
    expect(text(...digits("5"), { type: "exponent" }, { type: "name", text: "π" })).toBe("5*π");
    expect(text(...digits("5"), { type: "exponent" }, { type: "sign" }, op("mod"))).toBe("(-5) mod ");
    expect(text(...digits("5"), { type: "exponent" }, { type: "wrap", before: "√(" })).toBe("√(5)");
    expect(text(...digits("2"), { type: "name", text: "π" }, ...digits("3"))).toBe("2*π*3");
    expect(text({ type: "close" })).toBe("");
  });
  it("goes on with an exact result, not with the rounded text", () => {
    const third = pressAll(engine, [...digits("1"), op("/"), ...digits("3"), { type: "equals" }, op("*")]);
    expect(third.text).toBe("ans*");
    const five = pressAll(engine, [...digits("2"), op("-"), ...digits("7"), { type: "equals" }, { type: "postfix", text: "²" }, { type: "equals" }]);
    expect(formatNumber(five.value!).text).toBe("25");
    expect(pressAll(engine, digits("8"), five).text).toBe("8");
  });
  it("edits in the middle and over a selection", () => {
    const state = { ...newKeypad(engine), text: "12+34", start: 1, end: 1 };
    expect(press(engine, state, { type: "digit", digit: "9" })).toMatchObject({ text: "192+34", start: 2 });
    expect(press(engine, { ...state, end: 4 }, { type: "digit", digit: "9" }).text).toBe("194");
    expect(press(engine, { ...state, end: 4 }, { type: "backspace" })).toMatchObject({ text: "14", start: 1, end: 1 });
    expect(press(engine, { ...state, start: 2, end: 2 }, { type: "wrap", before: "√(" }).text).toBe("√(12)+34");
  });
  it("deletes a function or a word as one piece", () => {
    const after = (start: string) => press(engine, { ...newKeypad(engine), text: start, start: start.length, end: start.length }, { type: "backspace" }).text;
    expect(["5+sin(", "8 mod ", "2*ans", "√(", "12", "5²", "", "π"].map(after)).toEqual(["5+", "8", "2*", "", "1", "5", "", ""]);
  });
  it("clears the last entry only", () => {
    expect(text(...digits("5"), op("+"), ...digits("34"), { type: "clearEntry" }, ...digits("2"))).toBe("5+2");
  });
  it("recalls memory in place of a number being typed", () => {
    const memory = takeFrom(addTo(store([], whole(5)), whole(3)), whole(1));
    expect(numToText(recall(memory)!)).toBe("7");
    expect(forget(memory, 0)).toEqual([]);
    expect(recall([])).toBeNull();
    expect(text(...digits("5"), op("+"), ...digits("9"), { type: "recall", value: recall(memory)! })).toBe("5+7");
    expect(text({ type: "recall", value: whole(-7) }, { type: "postfix", text: "²" })).toBe("(-7)²");
  });
  it("runs the programmer keypad on the same rules", () => {
    const hex = programmerEngine(16, { size: 16, signed: true });
    const list: Key<bigint>[] = [{ type: "digit", digit: "F" }, { type: "digit", digit: "F" }, { type: "operator", op: "AND" }, { type: "digit", digit: "A" }];
    expect(pressAll(hex, list).text).toBe("FF AND A");
    expect(pressAll(hex, [...list, { type: "equals" }]).value).toBe(BigInt(10));
    expect(pressAll(hex, [...list, { type: "backspace" }, { type: "backspace" }]).text).toBe("FF");
    expect(pressAll(hex, [...list, { type: "wrap", before: "NOT(" }]).text).toBe("FF AND NOT(A)");
    expect(pressAll(hex, "FFFFF".split("").map((digit) => ({ type: "digit", digit }))).text).toBe("FFFF");
  });
});

describe("programmer maths", () => {
  it("uses the order of operations of programming languages", () => {
    const run = (text: string, base: 10 | 16 = 10) => evaluateWord(text, base, { size: 32, signed: true }).toString();
    expect(run("1 OR 2 AND 2")).toBe("3");
    expect(run("1+2 LSH 3")).toBe("24");
    expect(run("NOT 0")).toBe("-1");
    expect(run("6 & 3 | 8 ^ 1")).toBe("11");
    expect(run("-7 MOD 3")).toBe("-1");
    expect(run("ADD+1", 16)).toBe("2782");
    expect(run("-2147483648")).toBe("-2147483648");
    expect(() => run("2147483648")).toThrow("does not fit in 32 bits");
    expect(() => run("1 LSH -1")).toThrow("negative number");
  });
  it("matches 32-bit integers for random input", () => {
    const random = sequence(9);
    const int = () => Math.floor(random() * 4294967296) | 0;
    const word = { size: 32, signed: true } as const;
    for (let i = 0; i < 300; i++) {
      const [a, b, s] = [int(), int(), Math.floor(random() * 32)];
      const run = (op: string, right = b) => Number(evaluateWord(`(${a}) ${op} (${right})`, 10, word));
      expect([run("+"), run("-"), run("*"), run("AND"), run("OR"), run("XOR"), run("LSH", s), run("RSH", s)]).toEqual([
        (a + b) | 0, (a - b) | 0, Math.imul(a, b), a & b, a | b, a ^ b, a << s, a >> s,
      ]);
    }
  });
  it("changes base and size", () => {
    const word = { size: 8, signed: true } as const;
    expect(rewrite("FF AND A", 16, 2, word)).toBe("11111111 AND 1010");
    expect(rewrite("FF+1", 16, 10, word)).toBe("(-1)+1");
    expect(wrap(BigInt(300), word).toString()).toBe("44");
    expect(groupDigits("11111011", 2)).toBe("1111 1011");
    expect(groupDigits("1234567", 10, ",")).toBe("1,234,567");
  });
});

describe("dates", () => {
  it("agrees with the JavaScript calendar on every day of 1899-2101", () => {
    const first = dayNumber(parseDate("1899-01-01"));
    const start = Date.UTC(1899, 0, 1);
    for (let i = 0; i < 74_000; i++) {
      const date = fromDayNumber(first + i);
      const other = new Date(start + i * 86_400_000);
      if (dateText(date) !== other.toISOString().slice(0, 10) || weekday(date) % 7 !== other.getUTCDay()) expect.fail(dateText(date));
      if (dayNumber(date) !== first + i) expect.fail(dateText(date));
    }
  });
  it("gives a difference that leads back to the later date", () => {
    const random = sequence(13);
    for (let i = 0; i < 500; i++) {
      const [a, b] = [700_000, 700_000].map((day) => fromDayNumber(day + Math.floor(random() * 40_000)));
      const [first, last] = dayNumber(a) < dayNumber(b) ? [a, b] : [b, a];
      const { calendar } = dateDifference(a, b);
      const months = addToDate(first, calendar.years * 12 + calendar.months, "months");
      expect(dateText(addToDate(months, calendar.days, "days"))).toBe(dateText(last));
      expect(calendar.days).toBeGreaterThanOrEqual(0);
    }
  });
  it("refuses dates that do not exist", () => {
    for (const text of ["2026-02-29", "2026-13-01", "2026-00-10", "0000-01-01", "26-1-1", ""]) expect(attempt(() => parseDate(text)).ok, text).toBe(false);
    expect(attempt(() => addToDate(parseDate("9999-12-31"), 1, "days")).ok).toBe(false);
    expect(weekOfYear(parseDate("0001-01-01")).week).toBe(1);
  });
});

describe("units", () => {
  it("has the ten categories and comes back unchanged from every unit", () => {
    expect(UNIT_CATEGORIES).toHaveLength(10);
    for (const { units } of UNIT_CATEGORIES) {
      expect(new Set(units.map((unit) => unit.id)).size).toBe(units.length);
      for (const from of units) for (const to of units) expect(compare(convert(convert(whole(300), from, to), to, from), whole(300)), `${from.id} ${to.id}`).toBe(0);
    }
  });
});

describe("graphs", () => {
  it("draws what the calculator calculates", () => {
    const scope = newScope({ angle: "rad", variables: new Map([["a", whole(3)]]), functions: new Map([["f", { params: ["t"], text: "t^2+a" }]]) });
    for (const text of ["x^2-3x+1", "-x^2", "f(x)", "f(2x)+x", "a*sin(x)/x", "x^(1/3)", "e^-x", "2^x mod 3", "√(x+20)", "|x|".replace(/\|x\|/, "abs(x)"), "x*10%", "x+10%", "log(x+20,2)", "xsin(x)"])
      for (const x of [-7.5, -1, 0.5, 2, 9])
        expect(compilePlot(text, scope)(x), `${text} at ${x}`).toBeCloseTo(toNumber(evaluate(text, { ...scope, variables: new Map([...scope.variables, ["x", fromNumber(x)]]) })), 9);
  });
  it("leaves gaps instead of failing, and reads y = …", () => {
    const plot = (text: string) => compilePlot(text, newScope({ angle: "rad" }));
    expect(plot("√x")(-1)).toBeNaN();
    expect(plot("1/0+x")(1)).toBeNaN();
    expect(plot("y = x+1")(1)).toBe(2);
    expect(plot("f(x)=x^2")(3)).toBe(9);
    expect(() => plot("x+")).toThrow("Something is missing at the end");
    expect(() => plot("x+b")).toThrow("not defined");
  });
});
