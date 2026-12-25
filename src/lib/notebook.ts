import { z } from "zod";
import { documentText, textDocument } from "@/lib/workspace";

// Zod would otherwise try to build functions from text, which the pages' security policy stops.
if (typeof window !== "undefined") z.config({ jitless: true });

export type NotebookScope = "personal" | "family";
export type NoteNode = { type: string; text?: string; attrs?: Record<string, string | number | boolean>; marks?: { type: string; attrs?: Record<string, string> }[]; content?: NoteNode[] };
export const notebookScopeSchema = z.enum(["personal", "family"]);
/** Drops what Postgres cannot store: null characters and halves of emoji. */
export const storableText = (value: string) => value.toWellFormed().replaceAll("\0", "");
/** One line of plain text, without characters that hide or reorder others. */
const oneLine = (value: string) => storableText(value).replace(/[\u202a-\u202e\u2066-\u2069]/g, "").replace(/[\u0001-\u001f\u007f-\u009f\u2028\u2029]+/g, " ");
export const noteTitleSchema = z.string().max(1000).transform(oneLine).pipe(z.string().trim().min(1, "Give your note a title.").max(200));
/** Always in the same order, so two devices agree that nothing changed. */
export const noteTagsSchema = z.array(z.string().max(200).transform(oneLine).pipe(z.string().trim().min(1).max(40))).max(20).transform(tags => [...new Set(tags)].sort());
/** Room for any note within the limits below; it must fit in one request. */
export const NOTE_BYTES = 2_000_000;
const nodeTypes = new Set([
  "doc", "paragraph", "text", "heading", "bulletList", "orderedList", "listItem", "taskList", "taskItem", "blockquote", "codeBlock", "hardBreak", "horizontalRule",
  "table", "tableRow", "tableHeader", "tableCell", "image", "pageBreak", "textBox", "footnote", "wikiLink",
]);
const leafTypes = new Set(["text", "hardBreak", "horizontalRule", "image", "pageBreak", "footnote", "wikiLink"]);
const markTypes = new Set(["bold", "italic", "strike", "underline", "code", "link", "subscript", "superscript", "highlight", "textStyle", "insertion", "deletion"]);
const MARK_ORDER = [...markTypes];
export const NOTE_FONTS = ["Calibri", "Arial", "Times New Roman", "Georgia", "Courier New", "Verdana", "Trebuchet MS", "Garamond", "Segoe UI"] as const;
export const NOTE_FONT_SIZES = ["8pt", "10pt", "11pt", "12pt", "14pt", "18pt", "24pt", "36pt"] as const;
export const NOTE_INDENTS = 8;
const COLOR = /^#[0-9a-f]{6}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Pictures from the web are loaded from there; everything else is one of our own (`media`). */
export const safeImageAddress = (value: unknown): value is string => {
  if (typeof value !== "string" || value.length > 2000) return false;
  try { return new URL(value).protocol === "https:"; } catch { return false; }
};
type Raw = Record<string, unknown>;
const text = (value: unknown, max: number) => (typeof value === "string" ? oneLine(value).slice(0, max).toWellFormed() : "");
const whole = (value: unknown, min: number, max: number) => (typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : null);

/** Only what differs from the default is kept, so equal notes look equal. */
function nodeAttrs(type: string, raw: Raw): NoteNode["attrs"] {
  const attrs: NonNullable<NoteNode["attrs"]> = {};
  if (type === "heading") attrs.level = typeof raw.level === "number" && [1, 2, 3, 4].includes(raw.level) ? raw.level : 2;
  if (type === "paragraph" || type === "heading") {
    if (["center", "right", "justify"].includes(raw.textAlign as string)) attrs.textAlign = raw.textAlign as string;
    const indent = whole(raw.indent, 0, NOTE_INDENTS);
    if (indent) attrs.indent = indent;
  }
  if (type === "taskItem") attrs.checked = raw.checked === true;
  if (type === "orderedList") attrs.start = typeof raw.start === "number" ? Math.max(1, Math.min(9999, Math.floor(raw.start))) : 1;
  if (type === "codeBlock" && typeof raw.language === "string") attrs.language = storableText(raw.language).slice(0, 40);
  if (type === "tableCell" || type === "tableHeader")
    for (const name of ["colspan", "rowspan"] as const) {
      const span = whole(raw[name], 1, 50);
      if (span && span > 1) attrs[name] = span;
    }
  if (type === "footnote") attrs.text = text(raw.text, 2000);
  if (type === "wikiLink") {
    attrs.label = text(raw.label, 200);
    if (typeof raw.id === "string" && UUID.test(raw.id)) attrs.id = raw.id;
  }
  if (type === "image") {
    if (typeof raw.media === "string" && UUID.test(raw.media)) attrs.media = raw.media.toLowerCase();
    else if (safeImageAddress(raw.src)) attrs.src = raw.src;
    else throw new Error("Pictures must be added from this device or a secure web address.");
    const alt = text(raw.alt, 500);
    if (alt) attrs.alt = alt;
    const width = whole(raw.width, 40, 2000);
    if (width) attrs.width = width;
    const rotate = whole(raw.rotate, 0, 270);
    if (rotate && rotate % 90 === 0) attrs.rotate = rotate;
    if (raw.flipX === true) attrs.flipX = true;
    if (raw.flipY === true) attrs.flipY = true;
  }
  return Object.keys(attrs).length ? attrs : undefined;
}

