/**
 * Joins two edits of one note that both grew from the same earlier text.
 *
 * Works block by block, and inside lists, quotes and lines where it can. What
 * either side wrote is always in the result: when both changed the same words,
 * both versions stay, one after the other, and `conflicts` counts them so the
 * member can be told. No browser or server code: both sides use it.
 */
import type { NoteNode } from "@/lib/notebook";

export type Merged<T> = { value: T; conflicts: number };

/** The same text for equal JSON; Postgres gives keys back in another order. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (!value || typeof value !== "object") return JSON.stringify(value) ?? "null";
  const entries = Object.entries(value).filter(([, item]) => item !== undefined);
  return `{${entries.sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
}
export const sameValue = (a: unknown, b: unknown) => a === b || canonical(a) === canonical(b);

/** The side that changed; `local` when both did. */
export function pick<T>(base: T, local: T, remote: T): T {
  return sameValue(local, base) ? remote : local;
}

/** `items` took the place of base[start..end). */
type Hunk<T> = { start: number; end: number; items: T[] };

const TABLE = 4_000_000;
function diff<T>(base: T[], next: T[], baseKeys: string[], keys: string[]): Hunk<T>[] {
  let top = 0;
  while (top < base.length && top < next.length && baseKeys[top] === keys[top]) top++;
  let bottom = base.length;
  let end = next.length;
  while (bottom > top && end > top && baseKeys[bottom - 1] === keys[end - 1]) { bottom--; end--; }

  const rows = bottom - top;
  const columns = end - top;
  const kept: [number, number][] = [];
  // Two huge notes with nothing in common: not worth a table this large.
  if (rows && columns && rows * columns <= TABLE) {
    const width = columns + 1;
    const best = new Uint32Array((rows + 1) * width);
    for (let row = rows - 1; row >= 0; row--)
      for (let column = columns - 1; column >= 0; column--)
        best[row * width + column] = baseKeys[top + row] === keys[top + column]
          ? best[(row + 1) * width + column + 1] + 1
          : Math.max(best[(row + 1) * width + column], best[row * width + column + 1]);
    for (let row = 0, column = 0; row < rows && column < columns; )
      if (baseKeys[top + row] === keys[top + column]) kept.push([top + row++, top + column++]);
      else if (best[(row + 1) * width + column] >= best[row * width + column + 1]) row++;
      else column++;
  }
  const hunks: Hunk<T>[] = [];
  let row = top;
  let column = top;
  for (const [keptRow, keptColumn] of [...kept, [bottom, end]]) {
    if (keptRow > row || keptColumn > column) {
      const items = next.slice(column, keptColumn);
      // One for each: they were edited in place, so each can be joined alone.
      if (items.length === keptRow - row) items.forEach((item, index) => hunks.push({ start: row + index, end: row + index + 1, items: [item] }));
      else hunks.push({ start: row, end: keptRow, items });
    }
    row = keptRow + 1;
    column = keptColumn + 1;
  }
  return hunks;
}

type MergeOne<T> = (base: T, local: T, remote: T) => Merged<T[]>;
/** `strict`: two different insertions at one place count as a conflict. */
function mergeList<T>(base: T[], local: T[], remote: T[], mergeOne: MergeOne<T>, strict = false): Merged<T[]> {
  const baseKeys = base.map(canonical);
  const sides = [remote, local].map((items) => {
    const hunks = diff(base, items, baseKeys, items.map(canonical));
    const inserted = new Map<number, Hunk<T>>();
    const replaced = new Map<number, Hunk<T>>();
    for (const hunk of hunks) {
      if (hunk.start === hunk.end) inserted.set(hunk.start, hunk);
      else for (let at = hunk.start; at < hunk.end; at++) replaced.set(at, hunk);
    }
    return { inserted, replaced };
  });
  const [theirs, ours] = sides;
  const value: T[] = [];
  let conflicts = 0;
  const met = new Set<Hunk<T>>();
  for (let at = 0; at <= base.length; at++) {
    const a = theirs.inserted.get(at);
    const b = ours.inserted.get(at);
    if (a) value.push(...a.items);
    if (b && !(a && sameValue(a.items, b.items))) {
      if (a && strict) conflicts++;
      value.push(...b.items);
    }
    if (at === base.length) break;
    const c = theirs.replaced.get(at);
    const d = ours.replaced.get(at);
    if (!c && !d) { value.push(base[at]); continue; }
    if (c && d && c.start === d.start && c.end === d.end) {
      if (at !== c.start) continue;
      if (sameValue(c.items, d.items)) value.push(...c.items);
      else if (c.end - c.start === 1 && c.items.length === 1 && d.items.length === 1) {
        const one = mergeOne(base[at], d.items[0], c.items[0]);
        value.push(...one.value);
        conflicts += one.conflicts;
      } else {
        value.push(...c.items, ...d.items);
        conflicts++;
      }
      continue;
    }
    if (c?.start === at) value.push(...c.items);
    if (d?.start === at) value.push(...d.items);
    if (c && d && !(met.has(c) && met.has(d))) {
      conflicts++;
      met.add(c).add(d);
    }
  }
  return { value, conflicts };
}

