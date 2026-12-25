/** A note as plain text, and what can be counted in it. */
import type { NoteNode } from "@/lib/notebook";

const LINES = new Set(["doc", "bulletList", "orderedList", "taskList", "listItem", "taskItem", "blockquote", "textBox", "tableCell", "tableHeader", "table"]);
/** What a reader sees: suggested deletions are left out. */
export function plainText(node: NoteNode | null): string {
  if (!node) return "";
  if (node.type === "text") return node.marks?.some((mark) => mark.type === "deletion") ? "" : (node.text ?? "");
  if (node.type === "hardBreak") return "\n";
  if (node.type === "wikiLink") return String(node.attrs?.label ?? "");
  const parts = (node.content ?? []).map(plainText);
  return parts.join(node.type === "tableRow" ? "\t" : LINES.has(node.type) ? "\n" : "");
}

export type TextCount = { words: number; characters: number; sentences: number; paragraphs: number; minutes: number };
export function countText(text: string): TextCount {
  const words = (text.match(/\S+/g) ?? []).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  return {
    words,
    characters: [...text.replace(/\n/g, "")].length,
    sentences: text.split(/[.!?…]+(?=\s|$)|\n+/).filter((part) => /[\p{L}\p{N}]/u.test(part)).length,
    paragraphs: text.split("\n").filter((part) => part.trim()).length,
    minutes: words ? Math.max(1, Math.round(words / 200)) : 0,
  };
}

export type CaseChange = "upper" | "lower" | "title";
export function changeCase(text: string, to: CaseChange, locale?: string) {
  if (to === "upper") return text.toLocaleUpperCase(locale);
  if (to === "lower") return text.toLocaleLowerCase(locale);
  return text.toLocaleLowerCase(locale).replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toLocaleUpperCase(locale));
}

export type OutlineEntry = { level: number; text: string; index: number };
/** The headings of a document; `index` counts them. */
export function outlineOf(node: NoteNode): OutlineEntry[] {
  const found: OutlineEntry[] = [];
  const walk = (one: NoteNode) => {
    if (one.type === "heading") found.push({ level: Number(one.attrs?.level ?? 2), text: plainText(one).trim(), index: found.length });
    else one.content?.forEach(walk);
  };
  walk(node);
  return found;
}
