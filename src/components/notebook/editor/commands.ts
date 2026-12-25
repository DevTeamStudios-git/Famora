/** What the toolbar does, apart from the buttons. */
import type { Editor } from "@tiptap/core";
import type { Mark } from "@tiptap/pm/model";
import { changeCase, type CaseChange } from "@/lib/notes/text";
import { pageRange } from "@/components/notebook/editor/pages";

export const SYMBOLS = ["©", "®", "™", "§", "•", "°", "±", "×", "÷", "≈", "≠", "≤", "≥", "α", "β", "π", "Σ", "∞", "←", "→"] as const;
export const TEXT_COLORS = [["#b3261e", "Red"], ["#c2410c", "Orange"], ["#8a6d00", "Yellow"], ["#2e7d32", "Green"], ["#00796b", "Teal"], ["#1565c0", "Blue"], ["#6a1b9a", "Purple"], ["#ad1457", "Pink"], ["#6d4c41", "Brown"], ["#5f6368", "Gray"]] as const;
export const HIGHLIGHTS = [["#ffeb3b", "Yellow"], ["#a5f3c4", "Green"], ["#a5d8ff", "Blue"], ["#ffc9de", "Pink"], ["#ffd59e", "Orange"], ["#dcc7ff", "Purple"]] as const;
/** Suggestions and links are not a matter of looks. */
const KEPT = ["insertion", "deletion", "link"];
const looks = (marks: readonly Mark[]) => marks.filter((mark) => !KEPT.includes(mark.type.name));

export function clearLooks(editor: Editor) {
  const { from, to } = editor.state.selection;
  const tr = editor.state.tr;
  for (const [name, mark] of Object.entries(editor.schema.marks)) if (!KEPT.includes(name)) tr.removeMark(from, to, mark);
  editor.state.doc.nodesBetween(from, to, (node, at) => {
    if (node.type.name === "heading") tr.setNodeMarkup(at, editor.schema.nodes.paragraph);
    else if (node.type.name === "paragraph" && (node.attrs.textAlign || node.attrs.indent)) tr.setNodeMarkup(at, undefined, {});
  });
  editor.view.dispatch(tr);
  editor.commands.focus();
}
export const looksAt = (editor: Editor): readonly Mark[] => looks(editor.state.selection.empty ? (editor.state.storedMarks ?? editor.state.selection.$from.marks()) : (editor.state.doc.nodeAt(editor.state.selection.from)?.marks ?? []));
export function applyLooks(editor: Editor, marks: readonly Mark[]) {
  const { from, to, empty } = editor.state.selection;
  if (empty) return false;
  const tr = editor.state.tr;
  for (const [name, mark] of Object.entries(editor.schema.marks)) if (!KEPT.includes(name)) tr.removeMark(from, to, mark);
  for (const mark of marks) tr.addMark(from, to, mark);
  editor.view.dispatch(tr);
  return true;
}
/** Every piece keeps its own formatting. */
export function changeCaseOf(editor: Editor, change: CaseChange, locale?: string) {
  const { from, to } = editor.state.selection;
  const pieces: { from: number; to: number; text: string; marks: readonly Mark[] }[] = [];
  let before = "";
  editor.state.doc.nodesBetween(from, to, (node, at) => {
    if (node.isTextblock) before = "";
    if (!node.isText) return;
    const [start, end] = [Math.max(from, at), Math.min(to, at + node.nodeSize)];
    const text = node.text!.slice(start - at, end - at);
    // A word may be half bold: only its first letter gets a capital.
    const glued = change === "title" && /[\p{L}\p{N}'’]$/u.test(before);
    const next = changeCase(glued ? `x${text}` : text, change, locale);
    pieces.push({ from: start, to: end, text: glued ? next.slice(1) : next, marks: node.marks });
    before = text;
  });
  const tr = editor.state.tr;
  for (const piece of pieces.reverse()) if (piece.text) tr.replaceWith(piece.from, piece.to, editor.schema.text(piece.text, piece.marks));
  editor.view.dispatch(tr);
  editor.commands.focus();
}
/** The words on the page with the caret, and the break before it. */
export function deletePage(editor: Editor) {
  const { from, to } = pageRange(editor);
  const { doc } = editor.state;
  if (from === 0 && to >= doc.content.size) return false;
  const before = doc.resolve(from).nodeBefore;
  return editor.chain().focus().deleteRange({ from: before?.type.name === "pageBreak" ? from - before.nodeSize : from, to }).run();
}
export function turnPicture(editor: Editor, by: 90 | -90) {
  const now = Number(editor.getAttributes("image").rotate) || 0;
  editor.chain().focus().updateAttributes("image", { rotate: (now + by + 360) % 360 }).run();
}