function markOf(raw: unknown): NonNullable<NoteNode["marks"]>[number] | null {
  const { type, attrs: given } = (raw ?? {}) as { type?: unknown; attrs?: Raw };
  if (typeof type !== "string" || !markTypes.has(type)) throw new Error("Unsupported formatting.");
  const attrs: Raw = given && typeof given === "object" ? given : {};
  if (type === "link") {
    if (typeof attrs.href !== "string" || attrs.href.length > 2000 || !safeNoteLink(attrs.href)) throw new Error("Links must use HTTPS, HTTP, or an email address.");
    return { type, attrs: { href: attrs.href, target: "_blank", rel: "noopener noreferrer" } };
  }
  if (type === "highlight") return { type, attrs: { color: typeof attrs.color === "string" && COLOR.test(attrs.color) ? attrs.color.toLowerCase() : "#ffeb3b" } };
  if (type === "textStyle") {
    const style: Record<string, string> = {};
    if (typeof attrs.color === "string" && COLOR.test(attrs.color)) style.color = attrs.color.toLowerCase();
    if ((NOTE_FONTS as readonly unknown[]).includes(attrs.fontFamily)) style.fontFamily = attrs.fontFamily as string;
    if (typeof attrs.fontSize === "string" && /^([6-9]|[1-8]\d|9[0-6])pt$/.test(attrs.fontSize)) style.fontSize = attrs.fontSize;
    return Object.keys(style).length ? { type, attrs: style } : null;
  }
  // Suggested changes: who made them, and when.
  if (type === "insertion" || type === "deletion") return { type, attrs: { by: text(attrs.by, 80), at: text(attrs.at, 30) } };
  return { type };
}
export function safeNoteLink(value: string) {
  try { return ["http:", "https:", "mailto:"].includes(new URL(value).protocol); } catch { return false; }
}

/** A bounded, explicitly allowlisted editor document. Never store imported HTML. */
export function normalizeNoteContent(value: unknown): NoteNode {
  if (typeof value === "string") value = textDocument(value);
  let nodes = 0, characters = 0;
  function walk(input: unknown, depth: number): NoteNode | null {
    if (++nodes > 12000 || depth > 24 || !input || typeof input !== "object" || Array.isArray(input)) throw new Error("This note is too complex or has an unsupported format.");
    const node = input as Record<string, unknown>;
    if (typeof node.type !== "string" || !nodeTypes.has(node.type)) throw new Error("This note contains unsupported content.");
    const clean: NoteNode = { type: node.type };
    if (node.type === "text") {
      if (typeof node.text !== "string" || !node.text) throw new Error("Invalid note text.");
      characters += node.text.length;
      if (characters > 200000) throw new Error("Notes can contain up to 200,000 characters.");
      clean.text = storableText(node.text);
      if (!clean.text) return null;
    }
    const attrs = nodeAttrs(node.type, node.attrs && typeof node.attrs === "object" ? node.attrs as Raw : {});
    if (attrs) clean.attrs = attrs;
    if (node.content !== undefined) {
      if (!Array.isArray(node.content) || leafTypes.has(node.type)) throw new Error("Invalid document structure.");
      clean.content = node.content.map(child => walk(child, depth + 1)).filter(child => child !== null);
    }
    if (node.marks !== undefined) {
      if (!Array.isArray(node.marks) || node.marks.length > 12) throw new Error("Invalid document formatting.");
      const marks = node.marks.map(markOf).filter((mark) => mark !== null);
      // One order, whoever wrote them, so equal formatting is equal.
      if (marks.length) clean.marks = marks.sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type));
    }
    return clean;
  }
  const result = walk(value, 0);
  if (result?.type !== "doc") throw new Error("A note must be a complete document.");
  return result;
}
export const noteContentSchema = z.unknown().transform((value, ctx) => {
  try {
    const note = normalizeNoteContent(value);
    if (new TextEncoder().encode(JSON.stringify(note)).length > NOTE_BYTES) throw new Error("This note is too large to save.");
    return note;
  }
  catch (error) { ctx.addIssue({ code: "custom", message: error instanceof Error ? error.message : "Invalid note content." }); return z.NEVER; }
});
export function noteText(content: unknown) { return documentText(content); }
