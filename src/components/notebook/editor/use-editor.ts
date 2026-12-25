"use client";

import * as React from "react";
import { Extension } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import { useEditor, type Editor } from "@tiptap/react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import type { NoteNode } from "@/lib/notebook";
import { cleanHtml, isPictureData } from "@/lib/notes/html";
import { bytesOfData } from "@/lib/notes/pictures";
import { messageOf, type NoteSession } from "@/lib/notes/session";
import { CodeColors } from "@/components/notebook/editor/code-colors";
import { CommentMarks } from "@/components/notebook/editor/comment-marks";
import { showContent, toEditor } from "@/components/notebook/editor/content";
import { Find } from "@/components/notebook/editor/find";
import { noteExtensions } from "@/components/notebook/editor/nodes";
import { Pages } from "@/components/notebook/editor/pages";
import { TrackChanges } from "@/components/notebook/editor/track-changes";
import { useNotebook, useSession } from "@/components/notebook/context";

/** Puts picture files into the text, each once it is stored. */
export async function addPictures(editor: Editor, session: NoteSession, files: File[], fail: (message: string) => void) {
  for (const file of files) {
    try {
      const media = await session.addPicture(new Uint8Array(await file.arrayBuffer()));
      const alt = file.name.replace(/\.[^.]+$/, "").slice(0, 200);
      if (!editor.isDestroyed) editor.chain().focus().insertContent([{ type: "image", attrs: { media, alt } }, { type: "paragraph" }]).run();
    } catch (error) { fail(messageOf(error)); }
  }
}
const pictureFiles = (data: DataTransfer | null) => [...(data?.files ?? [])].filter((file) => file.type.startsWith("image/"));

const webPictures = (node: NoteNode): Set<string> => new Set([...(node.type === "image" && node.attrs?.src ? [String(node.attrs.src)] : []), ...(node.content ?? []).flatMap((child) => [...webPictures(child)])]);
/**
 * Pictures inside pasted HTML get a place with this note first. One that is only
 * an address becomes a link: showing it would tell its website that it was pasted.
 */
export function takePictures(html: string, session: NoteSession) {
  const clean = cleanHtml(html);
  if (!clean.includes("<img")) return clean;
  const page = new DOMParser().parseFromString(clean, "text/html");
  const known = webPictures(session.getContent());
  for (const image of page.querySelectorAll("img")) {
    const [media, src] = [image.getAttribute("data-media"), image.getAttribute("src") ?? ""];
    if (!media && !isPictureData(src)) {
      if (known.has(src)) continue;
      const link = page.createElement(image.closest("a") ? "span" : "a");
      if (link.localName === "a") link.setAttribute("href", src);
      link.textContent = image.getAttribute("alt")?.trim() || src;
      image.replaceWith(link);
      continue;
    }
    const id = crypto.randomUUID();
    if (media) void session.copyPicture(media, id).catch(() => {});
    else void session.addPicture(bytesOfData(src), id).catch(() => {});
    image.removeAttribute("src");
    image.setAttribute("data-media", id);
  }
  return page.body.innerHTML;
}

/**
 * The editor of one open note. Null while it starts; `whole` is false when the
 * note holds something the editor cannot show, and then it must stay unedited.
 */
export function useNoteEditor(session: NoteSession, { placeholder, onComment, onLink, onFootnote }: {
  placeholder: string; onComment?: (id: string) => void; onLink: (attrs: { id: string | null; label: string }) => void; onFootnote: (at: number, text: string) => void;
}) {
  const t = useT();
  const { settings } = useNotebook();
  const state = useSession(session)!;
  const [pages, setPages] = React.useState(1);
  const calls = React.useRef({ onComment, onLink, onFootnote });
  React.useEffect(() => { calls.current = { onComment, onLink, onFootnote }; });
  /* eslint-disable react-hooks/refs -- `calls` is read when something is clicked, never while rendering */
  const editor = useEditor({
    immediatelyRender: false,
    editable: false,
    extensions: [
      ...noteExtensions(session.picture), CodeColors, TrackChanges, Find,
      CommentMarks((id) => calls.current.onComment?.(id)),
      Pages.configure({ onCount: setPages }),
      Placeholder.configure({ placeholder }),
      Extension.create({ name: "noteTab", priority: 10, addKeyboardShortcuts() {
        return {
          // Escape first lets the keyboard leave the text with Tab.
          Tab: ({ editor: now }) => (now.isActive("codeBlock") ? now.commands.insertContent("  ") : now.commands.goToNextCell() || now.commands.indentBy(1)),
          "Shift-Tab": ({ editor: now }) => now.commands.goToPreviousCell() || now.commands.indentBy(-1),
        };
      } }),
    ],
    editorProps: {
      attributes: { class: "n-text", role: "textbox", "aria-label": t("Note content"), "aria-multiline": "true", "data-testid": "rich-note-content" },
      transformPastedHTML: (html: string) => takePictures(html, session),
      handlePaste(view, event) {
        const files = pictureFiles(event.clipboardData);
        // Word and spreadsheets put a picture of the text next to the text.
        if (!files.length || event.clipboardData?.getData("text/html")) return false;
        const active = (view.dom as HTMLElement & { editor?: Editor }).editor;
        if (active) void addPictures(active, session, files, (message) => toast.error(t(message)));
        return true;
      },
      handleDrop(view, event) {
        const files = pictureFiles(event.dataTransfer);
        const active = (view.dom as HTMLElement & { editor?: Editor }).editor;
        if (!files.length || !active) return false;
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (at) active.commands.setTextSelection(at.pos);
        void addPictures(active, session, files, (message) => toast.error(t(message)));
        return true;
      },
      handleClickOn(_, __, node, at) {
        if (node.type.name === "wikiLink") calls.current.onLink(node.attrs as { id: string | null; label: string });
        else if (node.type.name === "footnote") calls.current.onFootnote(at, node.attrs.text);
        else return false;
        return true;
      },
      handleKeyDown(view, event) {
        const { selection } = view.state;
        const node = "node" in selection ? (selection.node as { type: { name: string }; attrs: { id: string | null; label: string; text: string } }) : null;
        if (event.key !== "Enter" || !node) return false;
        if (node.type.name === "wikiLink") calls.current.onLink(node.attrs);
        else if (node.type.name === "footnote") calls.current.onFootnote(selection.from, node.attrs.text);
        else return false;
        return true;
      },
    },
    onUpdate: ({ editor: active, transaction }) => {
      if (!transaction.getMeta("from-elsewhere")) session.write(() => active.getJSON() as NoteNode);
    },
  }, [session]);
  /* eslint-enable react-hooks/refs */
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `shown` stands for the content
  const whole = React.useMemo(() => !editor || editor.isDestroyed || toEditor(editor.schema, session.getContent()) !== null, [editor, session, state.shown]);
  const editable = session.canEdit && whole;

  // The session owns the text; the editor follows when it changed by itself.
  React.useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    showContent(editor, session.getContent());
  }, [editor, session, state.shown]);
  React.useEffect(() => { if (editor && !editor.isDestroyed && editor.isEditable !== editable) editor.setEditable(editable, false); }, [editor, editable]);
  React.useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.view.dom.setAttribute("spellcheck", String(settings.notebookSpelling));
  }, [editor, settings.notebookSpelling]);
  return { editor, editable, whole, pages };
}
