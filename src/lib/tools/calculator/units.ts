/** Unit conversion with the defined constants, as exact fractions wherever the definition is exact. */
import { CalcError } from "./errors";
import { add, divide, multiply, ONE, parseNum, signOf, subtract, ZERO, type Num } from "./number";

export type Unit = {
  id: string;
  name: string;
  symbol: string;
  /** Base units in one of these. */
  factor: Num;
  /** Base units at zero; only temperatures have one. */
  offset: Num;
};
export type UnitCategory = { id: string; name: string; units: readonly Unit[] };

/** "45359237/100000000", "1609.344", or a product such as "0.3048*0.3048". */
function read(text: string): Num {
  return text.split("*").reduce<Num>((product, part) => {
    const [top, bottom] = part.split("/");
    return multiply(product, bottom ? divide(parseNum(top), parseNum(bottom)) : parseNum(top));
  }, ONE);
}
type Row = readonly [id: string, name: string, symbol: string, factor: string, offset?: string];
const category = (id: string, name: string, rows: readonly Row[]): UnitCategory => ({
  id, name,
  units: rows.map(([unit, title, symbol, factor, offset]) => ({
    id: unit, name: title, symbol, factor: read(factor), offset: offset ? read(offset) : ZERO,
  })),
});

const POUND = "0.45359237";
const GRAVITY = "9.80665";
/** The average Gregorian year: 365.2425 days. */
const YEAR = "31556952";

