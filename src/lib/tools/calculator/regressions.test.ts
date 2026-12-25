/** One test for every bug of the old Calc.mini. The numbers are its lines in index.html. */
import { describe, expect, it } from "vitest";
import { addToDate, dateDifference, dateText, dayOfYear, parseDate, today, weekday, weekOfYear } from "./dates";
import { CalcError } from "./errors";
import { newScope, type Scope } from "./evaluate";
import { formatNumber } from "./format";
import { calcEngine, pressAll, press, programmerEngine, type Engine, type Key, type Keypad } from "./keypad";
import { parseNum } from "./number";
import { compilePlot } from "./plot";
import { evaluateWord, toBase, type Word } from "./programmer";
import { conversionFormula, convert, findUnit } from "./units";

const KEYS: Record<string, Key<never>> = {
  "=": { type: "equals" }, C: { type: "clear" }, CE: { type: "clearEntry" }, "⌫": { type: "backspace" },
  "±": { type: "sign" }, ".": { type: "decimal" }, "(": { type: "open" }, ")": { type: "close" },
  "%": { type: "postfix", text: "%" }, "x²": { type: "postfix", text: "²" }, "n!": { type: "postfix", text: "!" },
  "1/x": { type: "postfix", text: "⁻¹" }, "√": { type: "wrap", before: "√(" }, sin: { type: "wrap", before: "sin(" },
  "10^x": { type: "wrap", before: "(10^(", after: "))" }, NOT: { type: "wrap", before: "NOT(" },
  EXP: { type: "exponent" }, π: { type: "name", text: "π" },
};
const OPS = ["+", "-", "*", "/", "^", "mod", "yroot", "logbase", "AND", "OR", "XOR", "LSH", "RSH"];
/** "12 + 3 =" as key presses; digits are typed one by one. */
const keys = (text: string) =>
  text.split(" ").flatMap((word): Key<never>[] => {
    if (KEYS[word]) return [KEYS[word]];
    if (OPS.includes(word)) return [{ type: "operator", op: word } as Key<never>];
    return [...word].map((char) => (char === "." ? { type: "decimal" } : { type: "digit", digit: char }));
  });
const run = <V>(engine: Engine<V>, text: string, from?: Keypad<V>) => pressAll(engine, keys(text), from);
const shown = (text: string, scope: Partial<Scope> = {}) => {
  const state = run(calcEngine(newScope(scope)), text);
  return state.phase === "done" ? formatNumber(state.value!).text : (state.error?.code ?? state.text);
};
const plot = (text: string, x: number) => compilePlot(text, newScope({ angle: "rad" }))(x);
const DWORD: Word = { size: 32, signed: true };
const QWORD: Word = { size: 64, signed: true };
const word = (text: string, size: Word = DWORD, base: 2 | 8 | 10 | 16 = 10) => evaluateWord(text, base, size).toString();

