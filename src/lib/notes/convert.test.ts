// Notes to files and back, and the old app's mistakes that must not return.
import { describe, expect, it } from "vitest";
import { normalizeNoteContent, type NoteNode } from "@/lib/notebook";
import { htmlToNote } from "@/lib/notes/html";
import { EXPORTS, exportNote, fileName, fillTemplate, noteToHtml, safeExtension, templateValues } from "@/lib/notes/export";
import { markdownToNote, noteToMarkdown } from "@/lib/notes/markdown";
import { readProps, writeProps } from "@/lib/notes/props";
import { changeCase, countText, outlineOf, plainText } from "@/lib/notes/text";
import { mergeNotes } from "@/lib/notes/merge";
import { mergeNoteText } from "@/lib/note-merge";
import { documentText } from "@/lib/workspace";
import { NOTE_TEMPLATES, buildTemplate } from "@/lib/notes/templates";

const text = (value: string, ...marks: (string | NonNullable<NoteNode["marks"]>[number])[]): NoteNode =>
  ({ type: "text", text: value, ...(marks.length ? { marks: marks.map((mark) => (typeof mark === "string" ? { type: mark } : mark)) } : {}) });
const p = (...content: NoteNode[]): NoteNode => ({ type: "paragraph", ...(content.length ? { content } : {}) });
const doc = (...content: NoteNode[]) => normalizeNoteContent({ type: "doc", content });
const cell = (type: string, value: string): NoteNode => ({ type, content: [value ? p(text(value)) : p()] });
const MEDIA = "44444444-4444-4444-8444-444444444444";
const everything = doc(
  { type: "heading", attrs: { level: 1 }, content: [text("Trip")] },
  p(text("Plain "), text("bold", "bold"), text(" "), text("both", "bold", "italic"), text(" "), text("under", "underline"), text(" H"), text("2", "subscript"), text("O "), text("link", { type: "link", attrs: { href: "https://a.test/x" } })),
  { type: "bulletList", content: [{ type: "listItem", content: [p(text("one")), { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [p(text("three"))] }] }] }, { type: "listItem", content: [p(text("two"))] }] },
  { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [p(text("done"))] }, { type: "taskItem", attrs: { checked: false }, content: [p(text("open"))] }] },
  { type: "blockquote", content: [p(text("quoted")), p(text("twice"))] },
  { type: "codeBlock", attrs: { language: "python" }, content: [text("def f():\n\n  return '```'")] },
  { type: "table", content: [{ type: "tableRow", content: [cell("tableHeader", "a"), cell("tableHeader", "b|c")] }, { type: "tableRow", content: [cell("tableCell", "1"), cell("tableCell", "")] }] },
  { type: "image", attrs: { src: "https://a.test/i.png", alt: "view" } },
  { type: "horizontalRule" },
  p(text("See"), { type: "footnote", attrs: { text: "a note" } }, text(" "), { type: "wikiLink", attrs: { label: "Other" } }),
);

describe("Markdown", () => {
  it("goes there and back without losing anything it can say", () => { expect(markdownToNote(noteToMarkdown(everything))).toEqual(everything); });
  it("keeps signs that were only text", () => {
    for (const value of ["# not a title", "1. not a list", "- no", "a *star* and _line_", "<b>x</b>", "[x](y)", "back\\slash", "`tick`", "$& $1 {{TITLE}}"])
      expect(plainText(markdownToNote(noteToMarkdown(doc(p(text(value)))))), value).toBe(value);
  });
  it("shows Markdown that was typed as text and leaves the note alone", () => {
    const typed = doc(p(text("# Title")), p(text("some **bold** words")), p(text("already", "italic")));
    const before = JSON.stringify(typed);
    expect(markdownToNote(noteToMarkdown(typed, { raw: true }))).toEqual(doc({ type: "heading", attrs: { level: 1 }, content: [text("Title")] }, p(text("some "), text("bold", "bold"), text(" words")), p(text("already", "italic"))));
    expect(JSON.stringify(typed)).toBe(before);
  });
  it("makes nothing dangerous out of hostile files", () => {
    const note = markdownToNote("[x](javascript:alert(1)) ![x](data:text/html,x) <img src=x onerror=alert(1)>\n\n[y](https://a.test/)");
    expect(JSON.stringify(note)).not.toContain('"href":"javascript');
    expect(JSON.stringify(note)).toContain("https://a.test/");
  });
  it("is quick with long and strange text", () => {
    const start = performance.now();
    markdownToNote("*".repeat(4000)); markdownToNote("[".repeat(4000)); markdownToNote("`".repeat(4000)); markdownToNote("| a ".repeat(2000)); markdownToNote("a **b ".repeat(1500));
    expect(performance.now() - start).toBeLessThan(4000);
  });
});

describe("HTML", () => {
  it("goes there and back", () => {
    const { content } = htmlToNote(noteToHtml(everything));
    const kinds = (node: NoteNode) => node.content!.map((block) => block.type);
    expect(kinds(content).slice(0, 7)).toEqual(kinds(everything).slice(0, 7));
    expect(content.content![1]).toEqual(everything.content![1]);
    expect(content.content!.find((block) => block.type === "table")).toEqual(everything.content!.find((block) => block.type === "table"));
  });
  it("reads a page from elsewhere", () => {
    const { content } = htmlToNote("<html><head><title>x</title></head><body>\n  <h5>Small</h5>\n  <p>One\n   two<br>three</p>\n  <ul>\n<li>a<ul><li>b</li></ul></li></ul></body></html>");
    expect(content).toEqual(doc({ type: "heading", attrs: { level: 4 }, content: [text("Small")] }, p(text("One two"), { type: "hardBreak" }, text("three")),
      { type: "bulletList", content: [{ type: "listItem", content: [p(text("a")), { type: "bulletList", content: [{ type: "listItem", content: [p(text("b"))] }] }] }] }));
  });
  it("keeps the colours people chose, not a page's own ink", () => {
    const { content } = htmlToNote(`<p><span style="color: rgb(0, 0, 0)">a</span><span style="color: rgb(200, 0, 0); font-size: 24px">b</span></p>`);
    expect(content).toEqual(doc(p(text("a"), text("b", { type: "textStyle", attrs: { color: "#c80000", fontSize: "18pt" } }))));
  });
});

