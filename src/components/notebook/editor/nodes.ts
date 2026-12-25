/** What a note can hold, as the editor sees it. The rules for storing it are in src/lib/notebook.ts. */
import { Extension, Mark, Node, mergeAttributes, type Extensions } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Highlight from "@tiptap/extension-highlight";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { TableKit } from "@tiptap/extension-table";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import TextAlign from "@tiptap/extension-text-align";
import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import { NOTE_INDENTS, safeNoteLink } from "@/lib/notebook";
import { imageView, type LoadPicture } from "@/components/notebook/editor/image-view";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    noteIndent: { indentBy: (step: 1 | -1) => ReturnType };
  }
}

const flag = (name: string) => ({
  default: false,
  parseHTML: (element: HTMLElement) => element.getAttribute(`data-${name}`) === "true",
  renderHTML: () => ({}),
});
const Picture = (load: LoadPicture) => Node.create({
  name: "image", group: "block", atom: true, draggable: true, selectable: true,
  addAttributes: () => ({
    media: { default: null, parseHTML: (element: HTMLElement) => element.getAttribute("data-media"), renderHTML: ({ media }: Record<string, unknown>) => (media ? { "data-media": media } : {}) },
    src: { default: null, parseHTML: (element: HTMLElement) => (element.hasAttribute("data-media") ? null : element.getAttribute("src")) },
    alt: { default: "" },
    width: { default: null, parseHTML: (element: HTMLElement) => Number(element.getAttribute("data-width")) || null, renderHTML: ({ width }: Record<string, unknown>) => (width ? { "data-width": width } : {}) },
    rotate: { default: 0, parseHTML: (element: HTMLElement) => Number(element.getAttribute("data-rotate")) || 0, renderHTML: ({ rotate }: Record<string, unknown>) => (rotate ? { "data-rotate": rotate } : {}) },
    flipX: { ...flag("flip-x"), renderHTML: ({ flipX }: Record<string, unknown>) => (flipX ? { "data-flip-x": "true" } : {}) },
    flipY: { ...flag("flip-y"), renderHTML: ({ flipY }: Record<string, unknown>) => (flipY ? { "data-flip-y": "true" } : {}) },
  }),
  parseHTML: () => [{ tag: "img[data-media]" }, { tag: "img[src]" }],
  renderHTML: ({ HTMLAttributes }) => ["img", HTMLAttributes],
  addNodeView: () => imageView(load),
});

const PageBreak = Node.create({
  name: "pageBreak", group: "block", atom: true, selectable: true,
  parseHTML: () => [{ tag: "div[data-page-break]" }],
  renderHTML: () => ["div", { "data-page-break": "true" }],
});
const TextBox = Node.create({
  name: "textBox", group: "block", content: "block+", defining: true,
  parseHTML: () => [{ tag: "div[data-box]" }],
  renderHTML: () => ["div", { "data-box": "true" }, 0],
});
const Footnote = Node.create({
  name: "footnote", group: "inline", inline: true, atom: true, selectable: true,
  addAttributes: () => ({ text: { default: "", parseHTML: (element: HTMLElement) => element.getAttribute("data-footnote") ?? "", renderHTML: ({ text }: Record<string, unknown>) => ({ "data-footnote": text, title: text }) } }),
  parseHTML: () => [{ tag: "sup[data-footnote]", priority: 100 }],
  renderHTML: ({ HTMLAttributes }) => ["sup", HTMLAttributes],
});
const WikiLink = Node.create({
  name: "wikiLink", group: "inline", inline: true, atom: true, selectable: true,
  addAttributes: () => ({
    id: { default: null, parseHTML: (element: HTMLElement) => element.getAttribute("data-wiki") || null, renderHTML: ({ id }: Record<string, unknown>) => ({ "data-wiki": id ?? "" }) },
    label: { default: "", parseHTML: (element: HTMLElement) => (element.textContent ?? "").replace(/^\[\[|\]\]$/g, ""), renderHTML: () => ({}) },
  }),
  parseHTML: () => [{ tag: "span[data-wiki]", priority: 100 }],
  renderHTML: ({ node, HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { role: "link", tabindex: "0" }), `[[${node.attrs.label}]]`],
  renderText: ({ node }) => `[[${node.attrs.label}]]`,
});

/** Suggested changes. A suggestion does not grow while typing next to it with Track Changes off. */
const suggestion = (name: "insertion" | "deletion", tag: "ins" | "del") => Mark.create({
  name, inclusive: false, excludes: "",
  addAttributes: () => ({
    by: { default: "", parseHTML: (element: HTMLElement) => element.getAttribute("data-by") ?? "", renderHTML: ({ by }: Record<string, unknown>) => ({ "data-by": by }) },
    at: { default: "", parseHTML: (element: HTMLElement) => element.getAttribute("data-at") ?? "", renderHTML: ({ at }: Record<string, unknown>) => ({ "data-at": at }) },
  }),
  parseHTML: () => [{ tag: `${tag}[data-by]`, priority: 100 }],
  renderHTML: ({ HTMLAttributes }) => [tag, HTMLAttributes, 0],
});

const Indent = Extension.create({
  name: "noteIndent",
  addGlobalAttributes: () => [{
    types: ["paragraph", "heading"],
    attributes: { indent: { default: 0, parseHTML: (element) => Number(element.getAttribute("data-indent")) || 0, renderHTML: ({ indent }) => (indent ? { "data-indent": indent, style: `margin-inline-start: ${Number(indent) * 2}em` } : {}) } },
  }],
  addCommands: () => ({
    indentBy: (step) => ({ state, tr, dispatch, commands }) => {
      if (step > 0 ? commands.sinkListItem("listItem") || commands.sinkListItem("taskItem") : commands.liftListItem("listItem") || commands.liftListItem("taskItem")) return true;
      let changed = false;
      state.doc.nodesBetween(state.selection.from, state.selection.to, (node, at) => {
        if (node.type.name !== "paragraph" && node.type.name !== "heading") return;
        const indent = Math.max(0, Math.min(NOTE_INDENTS, Number(node.attrs.indent) + step));
        if (indent !== node.attrs.indent) { changed = true; if (dispatch) tr.setNodeAttribute(at, "indent", indent); }
      });
      return changed;
    },
  }),
});

export const noteExtensions = (load: LoadPicture): Extensions => [
  StarterKit.configure({
    heading: { levels: [1, 2, 3, 4] }, trailingNode: false,
    link: { openOnClick: false, isAllowedUri: safeNoteLink, defaultProtocol: "https" },
  }),
  TaskList, TaskItem.configure({ nested: true }),
  TableKit.configure({ table: { resizable: false } }),
  TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right", "justify"] }),
  TextStyle, Color, FontFamily, FontSize, Highlight.configure({ multicolor: true }), Subscript, Superscript,
  Indent, Picture(load), PageBreak, TextBox, Footnote, WikiLink, suggestion("insertion", "ins"), suggestion("deletion", "del"),
];
