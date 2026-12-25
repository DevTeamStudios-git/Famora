"use client";

import * as React from "react";
import type { Editor } from "@tiptap/react";
import { useT } from "@/lib/i18n/client";
import { safeImageAddress, safeNoteLink } from "@/lib/notebook";
import { shownOf } from "@/lib/notes/listing";
import { isLocked } from "@/lib/notes/locked";
import { useNotebook } from "@/components/notebook/context";
import { Button, ToolDialog } from "@/components/tools/ui";

type Field = { name: string; label: string; value?: string; type?: string; min?: number; max?: number; long?: boolean; hint?: string };
/** A few fields and one answer. `onDone` gives back what is wrong, if anything. */
export function FieldsDialog({ title, description, action, fields, extra, onDone, onClose }: {
  title: string; description?: string; action: string; fields: Field[]; extra?: { label: string; run: () => void }; onDone: (values: Record<string, string>) => string | void; onClose: () => void;
}) {
  const t = useT();
  const id = React.useId();
  const [problem, setProblem] = React.useState("");
  return (
    <ToolDialog title={title} description={description} open onClose={onClose}>
      <form className="t-group" noValidate onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const values = Object.fromEntries([...new FormData(event.currentTarget)].map(([name, value]) => [name, String(value)]));
        const wrong = onDone(values);
        if (wrong) setProblem(wrong); else onClose();
      }}>
        {fields.map(({ name, label, value = "", type = "text", long, hint, ...rest }, index) => (
          <div key={name} className="n-field">
            <label htmlFor={`${id}${name}`}>{label}</label>
            {long
              ? <textarea id={`${id}${name}`} name={name} className="t-field" rows={4} defaultValue={value} maxLength={2000} data-autofocus={index ? undefined : ""} />
              : <input id={`${id}${name}`} name={name} className="t-field" type={type} defaultValue={value} data-autofocus={index ? undefined : ""} aria-describedby={hint ? `${id}${name}h` : undefined} {...rest} />}
            {hint && <span id={`${id}${name}h`} className="t-muted">{hint}</span>}
          </div>
        ))}
        {problem && <p role="alert" className="n-problem">{problem}</p>}
        <div className="t-actions">
          {extra && <Button look="danger" onClick={() => { extra.run(); onClose(); }}>{extra.label}</Button>}
          <Button onClick={onClose}>{t("Cancel")}</Button>
          <Button look="primary" type="submit">{action}</Button>
        </div>
      </form>
    </ToolDialog>
  );
}

