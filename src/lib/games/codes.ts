// Joining codes: six characters, no look-alikes (0/O, 1/I/L). A code is an
// identifier, never a credential — the server always checks family
// membership and looks codes up within the caller's family only.
// Must stay in sync with the `quiz_sessions_code_format` CHECK constraint.

import { secureRandomInt } from "@/lib/games/random";

export const JOIN_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const JOIN_CODE_LENGTH = 6;
const CODE_PATTERN = /^[2-9A-HJKMNP-Z]{6}$/;

export function generateJoinCode(
  randomInt: (maxExclusive: number) => number = secureRandomInt,
): string {
  let code = "";
  for (let i = 0; i < JOIN_CODE_LENGTH; i++)
    code += JOIN_CODE_ALPHABET[randomInt(JOIN_CODE_ALPHABET.length)];
  return code;
}

/** Uppercases and removes spaces/dashes. Does not guess look-alike characters. */
export function normalizeJoinCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, "");
}

export function isValidJoinCode(code: string): boolean {
  return CODE_PATTERN.test(code);
}

/** Keeps only characters a code can contain (for segmented inputs). */
export function sanitizeJoinCodeInput(input: string): string {
  return [...normalizeJoinCode(input)]
    .filter((ch) => JOIN_CODE_ALPHABET.includes(ch))
    .join("")
    .slice(0, JOIN_CODE_LENGTH);
}

/** Display form, e.g. "7KQ 9MP". */
export function formatJoinCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}