describe("files", () => {
  const note = { title: `A <b> & "c"`, content: doc(...everything.content!, p(text("gone", { type: "deletion", attrs: { by: "", at: "" } }), text("new", { type: "insertion", attrs: { by: "", at: "" } })), { type: "image", attrs: { media: MEDIA } }), settings: readProps({}), pictures: new Map([[MEDIA, "data:image/png;base64,AAAA"]]) };
  it("hold every word in every format, and no suggestion that was taken out", () => {
    for (const [format] of EXPORTS) {
      const { text: file } = exportNote(format, note);
      for (const word of ["Trip", "three", "quoted", "def f()", "new"]) expect(file, format).toContain(word);
      expect(file, format).not.toContain("gone");
    }
    expect(exportNote("html", note).text).toContain("data:image/png;base64,AAAA");
    expect(exportNote("html", note).text).toContain("<title>A &lt;b&gt; &amp; &quot;c&quot;</title>");
  });
  it("fill in a template without reading the text as one", () => {
    const values = templateValues("$& {{CONTENT}}", doc(p(text("$1 costs $$5 {{TITLE}}"))), "today", 2, "me");
    expect(fillTemplate("{{TITLE}}|{{CONTENT}}|{{DATE}}|{{WORD_COUNT}}|{{PAGE_COUNT}}|{{AUTHOR}}|{{NOPE}}", values)).toBe("$& {{CONTENT}}|$1 costs $$5 {{TITLE}}|today|4|2|me|{{NOPE}}");
  });
  it("get names every system accepts", () => {
    expect(fileName(`a/b:c*?"<>|. `, ".txt")).toBe("a b c.txt");
    expect(fileName("...", ".md")).toBe("note.md");
    expect(safeExtension(".log")).toBe(".log");
    expect(safeExtension("../../x")).toBe(".txt");
  });
});

describe("counting and changing words", () => {
  it("counts what is there", () => {
    expect(countText("")).toEqual({ words: 0, characters: 0, sentences: 0, paragraphs: 0, minutes: 0 });
    expect(countText("Hello world. How are you?\n\nFine — l’été!")).toMatchObject({ words: 7, sentences: 3, paragraphs: 2, minutes: 1 });
  });
  it("changes the case in any language", () => {
    expect(changeCase("l'ÉTÉ is été", "title")).toBe("L'été Is Été");
    expect(changeCase("straße", "upper")).toBe("STRASSE");
  });
  it("lists the headings", () => { expect(outlineOf(everything)).toEqual([{ level: 1, text: "Trip", index: 0 }]); });
});

describe("settings of a note", () => {
  it("are always valid, and defaults are not stored", () => {
    expect(readProps({ color: "x", spacing: 9, goal: -4, folder: "<b>", landscape: "yes", margins: 4, remind: Infinity })).toEqual(readProps({}));
    expect(writeProps({ later: "kept", color: "red" }, { color: "default", landscape: true, goal: 0 })).toEqual({ later: "kept", landscape: true });
  });
});

describe("old Android versions", () => {
  const table = everything.content!.find((block) => block.type === "table")!;
  const picture: NoteNode = { type: "image", attrs: { media: MEDIA } };
  const note = doc(p(text("a")), picture, p(text("see"), { type: "footnote", attrs: { text: "f" } }), table, { type: "pageBreak" }, p(text("end")));
  it("cannot remove what they do not show", () => {
    const shown = documentText(note);
    for (const edited of [shown, shown.replace("see", "look"), shown.replace("\n\n", "\n"), "completely new", shown.split("\n").filter((line) => line.trim()).join("\n"), "x\n".repeat(20)]) {
      const result = mergeNoteText(note, edited);
      const json = JSON.stringify(result);
      expect(json, edited).toContain(MEDIA);
      expect(json, edited).toContain('"footnote"');
      expect(result.content!.filter((block) => block.type === "table"), edited).toEqual([table]);
      expect(() => normalizeNoteContent(result), edited).not.toThrow();
    }
    expect(mergeNoteText(note, shown)).toEqual(note);
    expect(documentText(mergeNoteText(note, "completely new"))).toContain("completely new");
  });
});

describe("joining the new parts of a note", () => {
  it("keeps edits to different cells, and pictures beside text", () => {
    const grid = (a: string, b: string) => doc({ type: "table", content: [{ type: "tableRow", content: [cell("tableCell", a), cell("tableCell", b)] }] }, p(text("x")));
    expect(mergeNotes(grid("1", "2"), grid("one", "2"), grid("1", "two"))).toEqual({ value: grid("one", "two"), conflicts: 0 });
  });
});

describe("templates", () => {
  it("can all be saved", () => { for (const { key } of NOTE_TEMPLATES) expect(() => normalizeNoteContent(buildTemplate(key, (word) => word, "today")), key).not.toThrow(); });
});
