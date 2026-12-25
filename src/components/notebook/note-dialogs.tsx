"use client";

import * as React from "react";
import { LockOpen } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useT } from "@/lib/i18n/client";
import { normalizeNoteContent, type NoteNode } from "@/lib/notebook";
import { EXPORTS, TEMPLATE_WORDS, fileName, fillTemplate, safeExtension, templateValues, type ExportNote } from "@/lib/notes/export";
import { shownOf } from "@/lib/notes/listing";
import { readProps } from "@/lib/notes/props";
import { asSecret, canEditNote, type LocalNote, type NoteRole } from "@/lib/notes/records";
import { KeyRing, sealNote, type NoteSecret, type Sealed } from "@/lib/notes/seal";
import { NoteSession } from "@/lib/notes/session";
import { countText, plainText } from "@/lib/notes/text";
import { formatDate } from "@/lib/tools/settings";
import { textDocument, documentText } from "@/lib/workspace";
import { getNoteHistory, shareNote } from "@/server/actions/notebook-workspace";
import { useNotebook } from "@/components/notebook/context";
import { useWhen } from "@/components/notebook/editor/panels";
import { download, printNote, saveAs } from "@/components/notebook/files";
import { Passphrase } from "@/components/notebook/note-lock";
import { NoteView } from "@/components/notebook/note-view";
import { useOptionalStore, useSuiteSettings, useToolRecords } from "@/components/tools/provider";
import { Button, Segmented, ToolDialog } from "@/components/tools/ui";

type Version = { id: string; title: string | null; name: string | null; by: string; content: unknown; sealed: Sealed | null; createdAt: string };
/** Older versions may not fit today's rules; their words are shown all the same. */
const readable = (content: unknown): NoteNode => { try { return normalizeNoteContent(content); } catch { return textDocument(documentText(content)) as NoteNode; } };

export function HistoryDialog({ note, session, onClose }: { note: LocalNote; session: NoteSession | null; onClose: () => void }) {
  const t = useT();
  const when = useWhen();
  const { store, perform } = useNotebook();
  const [versions, setVersions] = React.useState<Version[] | null>(null);
  const [error, setError] = React.useState("");
  const [name, setName] = React.useState("");
  const [round, setRound] = React.useState(0);
  const [passphrase, setPassphrase] = React.useState("");
  const [open, setOpen] = React.useState<string | null>(null);
  const [opened, setOpened] = React.useState<{ keys: KeyRing; texts: Record<string, NoteSecret> } | null>(null);

  React.useEffect(() => {
    let current = true;
    void (async () => {
      await session?.save();
      // The newest edit makes the newest version: send it first.
      await store.sync();
      const result = await getNoteHistory(note.scope, note.id).catch(() => null);
      if (!current) return;
      if (result?.data) { setVersions(result.data); setError(""); } else setError(t(result?.error ?? "Could not load the history for this note."));
    })();
    return () => { current = false; };
  }, [note.id, note.scope, session, store, t, round]);

  const unlock = async () => {
    const keys = new KeyRing();
    const texts: Record<string, NoteSecret> = {};
    for (const version of versions ?? []) if (version.sealed) try { texts[version.id] = await keys.open(note.id, version.sealed, passphrase); } catch { /* Another passphrase then. */ }
    if (!Object.keys(texts).length) return setError(t("That passphrase does not open this note."));
    // Needed to encrypt the note again after a version is put back.
    if (note.data.sealed) await keys.open(note.id, note.data.sealed, passphrase).catch(() => {});
    setError("");
    setOpened({ keys, texts });
  };
  const contentOf = (version: Version) => (version.sealed ? (opened?.texts[version.id]?.content ?? null) : readable(version.content));
  const restore = (content: NoteNode) => void perform(async () => {
    await session?.save();
    // What it said until now stays among the versions.
    await store.edit(note.id, async ({ data }) => {
      if (!data.sealed) return { ...data, content };
      const keys = opened!.keys;
      return { ...data, sealed: await sealNote(keys.get(data.sealed)!, note.id, { ...(await keys.open(note.id, data.sealed)), content }) };
    }, { keep: true });
    toast.success(t("The version is back. What the note said before is in its history."));
    onClose();
  });
  const may = canEditNote(note.role) && note.readable;
  return (
    <ToolDialog title={t("History")} description={shownOf(note).title} className="n-widedialog" open onClose={onClose}>
      {error && <p role="alert" className="n-problem">{error}</p>}
      {may && versions && (
        <form className="n-row" onSubmit={(event) => { event.preventDefault(); void perform(async () => { await store.run({ op: "version", pageId: note.id, name: name.trim() || null }); setName(""); setRound(round + 1); }); }}>
          <input className="t-field" aria-label={t("Name of this version")} placeholder={t("Name of this version")} maxLength={60} value={name} onChange={(event) => setName(event.target.value)} />
          <Button type="submit">{t("Keep the note as it is now")}</Button>
        </form>
      )}
      {versions === null && !error && <p className="t-muted" role="status">{t("Loading versions…")}</p>}
      {versions?.length === 0 && <p className="t-muted">{t("No earlier versions yet. Famora keeps one every few minutes while a note changes.")}</p>}
      {!opened && versions?.some((version) => version.sealed) && (
        <form className="t-group" onSubmit={(event) => { event.preventDefault(); void unlock(); }}>
          <Passphrase label={t("Passphrase")} value={passphrase} onChange={setPassphrase} />
          <Button type="submit" disabled={!passphrase}><LockOpen size={18} aria-hidden />{t("Unlock earlier versions")}</Button>
        </form>
      )}
      <ol className="n-versions">
        {versions?.map((version) => {
          const content = contentOf(version);
          const shown = open === version.id;
          return (
            <li key={version.id} className="t-card">
              <p className="t-muted"><time dateTime={version.createdAt}>{when(version.createdAt)}</time>{version.by && ` · ${version.by}`}</p>
              {(version.name || version.title) && <p><b>{version.name || version.title}</b></p>}
              {content
                ? shown ? <NoteView content={content} picture={session?.picture} /> : <p className="n-excerpt">{plainText(content).slice(0, 400) || t("Empty note")}</p>
                : <p className="t-muted">{opened ? t("Encrypted with another passphrase.") : t("Encrypted")}</p>}
              {content && <div className="t-actions n-start">
                <Button aria-expanded={shown} onClick={() => setOpen(shown ? null : version.id)}>{shown ? t("Show less") : t("Show all of it")}</Button>
                {may && !(note.data.sealed && !opened?.keys.get(note.data.sealed)) && <Button onClick={() => restore(content)}>{t("Restore this version")}</Button>}
              </div>}
            </li>
          );
        })}
      </ol>
    </ToolDialog>
  );
}