describe("standard and scientific keypad (785-885, 926, 978-1105)", () => {
  it("ignored precedence: 2+3×4", () => {
    expect(shown("2 + 3 * 4 =")).toBe("14");
    expect(shown("2 * 3 + 4 * 5 =")).toBe("26");
  });
  it("lost the number in front of a parenthesis: 2×(3+4)", () => {
    expect(shown("2 * ( 3 + 4 ) =")).toBe("14");
    expect(shown("2 ( 3 + 4 ) =")).toBe("14");
    expect(shown("2 * ( 3 + ( 4 - 1 ) * 2 ) =")).toBe("18");
  });
  it("lost the power when another operator followed: 2^3+1", () => {
    expect(shown("2 ^ 3 + 1 =")).toBe("9");
    expect(shown("8 yroot 3 + 1 =")).toBe("3");
    expect(shown("8 logbase 2 + 1 =")).toBe("4");
    expect(shown("17 mod 5 + 1 =")).toBe("3");
    expect(shown("5 EXP 3 + 1 =")).toBe("5001");
  });
  it("dropped the pending operation when a function was used: 2+3 x² +1", () => {
    expect(shown("2 + 3 x² + 1 =")).toBe("12");
    expect(shown("5 + 9 √ =")).toBe("8");
    expect(shown("1 + 2 1/x =")).toBe("1.5");
    expect(shown("6 / 2 1/x =")).toBe("12");
    expect(shown("1 + 2 10^x =")).toBe("101");
    expect(shown("5 x² √ =")).toBe("5");
  });
  it("took 10% as 0.1 of nothing: 200+10%", () => {
    expect(shown("200 + 10 % =")).toBe("220");
    expect(shown("200 - 10 % =")).toBe("180");
    expect(shown("200 * 10 % =")).toBe("20");
    expect(shown("200 + 10 % =", { percent: "math" })).toBe("200.1");
  });
  it("rounded 0.1+0.2 in binary", () => {
    expect(shown("0.1 + 0.2 =")).toBe("0.3");
    expect(shown("0.1 + 0.2 - 0.3 =")).toBe("0");
    expect(shown("1 / 3 = * 3 =")).toBe("1");
  });
  it("cut off numbers of 1e15 and above", () => {
    expect(shown("1000000000000000 + 1 =")).toBe("1000000000000001");
    expect(shown("9007199254740993 + 0 =")).toBe("9007199254740993");
    expect(shown("123456789012345678 * 10 + 1 =")).toBe("1234567890123456781");
  });
  it("stayed broken after an error: 1/0 and then 1+1", () => {
    const engine = calcEngine(newScope());
    const failed = run(engine, "1 / 0 =");
    expect(failed.error?.code).toBe("divideByZero");
    expect(failed.error?.message).toBe("You can't divide by zero");
    expect(formatNumber(run(engine, "+ 1 =", failed).value!).text).toBe("1");
    expect(formatNumber(run(engine, "1 + 1 =", failed).value!).text).toBe("2");
    expect(formatNumber(run(engine, "± % 5 =", failed).value!).text).toBe("5");
    expect(press(engine, failed, { type: "backspace" }).text).toBe("1/");
  });
  it("broke on backspace after a sign change", () => {
    expect(shown("5 ± ⌫ + 1 =")).toBe("1");
    expect(shown("52 ± ⌫ + 1 =")).toBe("-4");
    expect(shown("5 ± 2 =")).toBe("-52");
  });
  it("returned the sign of the number instead of changing it", () => {
    expect(shown("5 ± =")).toBe("-5");
    expect(shown("5 ± ± =")).toBe("5");
    expect(shown("3 + 5 ± =")).toBe("-2");
    expect(shown("5 ± x² =")).toBe("25");
  });
  it("gave 1.22e-16 for sin 180 and a number for tan 90", () => {
    const value = (text: string, angle: Scope["angle"] = "deg") => {
      const state = pressAll(calcEngine(newScope({ angle })), [{ type: "paste", text }, { type: "equals" }]);
      return state.value ? formatNumber(state.value).text : state.error?.code;
    };
    expect(value("sin(180)")).toBe("0");
    expect(value("sin(30)")).toBe("0.5");
    expect(value("cos(90)")).toBe("0");
    expect(value("tan(45)")).toBe("1");
    expect(value("tan(90)")).toBe("tangent");
    expect(value("tan(270)")).toBe("tangent");
    expect(value("tan(100)", "grad")).toBe("tangent");
    expect(value("sin(π)", "rad")).toBe("0");
    expect(value("tan(π/2)", "rad")).toBe("tangent");
  });
  it("rounded factorials and their input", () => {
    expect(shown("25 n! =")).toBe("15511210043330985984000000");
    expect(shown("2.5 n! =")).toBe("factorialRange");
    expect(shown("171 n! / 170 n! =")).toBe("171");
  });
});

