/** Why a calculation has no answer. The texts are message keys; `detail` fills their placeholders. */
export const CALC_ERRORS = {
  empty: "Type something to calculate",
  divideByZero: "You can't divide by zero",
  unexpected: "“{text}” doesn't belong here",
  incomplete: "Something is missing at the end",
  missingValue: "A number is missing before “{text}”",
  missingOperator: "An operator is missing before “{text}”",
  badNumber: "“{text}” is not a number",
  badDigit: "“{text}” has a digit that does not exist in base {base}",
  badExponent: "A number is missing after E",
  unmatchedParen: "This closing parenthesis was never opened",
  unknownName: "“{text}” is not defined",
  unknownFunction: "There is no function called “{text}”",
  badName: "“{text}” can't be used as a name",
  argumentCount: "“{text}” does not take this many values",
  tooComplex: "This calculation is too long",
  recursive: "“{text}” uses itself, so it never ends",
  overflow: "The result is too large",
  outOfDomain: "“{text}” has no real result for this value",
  tangent: "The tangent does not exist at this angle",
  angleTooLarge: "This angle is too large to be exact",
  evenRoot: "A negative number has no real root of this kind",
  wholeNumber: "“{text}” only works with whole numbers",
  factorialRange: "Factorials work for whole numbers from 0 to {max}",
  notExact: "These numbers are too large to give an exact result",
  tooBigForSize: "“{text}” does not fit in {bits} bits",
  negativeShift: "You can't shift by a negative number",
  badDate: "This date does not exist",
  dateRange: "Dates must be between the years 1 and 9999",
  absoluteZero: "Nothing is colder than absolute zero",
} as const;

export type CalcErrorCode = keyof typeof CALC_ERRORS;

export class CalcError extends Error {
  constructor(
    readonly code: CalcErrorCode,
    readonly detail: Record<string, string | number> = {},
    /** Where in the expression, when it is one place. */
    readonly at?: number,
  ) {
    super(CALC_ERRORS[code].replace(/\{(\w+)\}/g, (all, name: string) => String(detail[name] ?? all)));
    this.name = "CalcError";
  }
}

export type Outcome<T> = { ok: true; value: T } | { ok: false; error: CalcError };
/** Runs a calculation and hands back its error instead of throwing it. */
export function attempt<T>(run: () => T): Outcome<T> {
  try {
    return { ok: true, value: run() };
  } catch (error) {
    if (error instanceof CalcError) return { ok: false, error };
    throw error;
  }
}
