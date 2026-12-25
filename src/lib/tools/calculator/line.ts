/** The expression line with its past: what undo and redo step through. */
import type { Keypad } from "./keypad";

export type Line<V> = { now: Keypad<V>; past: readonly Keypad<V>[]; future: readonly Keypad<V>[] };
const MOST = 200;
export const newLine = <V>(now: Keypad<V>): Line<V> => ({ now, past: [], future: [] });

/** Moving the cursor is not a step; changing the text or the result is. */
export function step<V>(line: Line<V>, next: Keypad<V>): Line<V> {
  if (next === line.now) return line;
  if (next.text === line.now.text && next.phase === line.now.phase) return { ...line, now: next };
  return { now: next, past: [...line.past, line.now].slice(-MOST), future: [] };
}
export function undo<V>(line: Line<V>): Line<V> {
  const before = line.past.at(-1);
  // The last answer stays the last answer.
  return before ? { now: { ...before, ans: line.now.ans }, past: line.past.slice(0, -1), future: [line.now, ...line.future] } : line;
}
export function redo<V>(line: Line<V>): Line<V> {
  const [next, ...rest] = line.future;
  return next ? { now: { ...next, ans: line.now.ans }, past: [...line.past, line.now], future: rest } : line;
}
/** Typed, pasted or moved in the text field itself. */
export function rewriteLine<V>(line: Line<V>, text: string, start: number, end: number): Line<V> {
  const { now } = line;
  if (text === now.text) return start === now.start && end === now.end ? line : { ...line, now: { ...now, start, end } };
  return step(line, { ...now, text: text.slice(0, 2000), start, end, phase: "edit", value: null, error: null });
}