export function ShareDialog({ note, onClose }: { note: LocalNote; onClose: () => void }) {
  const t = useT();
  const { store, info, perform, busy, notes } = useNotebook();
  const live = notes.find((one) => one.id === note.id) ?? note;
  const share = (memberId: string, value: string) => void perform(async () => {
    const result = await shareNote({ id: note.id, memberId, role: value === "none" ? null : (value as Exclude<NoteRole, "owner">) });
    if (result.error) throw new Error(result.error);
    await store.sync();
  });
  return (
    <ToolDialog title={t("Share note")} description={shownOf(note).title} open onClose={onClose}>
      {info?.members.length ? (
        <ul className="n-members">
          {info.members.map((member) => (
            <li key={member.id}><span>{member.name}</span>
              <select className="t-field" aria-label={t("Access for {name}", { name: member.name })} value={live.shares.find((one) => one.memberId === member.id)?.role ?? "none"} disabled={busy} onChange={(event) => share(member.id, event.target.value)}>
                <option value="none">{t("Not shared")}</option><option value="viewer">{t("Can view")}</option><option value="commenter">{t("Can comment")}</option><option value="editor">{t("Can edit")}</option>
              </select>
            </li>
          ))}
        </ul>
      ) : <p className="t-muted">{t("There are no other active family members to share with.")}</p>}
    </ToolDialog>
  );
}

// The same on every device, so there is one template for a member.
const TEMPLATE = "00000000-0000-4000-8000-000000000011";
const FIRST_TEMPLATE = "{{TITLE}}\n{{DATE}} — {{AUTHOR}}\n\n{{CONTENT}}\n\n{{WORD_COUNT}} / {{PAGE_COUNT}}\n";
export function useTemplate() {
  const store = useOptionalStore();
  const rows = useToolRecords("notebook", "template");
  const saved = rows?.find((row) => row.id === TEMPLATE)?.data;
  const template = { text: typeof saved?.text === "string" ? saved.text : FIRST_TEMPLATE, extension: typeof saved?.extension === "string" ? saved.extension : ".txt" };
  return { ready: rows !== undefined, template, save: async (next: typeof template) => { await store?.edit([{ id: TEMPLATE, tool: "notebook", kind: "template", change: () => next }]); } };
}

