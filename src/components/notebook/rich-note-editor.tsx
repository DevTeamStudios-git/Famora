"use client";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { Bold, Italic, Underline, List, ListOrdered, ListChecks, Heading2, Quote, Code2, Undo2, Redo2, Link2, Minus } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { safeNoteLink, type NoteNode } from "@/lib/notebook";
import { cleanHtml } from "@/lib/notes/html";
import { useT } from "@/lib/i18n/client";

export default function RichNoteEditor({ content, editable, onChange }: { content: NoteNode; editable: boolean; onChange: (document: NoteNode) => void }) {
  const t = useT();
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, isAllowedUri: safeNoteLink } }), TaskList, TaskItem.configure({ nested: true })],
    content, immediatelyRender: false, editable,
    editorProps: { transformPastedHTML: cleanHtml, attributes: { class: "min-h-[380px] outline-none px-5 py-6 sm:px-9", role: "textbox", "aria-label": t("Note content"), "aria-multiline": "true", "data-testid": "rich-note-content" } },
    onUpdate: ({ editor: active }) => onChange(active.getJSON() as NoteNode),
  });
  useEffect(() => { editor?.setEditable(editable); }, [editor, editable]);
  const state = useEditorState({ editor, selector: ({ editor: active }) => active ? { bold: active.isActive("bold"), italic: active.isActive("italic"), underline: active.isActive("underline"), heading: active.isActive("heading"), bullet: active.isActive("bulletList"), ordered: active.isActive("orderedList"), task: active.isActive("taskList"), quote: active.isActive("blockquote"), code: active.isActive("codeBlock"), link: active.isActive("link") } : null });
  if (!editor) return <div className="min-h-[380px] animate-pulse rounded-2xl bg-muted/40" aria-label={t("Preparing editor")} />;
  const tools = [
    { label: t("Bold"), icon: Bold, active: state?.bold, action: () => editor.chain().focus().toggleBold().run() },
    { label: t("Italic"), icon: Italic, active: state?.italic, action: () => editor.chain().focus().toggleItalic().run() },
    { label: t("Underline"), icon: Underline, active: state?.underline, action: () => editor.chain().focus().toggleUnderline().run() },
    { label: t("Heading"), icon: Heading2, active: state?.heading, action: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { label: t("Bullet list"), icon: List, active: state?.bullet, action: () => editor.chain().focus().toggleBulletList().run() },
    { label: t("Numbered list"), icon: ListOrdered, active: state?.ordered, action: () => editor.chain().focus().toggleOrderedList().run() },
    { label: t("Checklist"), icon: ListChecks, active: state?.task, action: () => editor.chain().focus().toggleTaskList().run() },
    { label: t("Quote"), icon: Quote, active: state?.quote, action: () => editor.chain().focus().toggleBlockquote().run() },
    { label: t("Code block"), icon: Code2, active: state?.code, action: () => editor.chain().focus().toggleCodeBlock().run() },
    { label: t("Link"), icon: Link2, active: state?.link, action: () => { const href = window.prompt(t("Link address (https:// or mailto:)"), editor.getAttributes("link").href || "https://"); if (href === null) return; if (!href) editor.chain().focus().unsetLink().run(); else if (safeNoteLink(href)) editor.chain().focus().setLink({ href }).run(); else window.alert(t("Use an HTTP, HTTPS or email link.")); } },
    { label: t("Divider"), icon: Minus, active: false, action: () => editor.chain().focus().setHorizontalRule().run() },
    { label: t("Undo"), icon: Undo2, active: false, action: () => editor.chain().focus().undo().run() },
    { label: t("Redo"), icon: Redo2, active: false, action: () => editor.chain().focus().redo().run() },
  ];
  return <div className="overflow-hidden rounded-2xl border border-input bg-card focus-within:border-ring">
    {editable && <div className="flex flex-wrap gap-1 border-b border-border bg-muted/50 p-1.5" role="toolbar" aria-label={t("Text formatting")}>{tools.map(tool => <Button key={tool.label} type="button" variant={tool.active ? "secondary" : "ghost"} size="iconSm" aria-label={tool.label} title={tool.label} aria-pressed={tool.active} onClick={tool.action}><tool.icon /></Button>)}</div>}
    <div className="mx-auto max-w-[72ch] [&_.tiptap]:text-[15px] [&_.tiptap]:leading-7 [&_.tiptap_p]:my-2 [&_.tiptap_h1]:my-5 [&_.tiptap_h1]:text-[26px] [&_.tiptap_h1]:font-medium [&_.tiptap_h2]:my-4 [&_.tiptap_h2]:text-xl [&_.tiptap_h2]:font-medium [&_.tiptap_h3]:my-3 [&_.tiptap_h3]:text-lg [&_.tiptap_h3]:font-medium [&_.tiptap_ul]:list-disc [&_.tiptap_ul]:pl-6 [&_.tiptap_ol]:list-decimal [&_.tiptap_ol]:pl-6 [&_.tiptap_blockquote]:border-l-2 [&_.tiptap_blockquote]:border-primary/40 [&_.tiptap_blockquote]:pl-4 [&_.tiptap_blockquote]:text-muted-foreground [&_.tiptap_pre]:overflow-auto [&_.tiptap_pre]:rounded-lg [&_.tiptap_pre]:bg-muted [&_.tiptap_pre]:p-4 [&_.tiptap_code]:font-mono [&_.tiptap_a]:text-primary [&_.tiptap_a]:underline [&_.tiptap_a]:underline-offset-4 [&_.tiptap_hr]:my-5 [&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-0 [&_li[data-type=taskItem]]:flex [&_li[data-type=taskItem]]:gap-3 [&_li[data-type=taskItem]>label]:mt-2 [&_li[data-type=taskItem]>div]:flex-1"><EditorContent editor={editor} /></div>
  </div>;
}
