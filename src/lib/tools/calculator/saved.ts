/** What the calculator keeps in records, read with care: a file or a newer version may have written it. */
import type { RecordData } from "@/lib/tools/records";
import type { Scope, UserFunction } from "./evaluate";
import { isReserved } from "./evaluate";
import { numFromText, numToText, type Num } from "./number";

export type Entry = {
  id: string;
  text: string;
  /** As it was shown, without thousands separators and with a decimal point. */
  result: string;
  /** Exact, when it is short enough to keep. */
  value: string | null;
  mode: string;
  at: number;
  pinned: boolean;
  name: string;
  note: string;
  tags: string[];
};
const words = (value: unknown, most: number) => (typeof value === "string" ? value.slice(0, most) : "");
export const LIMITS = { text: 2000, value: 1000, name: 80, note: 2000, tag: 40, tags: 20 } as const;

export function readEntry(id: string, data: RecordData): Entry | null {
  const text = words(data.text, LIMITS.text);
  const result = words(data.result, LIMITS.value);
  if (!text || !result) return null;
  return {
    id, text, result,
    value: typeof data.value === "string" ? data.value : null,
    mode: words(data.mode, 20) || "standard",
    at: typeof data.at === "number" && Number.isFinite(data.at) ? data.at : 0,
    pinned: data.pinned === true,
    name: words(data.name, LIMITS.name),
    note: words(data.note, LIMITS.note),
    tags: Array.isArray(data.tags) ? data.tags.filter((tag): tag is string => typeof tag === "string").slice(0, LIMITS.tags).map((tag) => tag.slice(0, LIMITS.tag)) : [],
  };
}
export const keepValue = (text: string) => (text.length <= LIMITS.value ? text : null);

const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
/** Every word has to appear somewhere; "#tax" only looks at tags. */
export function searchEntries(entries: readonly Entry[], query: string, shown: (text: string) => string = (text) => text): Entry[] {
  const wanted = fold(query).split(/\s+/).filter(Boolean);
  if (!wanted.length) return [...entries];
  return entries.filter((entry) => {
    const tags = entry.tags.map(fold);
    const all = fold([entry.text, shown(entry.text), entry.result, shown(entry.result), entry.name, entry.note, ...entry.tags].join(" "));
    return wanted.every((word) => (word.startsWith("#") ? tags.some((tag) => tag.startsWith(word.slice(1))) : all.includes(word)));
  });
}
/** Pinned first, then the newest. */
export const sortEntries = (entries: readonly Entry[]) => [...entries].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at);
/** What the limit and the age let go of. Pinned entries always stay. */
export function outdated(entries: readonly Entry[], limit: number, days: number | null, now: number): string[] {
  const loose = entries.filter((entry) => !entry.pinned).sort((a, b) => b.at - a.at);
  return loose.filter((entry, index) => index >= limit || (days !== null && entry.at < now - days * 86_400_000)).map((entry) => entry.id);
}

/** Text that a spreadsheet would run as a formula gets an apostrophe in front. */
export function toCsv(entries: readonly Entry[], heads: readonly string[]): string {
  const cell = (text: string) => {
    const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?(E[+-]\d+)?$/.test(text) ? `'${text}` : text;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = entries.map((entry) => [new Date(entry.at).toISOString(), entry.text, entry.result, entry.name, entry.note, entry.tags.join(" "), entry.pinned ? "1" : ""]);
  return "\uFEFF" + [heads, ...lines].map((line) => line.map(cell).join(",")).join("\r\n") + "\r\n";
}

export type Definition =
  | { id: string; type: "variable"; name: string; value: Num }
  | ({ id: string; type: "function"; name: string } & UserFunction);
const NAME = /^[\p{L}_][\p{L}\p{M}\p{N}_]{0,39}$/u;
export function readDefinition(id: string, data: RecordData): Definition | null {
  if (typeof data.name !== "string" || !NAME.test(data.name) || isReserved(data.name)) return null;
  if (Array.isArray(data.params)) {
    const params = data.params.filter((param): param is string => typeof param === "string" && NAME.test(param));
    if (typeof data.text !== "string" || params.length !== data.params.length) return null;
    return { id, type: "function", name: data.name, params, text: data.text.slice(0, LIMITS.text) };
  }
  const value = numFromText(data.value);
  return value ? { id, type: "variable", name: data.name, value } : null;
}
export function scopeOf(definitions: readonly Definition[]): Pick<Scope, "variables" | "functions"> {
  return {
    variables: new Map(definitions.flatMap((item) => (item.type === "variable" ? [[item.name, item.value] as const] : []))),
    functions: new Map(definitions.flatMap((item) => (item.type === "function" ? [[item.name, item] as const] : []))),
  };
}

export const readMemory = (data: RecordData | undefined): Num[] =>
  (Array.isArray(data?.values) ? data.values : []).flatMap((text) => numFromText(text) ?? []);
export function writeMemory(memory: readonly Num[]): RecordData {
  let room = 50_000;
  return { values: memory.map(numToText).filter((text) => (room -= text.length + 3) > 0) };
}
