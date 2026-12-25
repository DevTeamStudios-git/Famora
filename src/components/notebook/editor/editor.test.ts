// The editor's own parts, without the screen around them.
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import type { NoteNode } from "@/lib/notebook";
import { normalizeNoteContent } from "@/lib/notebook";
import { plainText } from "@/lib/notes/text";
import { markdownToNote } from "@/lib/notes/markdown";
import { noteExtensions } from "@/components/notebook/editor/nodes";
import { TrackChanges, decide, setTracking, suggestionsIn } from "@/components/notebook/editor/track-changes";
import { Find, findMatches, replaceMatches, search, searchOf } from "@/components/notebook/editor/find";
import { anchorOf, findAnchors } from "@/components/notebook/editor/comment-marks";
import { codePieces } from "@/components/notebook/editor/code-colors";
import { showContent, toEditor } from "@/components/notebook/editor/content";

const p = (...parts: (string | NoteNode)[]): NoteNode => ({ type: "paragraph", ...(parts.length ? { content: parts.map((part) => (typeof part === "string" ? { type: "text", text: part } : part)) } : {}) });
const doc = (...content: NoteNode[]): NoteNode => ({ type: "doc", content });
let editor: Editor;
const start = (content: NoteNode) => {
  editor = new Editor({ element: document.createElement("div"), extensions: [...noteExtensions(async () => null), TrackChanges, Find], content: "" });
  showContent(editor, content);
  return editor;
};
const json = () => normalizeNoteContent(editor.getJSON());
afterEach(() => editor?.destroy());
const type = (text: string) => editor.view.dispatch(editor.state.tr.insertText(text));

describe("a stored note in the editor", () => {
  it("comes out as it went in, with everything a note can hold", () => {
    const note = normalizeNoteContent(doc(
      { type: "heading", attrs: { level: 4, textAlign: "center", indent: 2 }, content: [{ type: "text", text: "Head" }] },
      p({ type: "text", text: "all", marks: [{ type: "highlight", attrs: { color: "#aabbcc" } }, { type: "bold" }, { type: "link", attrs: { href: "https://a.test/" } }, { type: "textStyle", attrs: { color: "#ff0000", fontFamily: "Georgia", fontSize: "14pt" } }, { type: "italic" }, { type: "subscript" }] }, { type: "footnote", attrs: { text: "f" } }, { type: "wikiLink", attrs: { label: "x", id: "44444444-4444-4444-8444-444444444444" } }, { type: "hardBreak" }),
      { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [p("done")] }] },
      { type: "orderedList", attrs: { start: 4 }, content: [{ type: "listItem", content: [p("four")] }] },
      { type: "codeBlock", attrs: { language: "python" }, content: [{ type: "text", text: "x = 1" }] },
      { type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", attrs: { colspan: 2 }, content: [p("h")] }] }, { type: "tableRow", content: [{ type: "tableCell", content: [p("1")] }, { type: "tableCell", content: [p()] }] }] },
      { type: "image", attrs: { media: "44444444-4444-4444-8444-444444444444", alt: "a", width: 200, rotate: 90, flipX: true } },
      { type: "image", attrs: { src: "https://a.test/x.png" } }, { type: "pageBreak" }, { type: "textBox", content: [p("box")] }, { type: "horizontalRule" }, { type: "blockquote", content: [p("q")] },
    ));
    start(note);
    expect(json()).toEqual(note);
  });
  it("is not opened for writing when the editor could not show all of it", () => {
    start(doc(p("x")));
    expect(toEditor(editor.schema, doc({ type: "tableRow", content: [] }))).toBeNull();
    expect(showContent(editor, doc({ type: "listItem", content: [p("a")] }))).toBe(false);
    expect(plainText(json())).toBe("x");
  });
  it("takes a change from elsewhere without moving the caret or offering to undo it", () => {
    start(doc(p("one"), p("two"), p("three"), p("four")));
    editor.commands.setTextSelection(8); // "tw|o"
    expect(showContent(editor, doc(p("ONE!"), p("two"), p("three"), p("new"), p("four more")))).toBe(true);
    type("X");
    expect(plainText(json())).toBe("ONE!\ntwXo\nthree\nnew\nfour more");
    editor.commands.undo();
    expect(plainText(json())).toBe("ONE!\ntwo\nthree\nnew\nfour more");
    editor.commands.undo();
    expect(plainText(json())).toBe("ONE!\ntwo\nthree\nnew\nfour more");
  });
  it("can turn any text into any other", () => {
    const texts = ["", "a", "a\n\nb", "# h\n\n- a\n- b\n  - c\n\nend", "| a | b |\n| --- | --- |\n| 1 | 2 |\n\nz", "- [x] a\n- [ ] b", "> q\n\naa aa aa", "aa aa"].map(markdownToNote);
    start(texts[0]);
    for (const from of texts) for (const to of texts) { showContent(editor, from); showContent(editor, to); expect(json()).toEqual(to); }
  });
});