const LISTS = new Set(["bulletList", "orderedList", "taskList", "table", "tableRow"]);
const HOLDERS = new Set(["listItem", "taskItem", "blockquote", "textBox", "tableCell", "tableHeader"]);
const LINES = new Set(["paragraph", "heading"]);

const both = (local: NoteNode, remote: NoteNode): Merged<NoteNode[]> => ({ value: [remote, local], conflicts: 1 });
const withParts = (type: string, attrs: NoteNode["attrs"], content: NoteNode[]): NoteNode => ({
  type, ...(attrs ? { attrs } : {}), ...(content.length ? { content } : {}),
});

function mergeAttrs(base: NoteNode, local: NoteNode, remote: NoteNode): NoteNode["attrs"] {
  const names = new Set([...Object.keys(local.attrs ?? {}), ...Object.keys(remote.attrs ?? {})]);
  if (!names.size) return undefined;
  return Object.fromEntries(
    [...names].map((name) => [name, pick(base.attrs?.[name], local.attrs?.[name], remote.attrs?.[name])]).filter(([, value]) => value !== undefined),
  );
}

function mergeNode(base: NoteNode, local: NoteNode, remote: NoteNode): Merged<NoteNode[]> {
  const same = base.type === local.type && base.type === remote.type;
  if (same && (LISTS.has(base.type) || HOLDERS.has(base.type))) {
    const { value, conflicts } = mergeList(base.content ?? [], local.content ?? [], remote.content ?? [], mergeNode);
    // Each side removed the other half of a list: nothing is left of it.
    if (!value.length && LISTS.has(base.type)) return { value: [], conflicts };
    return { value: [withParts(base.type, mergeAttrs(base, local, remote), value.length ? value : [{ type: "paragraph" }])], conflicts };
  }
  const line = [base, local, remote].every((node) => LINES.has(node.type));
  if (!line && !(same && base.type === "codeBlock")) return both(local, remote);
  const split = line ? /\s+|\S+/g : /[^\n]*\n|[^\n]+/g;
  const words = mergeList(wordsOf(base, split), wordsOf(local, split), wordsOf(remote, split), mergeWord, true);
  if (words.conflicts) return both(local, remote);
  // The kind of line and its words can change separately.
  const kind = pick(base.type, local.type, remote.type);
  const attrs = same ? mergeAttrs(base, local, remote) : (kind === local.type ? local : remote).attrs;
  return { value: [withParts(kind, attrs, joinWords(words.value))], conflicts: 0 };
}

const wordsOf = (node: NoteNode, split: RegExp): NoteNode[] =>
  (node.content ?? []).flatMap((part) =>
    part.type === "text" ? (part.text?.match(split) ?? []).map((text) => ({ ...part, text })) : [part]);

/** One side changed the word, the other made it bold: both can be kept. */
function mergeWord(base: NoteNode, local: NoteNode, remote: NoteNode): Merged<NoteNode[]> {
  const wordChanged = (node: NoteNode) => node.type !== base.type || node.text !== base.text;
  if (wordChanged(local) && wordChanged(remote) && !(local.type === remote.type && local.text === remote.text)) return both(local, remote);
  const marks = pick(base.marks ?? [], local.marks ?? [], remote.marks ?? []);
  const word = { ...(wordChanged(local) ? local : remote) };
  delete word.marks;
  return { value: [{ ...word, ...(marks.length ? { marks } : {}) }], conflicts: 0 };
}

function joinWords(words: NoteNode[]): NoteNode[] {
  const parts: NoteNode[] = [];
  for (const word of words) {
    const last = parts.at(-1);
    if (last?.type === "text" && word.type === "text" && sameValue(last.marks ?? [], word.marks ?? []))
      parts[parts.length - 1] = { ...last, text: `${last.text}${word.text}` };
    else parts.push(word);
  }
  return parts;
}

export function mergeNotes(base: NoteNode, local: NoteNode, remote: NoteNode): Merged<NoteNode> {
  if (sameValue(local, base) || sameValue(local, remote)) return { value: remote, conflicts: 0 };
  if (sameValue(remote, base)) return { value: local, conflicts: 0 };
  const { value, conflicts } = mergeList(base.content ?? [], local.content ?? [], remote.content ?? [], mergeNode);
  return { value: { type: "doc", content: value.length ? value : [{ type: "paragraph" }] }, conflicts };
}
