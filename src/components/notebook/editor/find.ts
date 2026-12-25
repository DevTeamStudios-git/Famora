/** Find and replace. What is typed is looked for and written literally. */
import { Extension, type Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export type Match = { from: number; to: number };
export type Search = { query: string; exact: boolean; matches: Match[]; at: number };
const NOTHING: Search = { query: "", exact: false, matches: [], at: 0 };

/** Every place in the text, also where the words are partly bold. */
export function findMatches(doc: Node, query: string, exact: boolean): Match[] {
  if (!query) return [];
  const found: Match[] = [];
  const fold = (text: string) => (exact ? text : [...text].map((char) => { const small = char.toLowerCase(); return small.length === char.length ? small : char; }).join(""));
  const wanted = fold(query);
  doc.descendants((node, at) => {
    if (!node.isTextblock) return;
    // One character for everything that is not text, so places stay in step.
    const text = fold(node.textBetween(0, node.content.size, undefined, "\ufffc"));
    for (let from = text.indexOf(wanted); from >= 0 && found.length < 5000; from = text.indexOf(wanted, from + wanted.length)) found.push({ from: at + 1 + from, to: at + 1 + from + wanted.length });
    return false;
  });
  return found;
}
const key = new PluginKey<Search>("find");
export const searchOf = (editor: Editor) => key.getState(editor.state) ?? NOTHING;
export const Find = Extension.create({
  name: "noteFind",
  addProseMirrorPlugins: () => [new Plugin<Search>({
    key,
    state: {
      init: () => NOTHING,
      apply(tr, now) {
        const next: Pick<Search, "query" | "exact"> & { at?: number } = tr.getMeta(key) ?? now;
        if (next === now && !tr.docChanged) return now;
        const matches = findMatches(tr.doc, next.query, next.exact);
        return { query: next.query, exact: next.exact, matches, at: Math.max(0, Math.min(matches.length - 1, next.at ?? now.at)) };
      },
    },
    props: {
      decorations(state) {
        const { matches, at } = key.getState(state)!;
        return matches.length ? DecorationSet.create(state.doc, matches.map((match, index) => Decoration.inline(match.from, match.to, { class: index === at ? "n-found n-now" : "n-found" }))) : null;
      },
    },
  })],
});

export function search(editor: Editor, query: string, exact: boolean) {
  const from = editor.state.selection.from;
  const at = Math.max(0, findMatches(editor.state.doc, query, exact).findIndex((match) => match.from >= from));
  editor.view.dispatch(editor.state.tr.setMeta(key, { query, exact, at }).setMeta("addToHistory", false));
}
export function goTo(editor: Editor, step: number) {
  const { matches, at, query, exact } = searchOf(editor);
  if (!matches.length) return;
  const next = (at + step + matches.length) % matches.length;
  const { from, to } = matches[next];
  editor.view.dispatch(editor.state.tr.setMeta(key, { query, exact, at: next }).setSelection(TextSelection.create(editor.state.doc, from, to)).scrollIntoView());
}
export function replaceMatches(editor: Editor, words: string, all: boolean) {
  const { matches, at } = searchOf(editor);
  const which = all ? matches : matches.slice(at, at + 1);
  const tr = editor.state.tr;
  // insertText keeps the formatting of the words it replaces.
  for (const { from, to } of [...which].reverse()) if (words) tr.insertText(words, from, to); else tr.delete(from, to);
  if (tr.docChanged) editor.view.dispatch(tr);
  return which.length;
}
