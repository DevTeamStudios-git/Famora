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
const nodeTypes = new Set(["doc", "paragraph", "text", "heading", "bulletList", "orderedList", "listItem", "taskList", "taskItem", "blockquote", "codeBlock", "hardBreak", "horizontalRule"]);
const markTypes = new Set(["bold", "italic", "strike", "underline", "code", "link"]);
export function safeNoteLink(value: string) {
  try { return ["http:", "https:", "mailto:"].includes(new URL(value).protocol); } catch { return false; }
}

/** A bounded, explicitly allowlisted editor document. Never store imported HTML. */
export function normalizeNoteContent(value: unknown): NoteNode {
  if (typeof value === "string") value = textDocument(value);
  let nodes = 0, characters = 0;
  function walk(input: unknown, depth: number): NoteNode | null {
    if (++nodes > 12000 || depth > 16 || !input || typeof input !== "object" || Array.isArray(input)) throw new Error("This note is too complex or has an unsupported format.");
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
    const attrs = node.attrs && typeof node.attrs === "object" ? node.attrs as Record<string, unknown> : {};
    if (node.type === "heading") clean.attrs = { level: typeof attrs.level === "number" && [1, 2, 3].includes(attrs.level) ? attrs.level : 2 };
    if (node.type === "taskItem") clean.attrs = { checked: attrs.checked === true };
    if (node.type === "orderedList") clean.attrs = { start: typeof attrs.start === "number" ? Math.max(1, Math.min(9999, Math.floor(attrs.start))) : 1 };
    if (node.type === "codeBlock" && typeof attrs.language === "string") clean.attrs = { language: storableText(attrs.language).slice(0, 40) };
    if (node.content !== undefined) {
      if (!Array.isArray(node.content) || ["text", "hardBreak", "horizontalRule"].includes(node.type)) throw new Error("Invalid document structure.");
      clean.content = node.content.map(child => walk(child, depth + 1)).filter(child => child !== null);
    }
    if (node.marks !== undefined) {
      if (!Array.isArray(node.marks) || node.marks.length > 6) throw new Error("Invalid document formatting.");
      clean.marks = node.marks.map(raw => {
        if (!raw || typeof raw !== "object" || !markTypes.has(raw.type)) throw new Error("Unsupported formatting.");
        if (raw.type === "link") {
          if (typeof raw.attrs?.href !== "string" || raw.attrs.href.length > 2000 || !safeNoteLink(raw.attrs.href)) throw new Error("Links must use HTTPS, HTTP, or an email address.");
          return { type: "link", attrs: { href: raw.attrs.href, target: "_blank", rel: "noopener noreferrer" } };
        }
        return { type: raw.type };
      });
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
const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
export function noteHtml(content: unknown): string {
  function render(node: NoteNode): string {
    let body = node.type === "text" ? escape(node.text || "") : (node.content || []).map(render).join("");
    for (const mark of node.marks || []) {
      if (mark.type === "link") body = `<a href="${escape(mark.attrs!.href)}" rel="noopener noreferrer">${body}</a>`;
      else { const tag = ({ bold: "strong", italic: "em", underline: "u", strike: "s", code: "code" } as Record<string, string>)[mark.type]; body = `<${tag}>${body}</${tag}>`; }
    }
    const tags: Record<string, string> = { paragraph: "p", heading: `h${node.attrs?.level || 2}`, bulletList: "ul", orderedList: "ol", listItem: "li", taskList: "ul", taskItem: "li", blockquote: "blockquote", codeBlock: "pre" };
    if (node.type === "hardBreak") return "<br>";
    if (node.type === "horizontalRule") return "<hr>";
    if (node.type === "taskItem") body = `${node.attrs?.checked ? "☑" : "☐"} ${body}`;
    return tags[node.type] ? `<${tags[node.type]}>${body}</${tags[node.type]}>` : body;
  }
  return render(normalizeNoteContent(content));
}
export const noteTemplates = [
  { title: "Blank note", body: "" },
  { title: "Family meeting", body: "Family meeting\nDate:\n\nWhat went well\n\nTopics to discuss\n\nDecisions\n\nNext steps" },
  { title: "Weekly plan", body: "This week\n\nPriorities\n\nMonday\nTuesday\nWednesday\nThursday\nFriday\nWeekend\n\nRemember" },
  { title: "Travel checklist", body: "Trip plan\nDestination:\nDates:\n\nBefore we leave\n\nPacking\n\nReservations\n\nEmergency contacts" },
];