export type Insert = "link" | "image" | "alt" | "table" | "goal" | "wiki" | { footnote: number | null; text: string };
export function InsertDialog({ what, editor, goal, onGoal, onClose }: { what: Insert; editor: Editor; goal: number; onGoal: (goal: number) => void; onClose: () => void }) {
  const t = useT();
  if (what === "wiki") return <WikiDialog editor={editor} onClose={onClose} />;
  if (typeof what === "object")
    return (
      <FieldsDialog title={t("Footnote")} action={t("Save")} onClose={onClose} fields={[{ name: "text", label: t("Footnote text"), value: what.text, long: true }]}
        extra={what.footnote === null ? undefined : { label: t("Delete"), run: () => editor.chain().focus().deleteRange({ from: what.footnote!, to: what.footnote! + 1 }).run() }}
        onDone={({ text }) => {
          if (!text.trim()) return t("Write something first.");
          if (what.footnote === null) editor.chain().focus().insertContent({ type: "footnote", attrs: { text: text.trim() } }).run();
          else editor.view.dispatch(editor.state.tr.setNodeAttribute(what.footnote, "text", text.trim()));
        }} />
    );
  if (what === "link") {
    const now = String(editor.getAttributes("link").href ?? "");
    const words = editor.state.selection.empty && !now;
    return (
      <FieldsDialog title={t("Link")} action={t("Save")} onClose={onClose}
        fields={[{ name: "href", label: t("Link address (https:// or mailto:)"), value: now, type: "url" }, ...(words ? [{ name: "text", label: t("Words to show") }] : [])]}
        extra={now ? { label: t("Remove link"), run: () => editor.chain().focus().extendMarkRange("link").unsetLink().run() } : undefined}
        onDone={({ href, text }) => {
          const address = /^[a-z][a-z0-9+.-]*:/i.test(href.trim()) ? href.trim() : href.trim() && `https://${href.trim()}`;
          if (!address || !safeNoteLink(address)) return t("Use an HTTP, HTTPS or email link.");
          if (words) editor.chain().focus().insertContent({ type: "text", text: text.trim() || address, marks: [{ type: "link", attrs: { href: address } }] }).run();
          else editor.chain().focus().extendMarkRange("link").setLink({ href: address }).run();
        }} />
    );
  }
  if (what === "image")
    return (
      <FieldsDialog title={t("Picture from the web")} description={t("The picture is loaded from that website each time the note is opened, so the website can see that.")} action={t("Add")} onClose={onClose}
        fields={[{ name: "src", label: t("Picture address (https://)"), type: "url" }, { name: "alt", label: t("Description for people who cannot see it") }]}
        onDone={({ src, alt }) => {
          if (!safeImageAddress(src.trim())) return t("Use a secure address that starts with https://.");
          editor.chain().focus().insertContent([{ type: "image", attrs: { src: src.trim(), alt } }, { type: "paragraph" }]).run();
        }} />
    );
  if (what === "alt")
    return <FieldsDialog title={t("Describe the picture")} action={t("Save")} onClose={onClose} fields={[{ name: "alt", label: t("Description for people who cannot see it"), value: String(editor.getAttributes("image").alt ?? "") }]}
      onDone={({ alt }) => void editor.chain().focus().updateAttributes("image", { alt: alt.slice(0, 500) }).run()} />;
  if (what === "table")
    return (
      <FieldsDialog title={t("Table")} action={t("Add")} onClose={onClose} fields={[{ name: "rows", label: t("Rows"), type: "number", value: "3", min: 1, max: 50 }, { name: "cols", label: t("Columns"), type: "number", value: "3", min: 1, max: 12 }]}
        onDone={(values) => {
          const [rows, cols] = [Math.round(Number(values.rows)), Math.round(Number(values.cols))];
          if (!(rows >= 1 && rows <= 50 && cols >= 1 && cols <= 12)) return t("Use 1 to 50 rows and 1 to 12 columns.");
          editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
        }} />
    );
  return (
    <FieldsDialog title={t("Word goal")} action={t("Save")} onClose={onClose} fields={[{ name: "goal", label: t("Words to write"), type: "number", value: goal ? String(goal) : "", min: 0, max: 1_000_000, hint: t("Leave it empty for no goal.") }]}
      onDone={(values) => onGoal(Math.max(0, Math.round(Number(values.goal)) || 0))} />
  );
}

function WikiDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const t = useT();
  const { notes, scope } = useNotebook();
  const [query, setQuery] = React.useState("");
  const found = notes.filter((note) => note.scope === scope && note.data.status !== "TRASHED" && !isLocked(note) && shownOf(note).title.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 30);
  const add = (label: string, id: string | null) => { onClose(); editor.chain().focus().insertContent([{ type: "wikiLink", attrs: { label, id } }, { type: "text", text: " " }]).run(); };
  return (
    <ToolDialog title={t("Link to a note")} open onClose={onClose}>
      <input className="t-field" data-autofocus type="search" aria-label={t("Search notes")} placeholder={t("Search notes…")} value={query} onChange={(event) => setQuery(event.target.value)} />
      <ul className="n-picks">
        {found.map((note) => <li key={note.id}><button type="button" onClick={() => add(shownOf(note).title, note.id)}>{shownOf(note).title}</button></li>)}
        {query.trim() && !found.some((note) => shownOf(note).title === query.trim()) && <li><button type="button" onClick={() => add(query.trim().slice(0, 200), null)}>{t("Link to “{name}”, a note that does not exist yet", { name: query.trim() })}</button></li>}
      </ul>
    </ToolDialog>
  );
}
