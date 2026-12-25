import { describe, expect, it } from "vitest";
import { mergeNoteText } from "@/lib/note-merge";
import { normalizeNoteContent, type NoteNode } from "@/lib/notebook";
import { documentText, textDocument } from "@/lib/workspace";

const text = (value: string, ...marks: string[]): NoteNode => ({
  type: "text", text: value, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});
const p = (...content: NoteNode[]): NoteNode => ({ type: "paragraph", ...(content.length ? { content } : {}) });
const task = (checked: boolean, value: string): NoteNode => ({ type: "taskItem", attrs: { checked }, content: [p(text(value))] });
const heading: NoteNode = { type: "heading", attrs: { level: 1 }, content: [text("Trip")] };
const list: NoteNode = { type: "taskList", content: [task(true, "Tickets"), task(false, "Bags")] };
const note: NoteNode = { type: "doc", content: [heading, p(text("Bring "), text("passports", "bold")), list, p(), p(text("Bye", "italic"))] };
const edit = (change: (lines: string[]) => string[]) =>
  mergeNoteText(note, change(documentText(note).split("\n")).join("\n"));

describe("mergeNoteText", () => {
  it("changes nothing when the text is the same", () => {
    expect(mergeNoteText(note, documentText(note))).toEqual(note);
  });
  it("keeps every other block when one line is edited", () => {
    const result = edit(([a, b, c, d]) => [a, b, c, d, "See you"]);
    expect(result.content!.slice(0, 4)).toEqual(note.content!.slice(0, 4));
    expect(result.content![4]).toEqual(p(text("See you")));
  });
  it("keeps a heading a heading when its words change", () => {
    const result = edit(([, ...rest]) => ["Road trip", ...rest]);
    expect(result.content![0]).toEqual({ ...heading, content: [text("Road trip")] });
    expect(result.content!.slice(1)).toEqual(note.content!.slice(1));
  });
  it("adds and removes lines around formatted blocks", () => {
    const added = edit((lines) => [lines[0], "New", ...lines.slice(1)]);
    expect(added.content).toEqual([heading, p(text("New")), ...note.content!.slice(1)]);
    const removed = edit((lines) => lines.filter((_, index) => index !== 1));
    expect(removed.content).toEqual([heading, ...note.content!.slice(2)]);
  });
  it("keeps blank blocks that the form trimmed from the ends", () => {
    const padded = { type: "doc", content: [p(), heading, p()] };
    expect(mergeNoteText(padded, "Trip")).toEqual(padded);
  });
  it("handles code blocks of several lines", () => {
    const code: NoteNode = { type: "codeBlock", attrs: { language: "js" }, content: [text("a\nb")] };
    const document = { type: "doc", content: [code, p(text("x", "bold")), p(text("y"))] };
    expect(mergeNoteText(document, "a\nb\nx\nz").content).toEqual([code, p(text("x", "bold")), p(text("z"))]);
  });
  it("always gives back exactly the text it was given", () => {
    const words = ["", "Trip", "a", "b", "TicketsBags", "Bye", "Bring passports"];
    let seed = 7;
    const next = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    for (let round = 0; round < 500; round++) {
      const lines = Array.from({ length: 1 + next(8) }, () => words[next(words.length)]);
      const wanted = lines.join("\n").trim();
      if (!wanted) continue;
      const result = mergeNoteText(note, wanted);
      expect(documentText(result).trim()).toBe(wanted);
      expect(() => normalizeNoteContent(result)).not.toThrow();
    }
  });
  it("understands the line breaks of a form upload", () => {
    expect(mergeNoteText(note, documentText(note).replaceAll("\n", "\r\n"))).toEqual(note);
    expect(textDocument("a\r\nb")).toEqual(textDocument("a\nb"));
    // Saved by the app before this was handled.
    const older = { type: "doc", content: [p(text("a\r", "bold")), p(text("b"))] };
    expect(mergeNoteText(older, "a\r\nc").content).toEqual([older.content[0], p(text("c"))]);
  });
  it("starts a document for content it cannot read", () => {
    expect(mergeNoteText("old text", "new")).toEqual(textDocument("new"));
    expect(mergeNoteText(null, "new")).toEqual(textDocument("new"));
  });
  it("stays quick on a long note", () => {
    const long = textDocument(Array.from({ length: 4000 }, (_, i) => `line ${i}`).join("\n"));
    const start = performance.now();
    const result = mergeNoteText(long, documentText(long).replace("line 2000", "changed"));
    expect(performance.now() - start).toBeLessThan(500);
    expect(result.content).toHaveLength(4000);
  });
});