describe("graph (1127-1180)", () => {
  it("could not read a leading minus: -x^2", () => {
    expect(plot("-x^2", 2)).toBe(-4);
  });
  it("could not read products without a sign: 2pi", () => {
    expect(plot("2pi", 0)).toBeCloseTo(6.283185307179586, 14);
    expect(plot("2sin(x)cos(x)", 1)).toBeCloseTo(Math.sin(2), 14);
    expect(plot("x(x+1)", 3)).toBe(12);
  });
  it("ran the text as code", () => {
    const page = globalThis as { hacked?: number };
    for (const text of ["(globalThis.hacked=1,x)", "hacked=1", "constructor.constructor('return 1')()", "x;hacked=1", "`${x}`"])
      expect(() => plot(text, 1), text).toThrow(CalcError);
    expect(page.hacked).toBeUndefined();
  });
  it("still draws the ten presets", () => {
    const presets: [string, number][] = [
      ["sin(x)", Math.sin(2)], ["cos(x)", Math.cos(2)], ["x^2", 4], ["x^3", 8], ["1/x", 0.5],
      ["sqrt(x)", Math.SQRT2], ["tan(x)", Math.tan(2)], ["log(x)", Math.log10(2)], ["abs(x)", 2], ["e^x", Math.exp(2)],
    ];
    for (const [text, y] of presets) expect(plot(text, 2), text).toBeCloseTo(y, 12);
  });
});

describe("programmer (1196-1217)", () => {
  it("lost digits above 2^53", () => {
    expect(word("9007199254740993", QWORD)).toBe("9007199254740993");
    expect(word("9223372036854775807", QWORD)).toBe("9223372036854775807");
    expect(run(programmerEngine(10, QWORD), "9007199254740993 =").value).toBe(BigInt("9007199254740993"));
  });
  it("showed -5 as 5 in hex", () => {
    const value = run(programmerEngine(10, DWORD), "5 ± =").value!;
    expect(value.toString()).toBe("-5");
    expect(toBase(value, 16, DWORD)).toBe("FFFFFFFB");
    expect(toBase(value, 2, { size: 8, signed: true })).toBe("11111011");
    expect(toBase(value, 16, QWORD)).toBe("FFFFFFFFFFFFFFFB");
  });
  it("shifted by 32 as if it were 0", () => {
    expect(word("1 LSH 32", QWORD)).toBe("4294967296");
    expect(word("1 LSH 32", DWORD)).toBe("0");
    expect(word("1 LSH 31", DWORD)).toBe("-2147483648");
    expect(word("1 LSH 31", { size: 32, signed: false })).toBe("2147483648");
    expect(word("(-8) RSH 1")).toBe("-4");
  });
  it("used 32-bit AND, OR, XOR on 64-bit numbers", () => {
    expect(word("FFFFFFFF00000000 OR F", { size: 64, signed: false }, 16)).toBe("18446744069414584335");
  });
  it("accepted digits the base does not have", () => {
    const binary = run(programmerEngine(2, DWORD), "1 2 0 9 1");
    expect(binary.text).toBe("101");
    expect(run(programmerEngine(8, DWORD), "7 8 9 1").text).toBe("71");
    expect(run(programmerEngine(10, DWORD), "7 A").text).toBe("7");
    expect(() => word("12", DWORD, 2)).toThrow("“12” has a digit that does not exist in base 2");
    expect(() => word("8", DWORD, 8)).toThrow(CalcError);
  });
  it("answered 0 when dividing by zero", () => {
    expect(() => word("5/0")).toThrow("You can't divide by zero");
    expect(() => word("5 MOD 0")).toThrow("You can't divide by zero");
  });
});

