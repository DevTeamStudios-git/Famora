"use client";

import * as React from "react";
import { EditorContent } from "@tiptap/react";
import * as Dialog from "@radix-ui/react-dialog";
import { Bell, Folder, MessageSquare, MoreVertical, Palette, Pin, PinOff, Tag, X } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import { canOrganise } from "@/lib/notes/listing";
import { readProps } from "@/lib/notes/props";
import type { LocalNote } from "@/lib/notes/records";
import type { NoteSession } from "@/lib/notes/session";
import { useNotebook, useSession } from "@/components/notebook/context";
import { InsertDialog, type Insert } from "@/components/notebook/editor/dialogs";
import { Comments, useCommentMarks, useComments, useWhen } from "@/components/notebook/editor/panels";
import { Toolbar } from "@/components/notebook/editor/toolbar";
import { useNoteEditor } from "@/components/notebook/editor/use-editor";
import { Menu } from "@/components/notebook/menu";
import { useColorItems, useNoteEntries } from "@/components/notebook/note-menu";
import { NoteView } from "@/components/notebook/note-view";
import { SaveState, SessionNotices } from "@/components/notebook/session-bits";
import { Button, IconButton, useSuiteRoot } from "@/components/tools/ui";

/** A quick note, open over the list it came from. */
export function QuickEditor({ session, note, start, onClose }: { session: NoteSession; note: LocalNote | null; start?: "checklist"; onClose: () => void }) {
  const t = useT();
  const when = useWhen();
  const root = useSuiteRoot();
  const nb = useNotebook();
  const state = useSession(session)!;
  const props = readProps(note?.data.props ?? session.getProps());
  const [insert, setInsert] = React.useState<Insert | null>(null);
  const [talking, setTalking] = React.useState(false);
  const [active, setActive] = React.useState<string | null>(null);
  const colors = useColorItems();
  const entries = useNoteEntries();
  const { editor, editable, whole } = useNoteEditor(session, {
    placeholder: t("Take a note…"),
    onComment: (id) => { setActive(id); setTalking(true); },
    onLink: ({ id, label }) => { const target = nb.notes.find((one) => one.id === id && one.data.status !== "TRASHED"); if (target) nb.open(target.id); else toast.info(t("The note “{name}” does not exist.", { name: label })); },
    onFootnote: (at, text) => { if (session.canEdit) setInsert({ footnote: at, text }); else toast.info(text); },
  });
  const comments = useComments(note, session.keys);
  useCommentMarks(editor, comments, active, state.shown);
  const begun = React.useRef(false);
  React.useEffect(() => {
    if (!editor || begun.current) return;
    begun.current = true;
    if (start === "checklist") editor.chain().focus().toggleTaskList().run();
    else if (session.isNew) editor.commands.focus("end");
  }, [editor, start, session]);
  const mine = !note || canOrganise(note);
  const place = nb.groups.find((group) => group.id === props.folder);
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal container={root}>
        <Dialog.Overlay className="t-over" />
        <Dialog.Content className="t-dialog n-quick" data-color={props.color} aria-describedby={undefined} onOpenAutoFocus={(event) => event.preventDefault()}
          // A menu, a message or another dialog on top is not "outside".
          onInteractOutside={(event) => { if ((event.target as Element).closest?.("[data-sonner-toaster], .n-menu, [role=dialog]")) event.preventDefault(); }}>
          <Dialog.Title className="sr-only">{state.title || t("Note")}</Dialog.Title>
          <div className="n-quickhead">
            <input className="n-title" aria-label={t("Title")} placeholder={t("Title")} maxLength={200} value={state.title} readOnly={!editable} onChange={(event) => session.setTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); editor?.commands.focus("start"); } }} />
            {note && canOrganise(note) && <IconButton look="ghost" label={note.data.isPinned ? t("Unpin") : t("Pin")} aria-pressed={note.data.isPinned} onClick={() => void nb.perform(() => nb.store.edit(note.id, ({ data }) => ({ ...data, isPinned: !data.isPinned })))}>{note.data.isPinned ? <PinOff size={18} /> : <Pin size={18} />}</IconButton>}
            <Dialog.Close asChild><IconButton look="ghost" label={t("Close")}><X size={20} /></IconButton></Dialog.Close>
          </div>
          <SessionNotices session={session} note={note} whole={whole} />
          <div className="n-quickbody">{whole ? <EditorContent editor={editor} /> : <NoteView content={session.getContent()} picture={session.picture} />}</div>
          {(state.tags.length > 0 || props.remind || place) && (
            <p className="n-chips">
              {place && <span className="n-chip"><Folder size={14} aria-hidden style={{ color: place.color }} />{place.name}</span>}
              {props.remind && <span className="n-chip"><Bell size={14} aria-hidden />{when(props.remind)}</span>}
              {state.tags.map((tag) => <span key={tag} className="n-chip"><Tag size={14} aria-hidden />{tag}</span>)}
            </p>
          )}
          {editor && editable && <Toolbar editor={editor} session={session} small insert={setInsert} />}
          <div className="n-quickfoot">
            {mine && <>
              <Menu label={t("Color")} items={[colors(props.color, (color) => nb.keepAs(note ?? session, { color }))]}><Palette size={18} aria-hidden /></Menu>
              <IconButton look="ghost" label={t("Move to folder")} onClick={() => nb.ask(note ? { type: "folder", note } : { type: "folder-open", session })}><Folder size={18} /></IconButton>
              <IconButton look="ghost" label={t("Reminder")} onClick={() => nb.ask(note ? { type: "reminder", note } : { type: "reminder-open", session })}><Bell size={18} /></IconButton>
            </>}
            {editable && <IconButton look="ghost" label={t("Labels")} onClick={() => nb.ask({ type: "labels-open", session })}><Tag size={18} /></IconButton>}
            {note && (note.isShared || note.scope === "family" || comments.length > 0) && <IconButton look="ghost" label={t("Comments")} aria-pressed={talking} onClick={() => setTalking(!talking)}><MessageSquare size={18} /></IconButton>}
            {note && <Menu label={t("More")} items={() => entries(note, session)}><MoreVertical size={18} aria-hidden /></Menu>}
            <span className="n-push" />
            <SaveState session={session} />
            <Button onClick={onClose}>{t("Done")}</Button>
          </div>
          {talking && note && editor && <Comments editor={editor} note={note} comments={comments} keys={session.keys} active={active} setActive={setActive} onClose={() => setTalking(false)} />}
          {insert && editor && <InsertDialog what={insert} editor={editor} goal={0} onGoal={() => {}} onClose={() => setInsert(null)} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
