import { describe, expect, it } from "vitest";
import { mergeNotes, sameValue } from "@/lib/notes/merge";
import { normalizeNoteContent, type NoteNode } from "@/lib/notebook";
import { documentText } from "@/lib/workspace";

const text = (value: string, ...marks: string[]): NoteNode => ({ type: "text", text: value, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const p = (value: string, ...marks: string[]): NoteNode => ({ type: "paragraph", ...(value ? { content: [text(value, ...marks)] } : {}) });
const doc = (...content: NoteNode[]): NoteNode => ({ type: "doc", content });
const task = (value: string, checked = false): NoteNode => ({ type: "taskItem", attrs: { checked }, content: [p(value)] });
const list = (...content: NoteNode[]): NoteNode => ({ type: "taskList", content });

describe("mergeNotes", () => {
  it("joins edits of different paragraphs", () => {
    const { value, conflicts } = mergeNotes(doc(p("a"), p("b"), p("c")), doc(p("a1"), p("b"), p("c"), p("d")), doc(p("a"), p("b"), p("c2")));
    expect(value).toEqual(doc(p("a1"), p("b"), p("c2"), p("d")));
    expect(conflicts).toBe(0);
  });
  it("joins edits of different words in one line", () => {
    const { value, conflicts } = mergeNotes(doc(p("Meet at noon in Paris")), doc(p("Meet at one in Paris")), doc(p("Meet at noon in Lyon")));
    expect(value).toEqual(doc(p("Meet at one in Lyon")));
    expect(conflicts).toBe(0);
  });
  it("keeps both when the same words changed", () => {
    const { value, conflicts } = mergeNotes(doc(p("noon")), doc(p("one")), doc(p("two")));
    expect(value).toEqual(doc(p("two"), p("one")));
    expect(conflicts).toBe(1);
  });
  it("keeps both when each wrote on at the same spot", () => {
    expect(mergeNotes(doc(p("Buy milk")), doc(p("Buy milk and eggs")), doc(p("Buy milk today")))).toEqual({ value: doc(p("Buy milk today"), p("Buy milk and eggs")), conflicts: 1 });
    expect(mergeNotes(doc(p("a")), doc(p("a"), p("here")), doc(p("a"), p("there")))).toEqual({ value: doc(p("a"), p("there"), p("here")), conflicts: 0 });
  });
  it("joins ticks and new items of one checklist", () => {
    const { value, conflicts } = mergeNotes(
      doc(list(task("milk"), task("bread"))), doc(list(task("milk", true), task("bread"))), doc(list(task("milk"), task("bread", true), task("eggs"))));
    expect(value).toEqual(doc(list(task("milk", true), task("bread", true), task("eggs"))));
    expect(conflicts).toBe(0);
  });
  it("joins a new word with new formatting and a new kind of line", () => {
    expect(mergeNotes(doc(p("plan")), doc(p("plans")), doc(p("plan", "bold"))).value).toEqual(doc(p("plans", "bold")));
    const heading = { type: "heading", attrs: { level: 1 }, content: [text("Trip")] };
    expect(mergeNotes(doc(p("Trip")), doc(heading), doc(p("Trip 2"))).value).toEqual(doc({ ...heading, content: [text("Trip 2")] }));
  });
  it("never lets a deletion win from an edit", () => {
    expect(mergeNotes(doc(p("a"), p("b")), doc(p("a")), doc(p("a"), p("b!")))).toEqual({ value: doc(p("a"), p("b!")), conflicts: 1 });
    expect(mergeNotes(doc(p("a"), p("b")), doc(p("b")), doc(p("a"))).value).toEqual(doc({ type: "paragraph" }));
  });
  it("does not double what both sides did alike", () => {
    const same = doc(p("a"), p("x"), p("y"));
    expect(mergeNotes(doc(p("a")), doc(p("a"), p("x"), p("y"), p("z")), same).conflicts).toBe(0);
    expect(mergeNotes(doc(p("a")), same, same)).toEqual({ value: same, conflicts: 0 });
    expect(mergeNotes(doc(p("a b")), doc(p("a"), p("b"), p("c")), doc(p("a"), p("b"))).value.content!.length).toBeLessThanOrEqual(5);
  });
  it("loses no new word, whatever happens, and always gives a valid note", () => {
    let seed = 11;
    const next = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    let word = 0;
    const fresh = () => `w${word++}`;
    const block = (): NoteNode => [() => p(`${fresh()} ${fresh()}`), () => list(task(fresh()), task(`${fresh()} ${fresh()}`, true)), () => ({ type: "codeBlock", content: [text(`${fresh()}\n${fresh()}`)] }), () => p("")][next(4)]();
    const change = (node: NoteNode): NoteNode => {
      if (node.type === "text") return { ...node, text: node.text!.split(" ").map((item) => (next(4) ? item : fresh())).join(" ") };
      const content = (node.content ?? []).flatMap((child) => {
        const roll = next(8);
        if (child.type === "text") return [change(child)];
        if (roll === 0 && node.type === "doc") return [];
        if (roll === 1 && node.type === "doc") return [child, block()];
        return roll < 5 ? [child] : [change(child)];
      });
      return { ...node, ...(node.content ? { content } : {}) };
    };
    const words = (node: NoteNode): string[] => (node.type === "text" ? node.text!.match(/w\d+/g) ?? [] : (node.content ?? []).flatMap(words));
    for (let round = 0; round < 400; round++) {
      const base = doc(...Array.from({ length: 1 + next(6) }, block));
      const [local, remote] = [change(base), change(base)];
      const { value } = mergeNotes(base, local, remote);
      const old = new Set(words(base));
      const kept = new Set(words(value));
      for (const item of [...words(local), ...words(remote)]) if (!old.has(item) && !kept.has(item)) throw new Error(`lost ${item}`);
      normalizeNoteContent(value);
      expect(sameValue(mergeNotes(base, local, base).value, local)).toBe(true);
      expect(sameValue(mergeNotes(base, base, remote).value, remote)).toBe(true);
    }
  });
  it("stays quick on a long note", () => {
    const lines = Array.from({ length: 5000 }, (_, index) => p(`line ${index}`));
    const start = performance.now();
    const { value } = mergeNotes(doc(...lines), doc(p("top"), ...lines), doc(...lines, p("end")));
    expect(performance.now() - start).toBeLessThan(1500);
    expect(documentText(value)).toMatch(/^top\nline 0\n[^]*\nend$/);
  });
});
