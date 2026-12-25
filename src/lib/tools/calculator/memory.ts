import { add, negate, ZERO, type Num } from "./number";

/** The newest value is first. M+ and M− change that one, or start with 0. */
export type Memory = readonly Num[];
const MOST = 50;

export const store = (memory: Memory, value: Num): Memory => [value, ...memory].slice(0, MOST);
export const addTo = (memory: Memory, value: Num, index = 0): Memory =>
  memory.length ? memory.map((kept, i) => (i === index ? add(kept, value) : kept)) : [add(ZERO, value)];
export const takeFrom = (memory: Memory, value: Num, index = 0): Memory => addTo(memory, negate(value), index);
export const forget = (memory: Memory, index: number): Memory => memory.filter((_, i) => i !== index);
export const recall = (memory: Memory, index = 0): Num | null => memory[index] ?? null;