describe("dates (1235-1271)", () => {
  const plus = (date: string, amount: number, unit: "days" | "months" | "years", overflow?: "clamp" | "overflow") =>
    dateText(addToDate(parseDate(date), amount, unit, overflow));

  it("moved the date to the day before, west of Greenwich", () => {
    expect(plus("2026-12-25", 0, "days")).toBe("2026-12-25");
    expect(weekday(parseDate("2026-12-25"))).toBe(5);
    // Late in the evening it is already tomorrow in UTC; early in the morning still yesterday.
    expect(dateText(today(new Date(2026, 11, 25, 23, 59)))).toBe("2026-12-25");
    expect(dateText(today(new Date(2026, 11, 25, 0, 1)))).toBe("2026-12-25");
  });
  it("turned 31 January + 1 month into March without asking", () => {
    expect(plus("2026-01-31", 1, "months")).toBe("2026-02-28");
    expect(plus("2024-01-31", 1, "months")).toBe("2024-02-29");
    expect(plus("2026-01-31", 1, "months", "overflow")).toBe("2026-03-03");
    expect(plus("2024-02-29", 1, "years")).toBe("2025-02-28");
    expect(plus("2026-03-31", -1, "months")).toBe("2026-02-28");
  });
  it("counted the day of the year from 0 and split weeks wrongly", () => {
    expect(dayOfYear(parseDate("2026-01-01"))).toBe(1);
    expect(dayOfYear(parseDate("2026-12-25"))).toBe(359);
    expect(dayOfYear(parseDate("2024-12-31"))).toBe(366);
    expect(weekOfYear(parseDate("2026-12-25"))).toEqual({ year: 2026, week: 52 });
    expect(weekOfYear(parseDate("2021-01-03"))).toEqual({ year: 2020, week: 53 });
    expect(weekOfYear(parseDate("2024-12-30"))).toEqual({ year: 2025, week: 1 });
    expect(weekOfYear(parseDate("2026-01-04"), "us")).toEqual({ year: 2026, week: 2 });
  });
  it("counted the days left over in a difference from the wrong month", () => {
    const difference = dateDifference(parseDate("2026-01-31"), parseDate("2026-03-01"));
    expect(difference.days).toBe(29);
    expect(difference.weeks).toEqual({ weeks: 4, days: 1 });
    expect(difference.calendar).toEqual({ years: 0, months: 1, days: 1 });
    expect(dateDifference(parseDate("2026-03-01"), parseDate("2026-01-31")).days).toBe(-29);
  });
});

describe("units (1513-1531 and 1273-1300)", () => {
  const to = (value: string, group: string, from: string, target: string) =>
    formatNumber(convert(parseNum(value), findUnit(group, from)!, findUnit(group, target)!)).text;
  it("used rounded constants", () => {
    expect(to("1", "weight", "lb", "kg")).toBe("0.45359237");
    expect(to("1", "weight", "lb", "oz")).toBe("16");
    expect(to("1", "area", "mi2", "acre")).toBe("640");
    expect(to("1", "area", "ft2", "m2")).toBe("0.09290304");
    expect(to("1", "volume", "gal", "cup")).toBe("16");
    expect(to("1", "volume", "ft3", "in3")).toBe("1728");
    expect(to("1", "speed", "kn", "kmh")).toBe("1.852");
    expect(to("1", "speed", "kmh", "ms")).toBe("0.2777777777777778");
    expect(to("1", "length", "ly", "m")).toBe("9460730472580800");
    expect(to("1", "energy", "ev", "j")).toBe("1.602176634E-19");
    expect(to("1", "pressure", "atm", "mmhg")).toBe("759.9998917256113");
    expect(to("1", "pressure", "atm", "torr")).toBe("760");
  });
  it("had a year that was not twelve months", () => {
    expect(to("1", "time", "y", "mo")).toBe("12");
    expect(to("1", "time", "c", "y")).toBe("100");
  });
  it("gave only one example for temperatures instead of the formula", () => {
    const { factor, offset } = conversionFormula(findUnit("temperature", "c")!, findUnit("temperature", "f")!);
    expect([formatNumber(factor).text, formatNumber(offset).text]).toEqual(["1.8", "32"]);
    expect(to("-40", "temperature", "c", "f")).toBe("-40");
    expect(to("98.6", "temperature", "f", "c")).toBe("37");
    expect(() => to("-1", "temperature", "k", "c")).toThrow("Nothing is colder than absolute zero");
  });
});
