/**
 * Shows in the text what comments are about. A comment remembers the words and
 * a little of what is around them, and they are looked up again here; nothing
 * about comments is written into the note.
 */
import { Extension, type Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { CommentAnchor } from "@/lib/notes/organise";

export type AnchoredComment = { id: string; anchor: CommentAnchor };
export type Place = { id: string; from: number; to: number };

/** The text with, for every character, where it is in the document. */
function flatten(doc: Node) {
  let text = "";
  const places: number[] = [];
  doc.descendants((node, at) => {
    if (node.isText) { for (let index = 0; index < node.text!.length; index++) places.push(at + index); text += node.text; }
    else if (node.isTextblock && text) { places.push(at); text += "\n"; }
    else if (node.isInline && node.isLeaf) { places.push(at); text += "\ufffc"; }
  });
  return { text, places };
}
const sameEnd = (a: string, b: string) => { let size = 0; while (size < a.length && size < b.length && a.at(-1 - size) === b.at(-1 - size)) size++; return size; };
const sameStart = (a: string, b: string) => { let size = 0; while (size < a.length && size < b.length && a[size] === b[size]) size++; return size; };

export function findAnchors(doc: Node, comments: AnchoredComment[]): Place[] {
  if (!comments.length) return [];
  const { text, places } = flatten(doc);
  return comments.flatMap(({ id, anchor }) => {
    if (!anchor.quote) return [];
    let best = -1;
    let score = -1;
    for (let at = text.indexOf(anchor.quote); at >= 0; at = text.indexOf(anchor.quote, at + 1)) {
      const end = at + anchor.quote.length;
      const now = sameEnd(text.slice(Math.max(0, at - 60), at), anchor.before) + sameStart(text.slice(end, end + 60), anchor.after);
      if (now > score) [best, score] = [at, now];
    }
    return best < 0 ? [] : [{ id, from: places[best], to: places[best + anchor.quote.length - 1] + 1 }];
  });
}
/** What to remember about the selected words. */
export function anchorOf(doc: Node, from: number, to: number): CommentAnchor | null {
  const { text, places } = flatten(doc);
  const start = places.findIndex((place) => place >= from);
  let end = places.findIndex((place) => place >= to);
  if (end < 0) end = places.length;
  if (start < 0 || end <= start) return null;
  const quote = text.slice(start, Math.min(end, start + 500));
  return quote.trim() ? { quote, before: text.slice(Math.max(0, start - 60), start), after: text.slice(start + quote.length, start + quote.length + 60) } : null;
}

type State = { comments: AnchoredComment[]; active: string | null; marks: DecorationSet; places: Place[] };
const key = new PluginKey<State>("comment-marks");
export const placesOf = (editor: Editor) => key.getState(editor.state)?.places ?? [];
export const showComments = (editor: Editor, comments: AnchoredComment[], active: string | null) =>
  editor.view.dispatch(editor.state.tr.setMeta(key, { comments, active }).setMeta("addToHistory", false));

export const CommentMarks = (onPick: (id: string) => void) => Extension.create({
  name: "commentMarks",
  addProseMirrorPlugins: () => [new Plugin<State>({
    key,
    state: {
      init: () => ({ comments: [], active: null, marks: DecorationSet.empty, places: [] }),
      apply(tr, now) {
        const next: Pick<State, "comments" | "active"> | undefined = tr.getMeta(key);
        // While typing the marks just move along; they are looked up again when it is quiet.
        if (!next) return tr.docChanged ? { ...now, marks: now.marks.map(tr.mapping, tr.doc), places: now.places.map(({ id, from, to }) => ({ id, from: tr.mapping.map(from, 1), to: tr.mapping.map(to, -1) })) } : now;
        const places = findAnchors(tr.doc, next.comments);
        return { ...next, places, marks: DecorationSet.create(tr.doc, places.map(({ id, from, to }) => Decoration.inline(from, to, { class: id === next.active ? "n-comment n-now" : "n-comment", "data-comment": id }))) };
      },
    },
    props: {
      decorations: (state) => key.getState(state)!.marks,
      handleClick(_, __, event) {
        const id = (event.target as Element).closest?.("[data-comment]")?.getAttribute("data-comment");
        if (id) onPick(id);
        return false;
      },
    },
  })],
});
