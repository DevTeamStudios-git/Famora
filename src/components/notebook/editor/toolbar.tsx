"use client";

import * as React from "react";
import type { Mark } from "@tiptap/pm/model";
import { useEditorState, type Editor } from "@tiptap/react";
import { toast } from "sonner";
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Baseline, Bold, Braces, CalendarDays, CaseSensitive, Code2, FileX2, FlipHorizontal2, FlipVertical2, Heading, Highlighter, ImagePlus, IndentDecrease, IndentIncrease,
  Italic, Link2, List, ListChecks, ListOrdered, Mic, Minus, Paintbrush, Pilcrow, Quote, Redo2, RemoveFormatting, RotateCcw, RotateCw, SeparatorHorizontal, Sigma, SquareDashed, StickyNote, Strikethrough, Subscript, Superscript,
  Table2, TextCursorInput, Trash2, Underline, Undo2, type LucideIcon,
} from "lucide-react";
import { useLocale, useT } from "@/lib/i18n/client";
import { NOTE_FONTS, NOTE_FONT_SIZES } from "@/lib/notebook";
import type { NoteSession } from "@/lib/notes/session";
import { formatDate } from "@/lib/tools/settings";
import { useSuiteSettings } from "@/components/tools/provider";
import { Menu, type MenuEntry } from "@/components/notebook/menu";
import { CODE_LANGUAGES } from "@/components/notebook/editor/code-colors";
import { HIGHLIGHTS, SYMBOLS, TEXT_COLORS, applyLooks, changeCaseOf, clearLooks, deletePage, looksAt, turnPicture } from "@/components/notebook/editor/commands";
import type { Insert } from "@/components/notebook/editor/dialogs";
import { addPictures } from "@/components/notebook/editor/use-editor";
import { useVoice } from "@/components/notebook/voice";

function Tool({ icon: Icon, label, keys, on, off, run }: { icon: LucideIcon; label: string; keys?: string; on?: boolean; off?: boolean; run: () => void }) {
  return (
    <button type="button" className="n-tool" aria-label={label} title={keys ? `${label} (${keys})` : label} aria-pressed={on} disabled={off}
      // The selection stays where it is.
      onMouseDown={(event) => event.preventDefault()} onClick={run}><Icon size={18} aria-hidden /></button>
  );
}

