import { isExact, scaled, toDecimal, isZero, isWhole, signOf, type Num, type RoundingMode } from "./number";

export type NumberFormat = {
  /** Most decimals to show, 0 to 15. Left out: as many as 16 digits allow. */
  decimals?: number;
  /** Keep trailing zeros up to `decimals`. */
  pad?: boolean;
  rounding?: RoundingMode;
  notation?: "auto" | "scientific" | "engineering";
  decimal?: "." | ",";
  /** What separates thousands; "" for nothing. */
  group?: string;
};
export type Formatted = {
  text: string;
  /** The text shows fewer digits than the number has. */
  rounded: boolean;
};

const DIGITS = 16;
/** Whole numbers show every digit up to this length. */
const LONGEST = 32;

export function formatNumber(value: Num, format: NumberFormat = {}): Formatted {
  const { decimals, pad = false, rounding = "half-up", notation = "auto", decimal = ".", group = "" } = format;
  const sign = signOf(value) < 0 ? "-" : "";
  const places = decimals === undefined ? undefined : Math.min(15, Math.max(0, Math.round(decimals)));
  const exponent = isZero(value) ? 0 : toDecimal(value).e;

  const plain = (kept: number) => {
    const { digits, rounded } = scaled(value, kept, rounding);
    const all = digits.toString().padStart(kept + 1, "0");
    const whole = all.slice(0, all.length - kept);
    let part = kept ? all.slice(-kept) : "";
    if (!pad || places === undefined) part = part.replace(/0+$/, "");
    const grouped = group ? whole.replace(/\B(?=(\d{3})+$)/g, group) : whole;
    const text = part ? grouped + decimal + part : grouped;
    return { text: digits || pad ? (digits ? sign : "") + text : text, rounded, isZero: !digits };
  };

  const fits = isWhole(value) ? exponent < LONGEST : exponent < 21;
  if (notation === "auto" && fits && (exponent >= -7 || places !== undefined)) {
    const result = plain(places ?? Math.max(0, DIGITS - 1 - Math.max(exponent, 0) + Math.max(0, -exponent)));
    // Two decimals would show 0.001 as 0, which it is not.
    if (!result.isZero || isZero(value)) return { text: result.text, rounded: result.rounded };
  }
  if (isZero(value)) return { text: `${plain(places ?? 0).text}E+0`, rounded: false };

  const kept = places ?? DIGITS - 1;
  let power = exponent;
  let { digits, rounded } = scaled(value, kept - power, rounding);
  // 9.99 may round up to 10.0, which is 1.00 times ten more.
  if (digits.toString().length > kept + 1) ({ digits, rounded } = scaled(value, kept - ++power, rounding));
  const shift = notation === "engineering" ? ((power % 3) + 3) % 3 : 0;
  const all = digits.toString().padEnd(shift + 1, "0");
  let part = all.slice(shift + 1);
  if (!pad) part = part.replace(/0+$/, "");
  power -= shift;
  const text = `${sign}${all.slice(0, shift + 1)}${part && decimal + part}E${power < 0 ? "-" : "+"}${Math.abs(power)}`;
  return { text, rounded };
}

/** Text the parser reads back as exactly the same number, or null when there is none of a usable length. */
export function exactText(value: Num): string | null {
  const { text, rounded } = formatNumber(value);
  return rounded ? null : text;
}

/** "1/3", or 30 digits when there is no short fraction. */
export function longText(value: Num): string {
  if (isExact(value) && `${value.n}/${value.d}`.length <= 24) return `${value.n}/${value.d}`;
  return toDecimal(value).toSignificantDigits(30).toString().toUpperCase();
}