export function ExportDialog({ note, session, onClose }: { note: LocalNote | null; session: NoteSession | null; onClose: () => void }) {
  const t = useT();
  const locale = useLocale();
  const { store, info, perform, busy } = useNotebook();
  const { values } = useSuiteSettings();
  const { ready, template, save } = useTemplate();
  const [format, setFormat] = React.useState<string>("html");
  const [own, setOwn] = React.useState<typeof template | null>(null);
  const [preview, setPreview] = React.useState<string | null>(null);
  const now = own ?? template;
  const field = React.useRef<HTMLTextAreaElement>(null);

  const collect = async (): Promise<ExportNote & { pages: number }> => {
    const open = session ?? (await NoteSession.open(store, note!, asSecret(note!.data), undefined, { autosave: false, untitled: t("Untitled") }));
    try {
      const content = open.getContent();
      const breaks = (content.content ?? []).filter((block) => block.type === "pageBreak").length;
      const pages = open.pages ?? Math.max(breaks + 1, Math.ceil(countText(plainText(content)).words / 450));
      return { title: open.state.title || t("Untitled"), content, settings: readProps(open.getProps()), pictures: await open.pictures(content), pages };
    } finally { if (!session) await open.close(); }
  };
  const fill = async () => {
    const { title, content, pages } = await collect();
    return { title, text: fillTemplate(now.text, templateValues(title, content, formatDate(new Date(), values, locale), pages, info?.me ?? "")) };
  };
  const run = () => void perform(async () => {
    if (format === "custom") {
      const { title, text } = await fill();
      await save(now);
      download(fileName(title, safeExtension(now.extension)), text, "text/plain");
    } else {
      const whole = await collect();
      if (format === "pdf") await printNote(whole);
      else saveAs(format as (typeof EXPORTS)[number][0], whole);
    }
    onClose();
  });
  const add = (word: string) => {
    const area = field.current!;
    const text = `${now.text.slice(0, area.selectionStart)}{{${word}}}${now.text.slice(area.selectionEnd)}`;
    setOwn({ ...now, text });
    area.focus();
  };
  return (
    <ToolDialog title={t("Export")} description={session?.state.title || (note ? shownOf(note).title : undefined)} open onClose={onClose}>
      <Segmented label={t("File type")} value={format} onChange={setFormat} options={[...EXPORTS.map(([value, name]) => [value, t(name)] as const), ["pdf", "PDF"], ["custom", t("My own template")]]} />
      {format === "pdf" && <p className="t-muted">{t("Your browser's print window opens. Choose “Save as PDF” there.")}</p>}
      {format === "custom" && ready && (
        <div className="t-group">
          <div className="n-chips" role="group" aria-label={t("Add to the template")}>{TEMPLATE_WORDS.map((word) => <button key={word} type="button" className="n-chip" onClick={() => add(word)}>{word}</button>)}</div>
          <textarea ref={field} className="t-field n-mono" rows={8} maxLength={20_000} aria-label={t("Template")} value={now.text} onChange={(event) => { setOwn({ ...now, text: event.target.value }); setPreview(null); }} />
          <div className="n-field"><label htmlFor="n-extension">{t("File ending")}</label><input id="n-extension" className="t-field" maxLength={11} value={now.extension} onChange={(event) => setOwn({ ...now, extension: event.target.value })} /></div>
          {preview !== null && <pre className="n-preview" aria-label={t("Preview")}>{preview}</pre>}
          <div className="t-actions n-start"><Button onClick={() => void perform(async () => setPreview((await fill()).text.slice(0, 5000)))}>{t("Preview")}</Button><Button onClick={() => void perform(async () => { await save(now); toast.success(t("The template is saved.")); })}>{t("Save the template")}</Button></div>
        </div>
      )}
      <div className="t-actions"><Button onClick={onClose}>{t("Cancel")}</Button><Button look="primary" disabled={busy} onClick={run}>{format === "pdf" ? t("Print") : t("Download")}</Button></div>
    </ToolDialog>
  );
}

const KEYS: [keys: string, what: string][] = [
  ["Ctrl+S", "Save and keep a version"], ["Ctrl+F", "Find and replace"], ["Ctrl+P", "Print or save as PDF"], ["Ctrl+E", "Export"], ["Ctrl+O", "Open a file"], ["Alt+N", "New document"], ["Alt+W", "Close the document"], ["Alt+PageDown / PageUp", "Next or previous document"],
  ["Ctrl+B / I / U", "Bold, italic, underline"], ["Ctrl+K", "Link"], ["Ctrl+Z / Y", "Undo, redo"], ["Ctrl+Alt+1 … 4", "Headings"], ["Ctrl+Shift+7 / 8 / 9", "Numbered list, bullet list, checklist"], ["Tab / Shift+Tab", "More or less indent"], ["Ctrl++ / − / 0", "Zoom in, out, back to 100%"], ["Esc", "Leave reading mode or full screen"], ["?", "This list"],
];
export const SHORTCUT_WORDS = KEYS.map(([, what]) => what);
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  return (
    <ToolDialog title={t("Keyboard shortcuts")} description={t("On a Mac, use ⌘ instead of Ctrl.")} open onClose={onClose}>
      <dl className="n-keys">{KEYS.map(([keys, what]) => <div key={keys}><dt><kbd>{keys}</kbd></dt><dd>{t(what)}</dd></div>)}</dl>
    </ToolDialog>
  );
}
