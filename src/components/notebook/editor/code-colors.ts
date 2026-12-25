/** Colours code while it is typed. The text itself is never touched. */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node } from "@tiptap/pm/model";
import { createLowlight } from "lowlight";
import bash from "highlight.js/lib/languages/bash";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import python from "highlight.js/lib/languages/python";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";

const lowlight = createLowlight({ javascript, typescript, python, html: xml, css, json, bash, sql, java, cpp, csharp });
export const CODE_LANGUAGES = [
  ["javascript", "JavaScript"], ["typescript", "TypeScript"], ["python", "Python"], ["html", "HTML"], ["css", "CSS"], ["json", "JSON"],
  ["bash", "Bash"], ["sql", "SQL"], ["java", "Java"], ["cpp", "C++"], ["csharp", "C#"], ["plain", "Plain text"],
] as const;

type Piece = { from: number; to: number; class: string };
type Tree = { type: string; value?: string; properties?: { className?: string[] }; children?: Tree[] };
/** Where each colour goes, counted from the start of the text. */
export function codePieces(text: string, language: string): Piece[] {
  // Very long code is left plain: colouring it would make typing slow.
  if (!lowlight.registered(language) || text.length > 30_000) return [];
  const pieces: Piece[] = [];
  let at = 0;
  const walk = (node: Tree, names: string[]) => {
    if (node.type === "text") {
      const end = at + node.value!.length;
      if (names.length) pieces.push({ from: at, to: end, class: names.join(" ") });
      at = end;
      return;
    }
    const own = [...names, ...(node.properties?.className ?? [])];
    node.children?.forEach((child) => walk(child, own));
  };
  walk(lowlight.highlight(language, text) as Tree, []);
  return pieces;
}

const known = new WeakMap<Node, Piece[]>();
function colors(doc: Node) {
  const found: Decoration[] = [];
  doc.descendants((node, at) => {
    if (node.type.name !== "codeBlock") return !node.isTextblock;
    let pieces = known.get(node);
    if (!pieces) known.set(node, (pieces = codePieces(node.textContent, String(node.attrs.language ?? ""))));
    for (const piece of pieces) found.push(Decoration.inline(at + 1 + piece.from, at + 1 + piece.to, { class: piece.class }));
    return false;
  });
  return DecorationSet.create(doc, found);
}
const key = new PluginKey<DecorationSet>("code-colors");
export const CodeColors = Extension.create({
  name: "codeColors",
  addProseMirrorPlugins: () => [new Plugin<DecorationSet>({
    key,
    state: { init: (_, state) => colors(state.doc), apply: (tr, now) => (tr.docChanged ? colors(tr.doc) : now) },
    props: { decorations: (state) => key.getState(state) },
  })],
});