const ACTIVE = ["bold", "italic", "underline", "strike", "subscript", "superscript", "bulletList", "orderedList", "taskList", "blockquote", "codeBlock", "code", "link", "table", "image", "textBox"] as const;
const swatch = (color: string) => <i className="n-swatch" style={{ background: color }} />;
/** `small`: the few tools a quick note needs. */
export function Toolbar({ editor, session, small = false, paged = false, insert }: { editor: Editor; session: NoteSession; small?: boolean; paged?: boolean; insert: (what: Insert) => void }) {
  const t = useT();
  const locale = useLocale();
  const { values } = useSuiteSettings();
  const files = React.useRef<HTMLInputElement>(null);
  const [paint, setPaint] = React.useState<readonly Mark[] | null>(null);
  const voice = useVoice((words) => editor.chain().focus().insertContent(`${words} `).run());
  const now = useEditorState({ editor, selector: ({ editor: active }) => ({
    ...(Object.fromEntries(ACTIVE.map((name) => [name, active.isActive(name)])) as Record<(typeof ACTIVE)[number], boolean>),
    level: active.isActive("heading") ? Number(active.getAttributes("heading").level) : 0,
    align: ["center", "right", "justify"].find((align) => active.isActive({ textAlign: align })) ?? "left",
    font: String(active.getAttributes("textStyle").fontFamily ?? ""), size: String(active.getAttributes("textStyle").fontSize ?? ""),
    language: String(active.getAttributes("codeBlock").language ?? "plain"),
    undo: active.can().undo(), redo: active.can().redo(), empty: active.state.selection.empty,
  }) });
  const chain = () => editor.chain().focus();

  // Copied looks go onto whatever is selected next.
  React.useEffect(() => {
    if (!paint) return;
    const done = () => window.setTimeout(() => { if (applyLooks(editor, paint)) setPaint(null); });
    const dom = editor.view.dom;
    const stop = (event: KeyboardEvent) => { if (event.key === "Escape") setPaint(null); else if (event.shiftKey) done(); };
    dom.addEventListener("pointerup", done);
    dom.addEventListener("keyup", stop);
    return () => { dom.removeEventListener("pointerup", done); dom.removeEventListener("keyup", stop); };
  }, [paint, editor]);

  const aligns = [["left", AlignLeft, t("Align left")], ["center", AlignCenter, t("Center")], ["right", AlignRight, t("Align right")], ["justify", AlignJustify, t("Justify")]] as const;
  const Align = aligns.find(([align]) => align === now.align)![1];
  const styles: MenuEntry[] = [
    { label: t("Normal text"), icon: Pilcrow, on: !now.level, run: () => chain().setParagraph().run() },
    ...([1, 2, 3, 4] as const).map((level) => ({ label: t("Heading {level}", { level }), on: now.level === level, keys: `Ctrl+Alt+${level}`, run: () => chain().setHeading({ level }).run() })),
  ];
  const picture: MenuEntry[] = [
    { label: t("Picture from this device"), icon: ImagePlus, run: () => files.current?.click() },
    { label: t("Picture from the web"), icon: Link2, run: () => insert("image") },
  ];
  const more: MenuEntry[] = [
    ...(small ? [] : picture),
    { label: t("Link to a note"), icon: StickyNote, run: () => insert("wiki") },
    !small && { label: t("Footnote"), icon: Superscript, run: () => insert({ footnote: null, text: "" }) },
    !small && { label: t("Text box"), icon: SquareDashed, run: () => (now.textBox ? chain().lift("textBox").run() : chain().wrapIn("textBox").run()) },
    { label: t("Date"), icon: CalendarDays, run: () => chain().insertContent(formatDate(new Date(), values, locale)).run() },
    { label: t("Symbol"), icon: Sigma, items: [{ label: t("Symbol"), grid: SYMBOLS.map((symbol) => ({ label: symbol, show: symbol, run: () => chain().insertContent(symbol).run() })) }] },
    "line",
    { label: t("Divider"), icon: Minus, run: () => chain().setHorizontalRule().run() },
    !small && { label: t("Page break"), icon: SeparatorHorizontal, run: () => chain().insertContent([{ type: "pageBreak" }, { type: "paragraph" }]).run() },
    !small && paged && { label: t("Delete this page"), icon: FileX2, danger: true, run: () => { if (deletePage(editor)) toast.success(t("The page was deleted."), { action: { label: t("Undo"), onClick: () => editor.commands.undo() } }); else toast.info(t("This is the only page.")); } },
  ];
  return (
    <div className="n-tools" role="toolbar" aria-label={t("Text formatting")}>
      <input ref={files} type="file" accept="image/*" multiple hidden onChange={(event) => { const chosen = [...(event.target.files ?? [])]; event.target.value = ""; void addPictures(editor, session, chosen, (message) => toast.error(t(message))); }} />
      <Tool icon={Undo2} label={t("Undo")} keys="Ctrl+Z" off={!now.undo} run={() => chain().undo().run()} />
      <Tool icon={Redo2} label={t("Redo")} keys="Ctrl+Y" off={!now.redo} run={() => chain().redo().run()} />
      <i className="n-gapline" />
      <Menu label={t("Text style")} className="n-tool" items={styles}>{now.level ? <b>H{now.level}</b> : <Heading size={18} aria-hidden />}</Menu>
      {!small && <>
        <select className="n-pick" aria-label={t("Font")} title={t("Font")} value={now.font} onChange={(event) => (event.target.value ? chain().setFontFamily(event.target.value).run() : chain().unsetFontFamily().run())}>
          <option value="">{t("Standard font")}</option>
          {NOTE_FONTS.map((font) => <option key={font} value={font} style={{ fontFamily: font }}>{font}</option>)}
        </select>
        <select className="n-pick small" aria-label={t("Text size")} title={t("Text size")} value={now.size} onChange={(event) => (event.target.value ? chain().setFontSize(event.target.value).run() : chain().unsetFontSize().run())}>
          <option value="">{t("Size")}</option>
          {[...new Set([...NOTE_FONT_SIZES, ...(now.size ? [now.size] : [])])].map((size) => <option key={size} value={size}>{parseInt(size, 10)}</option>)}
        </select>
      </>}
      <Tool icon={Bold} label={t("Bold")} keys="Ctrl+B" on={now.bold} run={() => chain().toggleBold().run()} />
      <Tool icon={Italic} label={t("Italic")} keys="Ctrl+I" on={now.italic} run={() => chain().toggleItalic().run()} />
      <Tool icon={Underline} label={t("Underline")} keys="Ctrl+U" on={now.underline} run={() => chain().toggleUnderline().run()} />
      <Tool icon={Strikethrough} label={t("Strikethrough")} on={now.strike} run={() => chain().toggleStrike().run()} />
      {!small && <>
        <Tool icon={Subscript} label={t("Subscript")} on={now.subscript} run={() => chain().toggleSubscript().run()} />
        <Tool icon={Superscript} label={t("Superscript")} on={now.superscript} run={() => chain().toggleSuperscript().run()} />
        <Menu label={t("Text color")} className="n-tool" items={[{ label: t("Text color"), grid: TEXT_COLORS.map(([color, name]) => ({ label: t(name), show: swatch(color), run: () => chain().setColor(color).run() })) }, "line", { label: t("Standard color"), run: () => chain().unsetColor().run() }]}><Baseline size={18} aria-hidden /></Menu>
      </>}
      <Menu label={t("Highlight")} className="n-tool" items={[{ label: t("Highlight"), grid: HIGHLIGHTS.map(([color, name]) => ({ label: t(name), show: swatch(color), run: () => chain().setHighlight({ color }).run() })) }, "line", { label: t("No highlight"), run: () => chain().unsetHighlight().run() }]}><Highlighter size={18} aria-hidden /></Menu>
      {!small && <>
        <Tool icon={Paintbrush} label={t("Copy the look")} on={paint !== null} run={() => (paint ? setPaint(null) : (setPaint(looksAt(editor)), toast.info(t("Now select the words that should look the same."))))} />
        <Tool icon={RemoveFormatting} label={t("Remove formatting")} off={now.empty} run={() => clearLooks(editor)} />
        <Menu label={t("Change case")} className="n-tool" disabled={now.empty} items={[["upper", t("UPPERCASE")], ["lower", t("lowercase")], ["title", t("Capitalize Each Word")]].map(([change, label]) => ({ label, run: () => changeCaseOf(editor, change as "upper", locale) }))}><CaseSensitive size={18} aria-hidden /></Menu>
        <i className="n-gapline" />
        <Menu label={t("Alignment")} className="n-tool" items={aligns.map(([align, icon, label]) => ({ label, icon, on: now.align === align, run: () => (align === "left" ? chain().unsetTextAlign().run() : chain().setTextAlign(align).run()) }))}><Align size={18} aria-hidden /></Menu>
      </>}
      <i className="n-gapline" />
      <Tool icon={List} label={t("Bullet list")} on={now.bulletList} run={() => chain().toggleBulletList().run()} />
      <Tool icon={ListOrdered} label={t("Numbered list")} on={now.orderedList} run={() => chain().toggleOrderedList().run()} />
      <Tool icon={ListChecks} label={t("Checklist")} on={now.taskList} run={() => chain().toggleTaskList().run()} />
      <Tool icon={IndentDecrease} label={t("Less indent")} keys="Shift+Tab" run={() => chain().indentBy(-1).run()} />
      <Tool icon={IndentIncrease} label={t("More indent")} keys="Tab" run={() => chain().indentBy(1).run()} />
      <i className="n-gapline" />
      <Tool icon={Quote} label={t("Quote")} on={now.blockquote} run={() => chain().toggleBlockquote().run()} />
      {!small && <Tool icon={Braces} label={t("Code in the line")} on={now.code} run={() => chain().toggleCode().run()} />}
      <Tool icon={Code2} label={t("Code block")} on={now.codeBlock} run={() => chain().toggleCodeBlock().run()} />
      {now.codeBlock && (
        <select className="n-pick" aria-label={t("Programming language")} value={now.language} onChange={(event) => chain().updateAttributes("codeBlock", { language: event.target.value }).run()}>
          {!CODE_LANGUAGES.some(([language]) => language === now.language) && <option value={now.language}>{now.language}</option>}
          {CODE_LANGUAGES.map(([language, name]) => <option key={language} value={language}>{language === "plain" ? t(name) : name}</option>)}
        </select>
      )}
      <Tool icon={Link2} label={t("Link")} keys="Ctrl+K" on={now.link} run={() => insert("link")} />
      {small && <Menu label={t("Picture")} className="n-tool" items={picture}><ImagePlus size={18} aria-hidden /></Menu>}
      {!small && <Menu label={t("Table")} className="n-tool" items={now.table ? [
        { label: t("Row above"), run: () => chain().addRowBefore().run() }, { label: t("Row below"), run: () => chain().addRowAfter().run() },
        { label: t("Column before"), run: () => chain().addColumnBefore().run() }, { label: t("Column after"), run: () => chain().addColumnAfter().run() }, "line",
        { label: t("Join or split cells"), run: () => chain().mergeOrSplit().run() }, { label: t("Heading row"), run: () => chain().toggleHeaderRow().run() }, "line",
        { label: t("Delete row"), run: () => chain().deleteRow().run() }, { label: t("Delete column"), run: () => chain().deleteColumn().run() }, { label: t("Delete table"), danger: true, run: () => chain().deleteTable().run() },
      ] : [{ label: t("Add a table"), icon: Table2, run: () => insert("table") }]}><Table2 size={18} aria-hidden /></Menu>}
      <Menu label={t("Insert")} className="n-tool" items={more}><TextCursorInput size={18} aria-hidden /></Menu>
      {voice.possible && <Tool icon={Mic} label={voice.listening ? t("Stop listening") : t("Dictate")} on={voice.listening} run={voice.toggle} />}
      {now.image && (
        <span className="n-imagetools" role="group" aria-label={t("Picture")}>
          <Tool icon={RotateCcw} label={t("Turn left")} run={() => turnPicture(editor, -90)} />
          <Tool icon={RotateCw} label={t("Turn right")} run={() => turnPicture(editor, 90)} />
          <Tool icon={FlipHorizontal2} label={t("Flip sideways")} run={() => chain().updateAttributes("image", { flipX: !editor.getAttributes("image").flipX }).run()} />
          <Tool icon={FlipVertical2} label={t("Flip upside down")} run={() => chain().updateAttributes("image", { flipY: !editor.getAttributes("image").flipY }).run()} />
          <select className="n-pick" aria-label={t("Picture width")} value={String(editor.getAttributes("image").width ?? "")} onChange={(event) => chain().updateAttributes("image", { width: Number(event.target.value) || null }).run()}>
            <option value="">{t("Full width")}</option>
            {[...new Set([150, 300, 450, 600, ...(editor.getAttributes("image").width ? [Number(editor.getAttributes("image").width)] : [])])].sort((a, b) => a - b).map((width) => <option key={width} value={width}>{width} px</option>)}
          </select>
          <Tool icon={TextCursorInput} label={t("Describe the picture")} run={() => insert("alt")} />
          <Tool icon={Trash2} label={t("Delete picture")} run={() => chain().deleteSelection().run()} />
        </span>
      )}
    </div>
  );
}