describe("track changes", () => {
  const track = (content: NoteNode) => { start(content); setTracking(editor, { on: true, by: "Ana" }); };
  it("marks new words and keeps removed ones until somebody decides", () => {
    track(doc(p("the big dog")));
    editor.commands.setTextSelection(5);
    type("very ");
    editor.commands.deleteRange({ from: 10, to: 14 });
    expect(plainText(json())).toBe("the very dog");
    expect(suggestionsIn(editor.state.doc)).toMatchObject([{ type: "insertion", text: "very ", by: "Ana" }, { type: "deletion", text: "big ", by: "Ana" }]);
    const both = editor.getJSON() as NoteNode;
    decide(editor, true);
    expect(json()).toEqual(doc(p("the very dog")));
    showContent(editor, both);
    decide(editor, false);
    expect(json()).toEqual(doc(p("the big dog")));
  });
  it("replaces a selected word as one removal and one addition", () => {
    track(doc(p("a cat sat")));
    editor.commands.setTextSelection({ from: 3, to: 6 });
    type("dog");
    expect(plainText(json())).toBe("a dog sat");
    decide(editor, false);
    expect(json()).toEqual(doc(p("a cat sat")));
  });
  it("lets members take back their own suggestion without a trace", () => {
    track(doc(p("ab")));
    editor.commands.setTextSelection(2);
    type("xyz");
    editor.commands.deleteRange({ from: 2, to: 5 });
    expect(json()).toEqual(doc(p("ab")));
  });
  it("steps past a word removed with Backspace, so the next press takes the next letter", () => {
    track(doc(p("abcd")));
    editor.commands.setTextSelection(5);
    for (const from of [4, 3]) { editor.view.dispatch(editor.state.tr.delete(from, from + 1)); expect(editor.state.selection.head).toBe(from); }
    expect(plainText(json())).toBe("ab");
    decide(editor, false);
    expect(plainText(json())).toBe("abcd");
  });
  it("does nothing while it is off, and one undo takes a change back whole", () => {
    start(doc(p("abc")));
    type("x");
    expect(suggestionsIn(editor.state.doc)).toEqual([]);
    editor.commands.undo();
    setTracking(editor, { on: true, by: "Ana" });
    editor.commands.deleteRange({ from: 1, to: 3 });
    editor.commands.undo();
    expect(json()).toEqual(doc(p("abc")));
  });
  it("decides about one suggestion at a time", () => {
    track(doc(p("one"), p("two")));
    editor.commands.setTextSelection(4); type("1");
    editor.commands.setTextSelection(editor.state.doc.content.size - 1); type("2");
    decide(editor, true, suggestionsIn(editor.state.doc).slice(0, 1));
    decide(editor, false);
    expect(plainText(json())).toBe("one1\ntwo");
  });
});

describe("find and replace", () => {
  it("finds words across formatting, and writes the replacement literally", () => {
    start(doc(p("The c", { type: "text", text: "at", marks: [{ type: "bold" }] }, " and the Cat"), p("cat")));
    expect(findMatches(editor.state.doc, "cat", false)).toHaveLength(3);
    expect(findMatches(editor.state.doc, "Cat", true)).toHaveLength(1);
    search(editor, "cat", false);
    expect(replaceMatches(editor, "$& $1 $$ \\n", true)).toBe(3);
    expect(plainText(json())).toBe("The $& $1 $$ \\n and the $& $1 $$ \\n\n$& $1 $$ \\n");
  });
  it("looks for signs as signs, and replaces one place or removes it", () => {
    start(doc(p("a.b axb a.b (x) İx")));
    expect(findMatches(editor.state.doc, "a.b", false)).toHaveLength(2);
    expect(findMatches(editor.state.doc, "(x)", false)).toHaveLength(1);
    expect(findMatches(editor.state.doc, "x", false).at(-1)!.to).toBe(editor.state.doc.content.size - 1);
    search(editor, "a.b", false);
    replaceMatches(editor, "", false);
    expect(searchOf(editor).matches).toHaveLength(1);
    expect(plainText(json())).toBe(" axb a.b (x) İx");
  });
});

describe("comments", () => {
  it("stay with their words when the text around them changes", () => {
    start(doc(p("the end and the end"), p("last")));
    const anchor = anchorOf(editor.state.doc, 13, 20)!;
    expect(anchor.quote).toBe("the end");
    editor.commands.insertContentAt(0, { type: "paragraph", content: [{ type: "text", text: "new the end start" }] });
    const [place] = findAnchors(editor.state.doc, [{ id: "c", anchor }]);
    expect(editor.state.doc.textBetween(place.from, place.to)).toBe("the end");
    expect(place.from).toBe(13 + 19);
    expect(findAnchors(editor.state.doc, [{ id: "c", anchor: { ...anchor, quote: "gone" } }])).toEqual([]);
  });
});

describe("code colours", () => {
  it("never change the code, whatever is in it", () => {
    for (const [language, code] of [["html", `<b class="x">&lt; "quoted" // </b>`], ["javascript", "const s = '// not a comment'; // class \"x\" 5"], ["python", "def f():\n  return '<span class=\"n\">'"]]) {
      const pieces = codePieces(code, language);
      expect(pieces.length, language).toBeGreaterThan(1);
      for (const { from, to } of pieces) expect(from >= 0 && to <= code.length && from < to).toBe(true);
    }
    const js = "const s = '// not a comment';";
    expect(codePieces(js, "javascript").filter((piece) => piece.class.includes("comment"))).toEqual([]);
    expect(codePieces("x", "plain")).toEqual([]);
  });
});