export const UNIT_CATEGORIES: readonly UnitCategory[] = [
  category("length", "Length", [
    ["mm", "Millimetre", "mm", "0.001"],
    ["cm", "Centimetre", "cm", "0.01"],
    ["m", "Metre", "m", "1"],
    ["km", "Kilometre", "km", "1000"],
    ["in", "Inch", "in", "0.0254"],
    ["ft", "Foot", "ft", "0.3048"],
    ["yd", "Yard", "yd", "0.9144"],
    ["mi", "Mile", "mi", "1609.344"],
    ["nmi", "Nautical mile", "nmi", "1852"],
    ["ly", "Light-year", "ly", "9460730472580800"],
  ]),
  category("weight", "Weight", [
    ["mg", "Milligram", "mg", "0.000001"],
    ["g", "Gram", "g", "0.001"],
    ["kg", "Kilogram", "kg", "1"],
    ["t", "Metric ton", "t", "1000"],
    ["oz", "Ounce", "oz", `${POUND}/16`],
    ["lb", "Pound", "lb", POUND],
    ["st", "Stone", "st", `${POUND}*14`],
    ["ton-us", "US ton", "ton (US)", `${POUND}*2000`],
    ["ton-uk", "Long ton", "ton (UK)", `${POUND}*2240`],
  ]),
  category("temperature", "Temperature", [
    ["c", "Celsius", "°C", "1", "273.15"],
    ["f", "Fahrenheit", "°F", "5/9", "459.67*5/9"],
    ["k", "Kelvin", "K", "1"],
    ["r", "Rankine", "°R", "5/9"],
  ]),
  category("area", "Area", [
    ["mm2", "Square millimetre", "mm²", "0.000001"],
    ["cm2", "Square centimetre", "cm²", "0.0001"],
    ["m2", "Square metre", "m²", "1"],
    ["km2", "Square kilometre", "km²", "1000000"],
    ["in2", "Square inch", "in²", "0.0254*0.0254"],
    ["ft2", "Square foot", "ft²", "0.3048*0.3048"],
    ["yd2", "Square yard", "yd²", "0.9144*0.9144"],
    ["acre", "Acre", "ac", "0.9144*0.9144*4840"],
    ["ha", "Hectare", "ha", "10000"],
    ["mi2", "Square mile", "mi²", "1609.344*1609.344"],
  ]),
  category("volume", "Capacity", [
    ["ml", "Millilitre", "ml", "0.001"],
    ["l", "Litre", "L", "1"],
    ["m3", "Cubic metre", "m³", "1000"],
    ["tsp", "US teaspoon", "tsp", "3.785411784/768"],
    ["tbsp", "US tablespoon", "tbsp", "3.785411784/256"],
    ["cup", "US cup", "cup", "3.785411784/16"],
    ["pt", "US pint", "pt", "3.785411784/8"],
    ["qt", "US quart", "qt", "3.785411784/4"],
    ["gal", "US gallon", "gal (US)", "3.785411784"],
    ["gal-uk", "UK gallon", "gal (UK)", "4.54609"],
    ["in3", "Cubic inch", "in³", "0.254*0.254*0.254"],
    ["ft3", "Cubic foot", "ft³", "3.048*3.048*3.048"],
  ]),
  category("speed", "Speed", [
    ["ms", "Metre per second", "m/s", "1"],
    ["kmh", "Kilometre per hour", "km/h", "1/3.6"],
    ["mph", "Mile per hour", "mph", "0.44704"],
    ["kn", "Knot", "kn", "1852/3600"],
    ["fts", "Foot per second", "ft/s", "0.3048"],
    // At sea level in the standard atmosphere, 15 °C.
    ["mach", "Mach", "Ma", "340.294"],
  ]),
  category("time", "Time", [
    ["ns", "Nanosecond", "ns", "0.000000001"],
    ["us", "Microsecond", "µs", "0.000001"],
    ["ms", "Millisecond", "ms", "0.001"],
    ["s", "Second", "s", "1"],
    ["min", "Minute", "min", "60"],
    ["h", "Hour", "h", "3600"],
    ["d", "Day", "d", "86400"],
    ["wk", "Week", "wk", "604800"],
    ["mo", "Month", "mo", `${YEAR}/12`],
    ["y", "Year", "yr", YEAR],
    ["dec", "Decade", "dec", `${YEAR}*10`],
    ["c", "Century", "c.", `${YEAR}*100`],
  ]),
  category("data", "Data", [
    ["bit", "Bit", "bit", "1/8"],
    ["b", "Byte", "B", "1"],
    ["kb", "Kilobyte", "KB", "1000"],
    ["mb", "Megabyte", "MB", "1000000"],
    ["gb", "Gigabyte", "GB", "1000000000"],
    ["tb", "Terabyte", "TB", "1E12"],
    ["pb", "Petabyte", "PB", "1E15"],
    ["kib", "Kibibyte", "KiB", "1024"],
    ["mib", "Mebibyte", "MiB", "1048576"],
    ["gib", "Gibibyte", "GiB", "1073741824"],
  ]),
  category("pressure", "Pressure", [
    ["pa", "Pascal", "Pa", "1"],
    ["kpa", "Kilopascal", "kPa", "1000"],
    ["bar", "Bar", "bar", "100000"],
    ["atm", "Atmosphere", "atm", "101325"],
    ["psi", "Pound per square inch", "psi", `${POUND}*${GRAVITY}/0.00064516`],
    ["mmhg", "Millimetre of mercury", "mmHg", "133.322387415"],
    ["torr", "Torr", "Torr", "101325/760"],
    ["inhg", "Inch of mercury", "inHg", "133.322387415*25.4"],
  ]),
  category("energy", "Energy", [
    ["j", "Joule", "J", "1"],
    ["kj", "Kilojoule", "kJ", "1000"],
    ["cal", "Calorie", "cal", "4.184"],
    ["kcal", "Kilocalorie", "kcal", "4184"],
    ["wh", "Watt-hour", "Wh", "3600"],
    ["kwh", "Kilowatt-hour", "kWh", "3600000"],
    ["btu", "British thermal unit", "BTU", "1055.05585262"],
    ["ev", "Electronvolt", "eV", "1.602176634E-19"],
    ["ftlb", "Foot-pound", "ft·lb", `0.3048*${POUND}*${GRAVITY}`],
  ]),
];

export function findUnit(categoryId: string, unitId: string): Unit | undefined {
  return UNIT_CATEGORIES.find(({ id }) => id === categoryId)?.units.find(({ id }) => id === unitId);
}

const isTemperature = (unit: Unit) => UNIT_CATEGORIES[2].units.includes(unit);
export function convert(value: Num, from: Unit, to: Unit): Num {
  const base = add(multiply(value, from.factor), from.offset);
  if (isTemperature(from) && signOf(base) < 0) throw new CalcError("absoluteZero");
  return divide(subtract(base, to.offset), to.factor);
}
/** `to` = `from` × factor + offset. The offset is 0 for everything but temperatures. */
export const conversionFormula = (from: Unit, to: Unit): { factor: Num; offset: Num } => ({
  factor: divide(from.factor, to.factor),
  offset: divide(subtract(from.offset, to.offset), to.factor),
});
