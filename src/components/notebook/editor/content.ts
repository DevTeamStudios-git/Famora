/** Between a note as it is stored and the editor's own document. */
import type { Editor } from "@tiptap/core";
import { Fragment, Mark, Slice, type Node, type Schema } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import type { NoteNode } from "@/lib/notebook";
import { UNTRACKED } from "@/components/notebook/editor/track-changes";

/** The editor wants formatting in its own order, and some kinds never together. */
function fitted(schema: Schema, node: NoteNode): NoteNode {
  const { marks, content } = node;
  let set: readonly Mark[] = Mark.none;
  for (const mark of marks ?? []) set = schema.marks[mark.type].create(mark.attrs).addToSet(set);
  return {
    ...node,
    ...(marks ? { marks: set.map((mark) => mark.toJSON()) } : {}),
    // Every block needs a line to write on.
    ...(content?.length || !["doc", "blockquote", "textBox", "listItem", "taskItem", "tableCell", "tableHeader"].includes(node.type)
      ? content ? { content: content.map((child) => fitted(schema, child)) } : {}
      : { content: [{ type: "paragraph" }] }),
  };
}
/** Null when the editor could not show all of it; then it must not be edited. */
export function toEditor(schema: Schema, content: NoteNode): Node | null {
  try {
    const doc = schema.nodeFromJSON(fitted(schema, content));
    doc.check();
    return doc;
  } catch { return null; }
}

/** Pairs of blocks that are the same in both, in order. */
function common(a: Node, b: Node): [number, number][] {
  const [rows, columns] = [a.childCount, b.childCount];
  if (rows * columns > 400_000) return [];
  const best = Array.from({ length: rows + 1 }, () => new Uint32Array(columns + 1));
  for (let i = rows - 1; i >= 0; i--)
    for (let j = columns - 1; j >= 0; j--) best[i][j] = a.child(i).eq(b.child(j)) ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < rows && j < columns; ) {
    if (a.child(i).eq(b.child(j))) pairs.push([i++, j++]);
    else if (best[i + 1][j] >= best[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}
/** Changes only what is different, so the caret stays where the member is writing. */
export function changeTo(tr: Transaction, next: Node): Transaction {
  const now = tr.doc;
  const start = (node: Node, index: number) => { let at = 0; for (let i = 0; i < index; i++) at += node.child(i).nodeSize; return at; };
  const gaps: [number, number, number, number][] = [];
  let [i, j] = [0, 0];
  for (const [a, b] of [...common(now, next), [now.childCount, next.childCount] as [number, number]]) {
    if (a > i || b > j) gaps.push([i, a, j, b]);
    [i, j] = [a + 1, b + 1];
  }
  for (const [fromA, toA, fromB, toB] of gaps.reverse()) {
    const [old, fresh] = [[start(now, fromA), start(now, toA)], [start(next, fromB), start(next, toB)]];
    const [before, after] = [now.slice(old[0], old[1]).content, next.slice(fresh[0], fresh[1]).content];
    const same = before.findDiffStart(after);
    if (same === null) continue;
    let end = before.findDiffEnd(after)!;
    // The same letters may count from both sides.
    const overlap = same - Math.min(end.a, end.b);
    if (overlap > 0) end = { a: end.a + overlap, b: end.b + overlap };
    tr.replace(old[0] + same, old[0] + end.a, next.slice(fresh[0] + same, fresh[0] + end.b));
  }
  // A cut through half a list can be closed differently than meant.
  if (!tr.doc.eq(next)) tr.replace(0, tr.doc.content.size, new Slice(Fragment.from(next.content), 0, 0));
  return tr;
}
/** Shows what changed elsewhere. It is not the member's own step to undo. */
export function showContent(editor: Editor, content: NoteNode) {
  const next = toEditor(editor.schema, content);
  if (!next) return false;
  const tr = changeTo(editor.state.tr, next);
  if (tr.docChanged) editor.view.dispatch(tr.setMeta(UNTRACKED, true).setMeta("addToHistory", false).setMeta("from-elsewhere", true));
  return true;
}
