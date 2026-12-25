/**
 * Track Changes. While it is on, new words are marked as suggested, and
 * removed words stay in place, marked, until somebody decides about them.
 *
 * Splitting and joining paragraphs, and removing pictures or whole empty
 * blocks, happens at once: only words can carry a suggestion.
 */
import { Extension, type Editor } from "@tiptap/core";
import { Fragment, Slice, type Mark, type Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { ChangeSet } from "@tiptap/pm/changeset";

type Tracking = { on: boolean; by: string };
const key = new PluginKey<Tracking>("track-changes");
/** On changes that decide about suggestions, or come from elsewhere. */
export const UNTRACKED = "untracked";
export const setTracking = (editor: Editor, tracking: Tracking) => {
  const now = key.getState(editor.state);
  if (now?.on !== tracking.on || now.by !== tracking.by) editor.view.dispatch(editor.state.tr.setMeta(key, tracking).setMeta("addToHistory", false));
};

/** The removed words, marked. Words this member only suggested themself are really gone. */
function marked(content: Fragment, mark: Mark, by: string): Fragment {
  const parts: Node[] = [];
  content.forEach((node) => {
    if (!node.isInline) return void parts.push(node.copy(marked(node.content, mark, by)));
    if (node.marks.some((one) => one.type.name === "insertion" && one.attrs.by === by)) return;
    parts.push(node.marks.some((one) => one.type === mark.type) ? node : node.mark(mark.addToSet(node.marks)));
  });
  return Fragment.fromArray(parts);
}
const holdsWords = (content: Fragment) => { let found = false; content.descendants((node) => { found ||= node.isInline; return !found; }); return found; };

function track(transactions: readonly Transaction[], before: EditorState, after: EditorState, by: string) {
  const changes = transactions.reduce((set, tr) => set.addSteps(tr.doc, tr.mapping.maps, null), ChangeSet.create(before.doc)).changes;
  if (!changes.length) return null;
  const attrs = { by, at: new Date().toISOString().slice(0, 16) };
  const added = after.schema.marks.insertion.create(attrs);
  const removed = after.schema.marks.deletion.create(attrs);
  const tr = after.tr;
  let caret: number | null = null;
  // From the end, so earlier places stay where they are.
  for (const { fromA, toA, fromB, toB } of [...changes].reverse()) {
    if (toB > fromB) tr.removeMark(fromB, toB, after.schema.marks.deletion).addMark(fromB, toB, added);
    if (toA === fromA) continue;
    const gone = before.doc.slice(fromA, toA);
    const content = marked(gone.content, removed, by);
    if (!holdsWords(content)) continue;
    const size = tr.doc.content.size;
    tr.replace(fromB, fromB, new Slice(content, gone.openStart, gone.openEnd));
    if (toB > fromB || changes.length > 1) continue;
    // Backspace leaves the caret before the word, Delete after it.
    const forward = before.selection.empty && before.selection.head === fromA;
    caret = forward ? fromB + (tr.doc.content.size - size) : fromB;
  }
  if (!tr.docChanged) return null;
  if (caret !== null) tr.setSelection(TextSelection.near(tr.doc.resolve(caret), caret === changes[0].fromB ? -1 : 1));
  return tr.setMeta(UNTRACKED, true);
}

export const TrackChanges = Extension.create({
  name: "trackChanges",
  addProseMirrorPlugins: () => [new Plugin<Tracking>({
    key,
    state: { init: () => ({ on: false, by: "" }), apply: (tr, now) => tr.getMeta(key) ?? now },
    appendTransaction(transactions, before, after) {
      const { on, by } = key.getState(after)!;
      if (!on || !transactions.some((tr) => tr.docChanged) || transactions.some((tr) => tr.getMeta(UNTRACKED) || tr.getMeta("history$"))) return null;
      return track(transactions, before, after, by);
    },
  })],
});

export type Suggestion = { from: number; to: number; type: "insertion" | "deletion"; by: string; at: string; text: string };
export function suggestionsIn(doc: Node): Suggestion[] {
  const found: Suggestion[] = [];
  doc.descendants((node, at) => {
    if (!node.isInline) return;
    for (const mark of node.marks) {
      const type = mark.type.name;
      if (type !== "insertion" && type !== "deletion") continue;
      const last = found.findLast((one) => one.type === type);
      if (last && last.to === at && last.by === mark.attrs.by) { last.to = at + node.nodeSize; last.text += node.text ?? ""; }
      else found.push({ from: at, to: at + node.nodeSize, type, by: mark.attrs.by, at: mark.attrs.at, text: node.text ?? "" });
    }
  });
  return found;
}
export function decide(editor: Editor, accept: boolean, which: Suggestion[] = suggestionsIn(editor.state.doc)) {
  const tr = editor.state.tr;
  const { marks } = editor.schema;
  for (const { from, to, type } of [...which].sort((a, b) => b.from - a.from))
    if ((type === "insertion") === accept) tr.removeMark(from, to, marks[type]);
    else tr.delete(from, to);
  if (tr.docChanged) editor.view.dispatch(tr.setMeta(UNTRACKED, true));
}
