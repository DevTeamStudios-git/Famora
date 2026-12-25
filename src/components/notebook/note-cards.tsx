"use client";

import * as React from "react";
import { Bell, FileText, Folder, Lock, MoreVertical, Pin, Users } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import type { NoteNode } from "@/lib/notebook";
import { shownOf } from "@/lib/notes/listing";
import { isLocked } from "@/lib/notes/locked";
import { readProps } from "@/lib/notes/props";
import { isPast } from "@/lib/notes/reminders";
import type { LocalNote } from "@/lib/notes/records";
import type { NoteStore } from "@/lib/notes/store";
import { useNotebook } from "@/components/notebook/context";
import { useWhen } from "@/components/notebook/editor/panels";
import { Menu } from "@/components/notebook/menu";
import { useNoteEntries } from "@/components/notebook/note-menu";
import { NoteView } from "@/components/notebook/note-view";
import { Button } from "@/components/tools/ui";

/** Pictures of the cards on the screen; they are let go with the list. */
export function useCardPictures(store: NoteStore) {
  const made = React.useRef(new Map<string, Promise<string | null>>());
  React.useEffect(() => {
    const all = made.current;
    return () => { for (const address of all.values()) void address.then((url) => url && URL.revokeObjectURL(url)); all.clear(); };
  }, [store]);
  return React.useCallback((note: string) => (media: string) => {
    const key = `${note}/${media}`;
    let address = made.current.get(key);
    if (!address) {
      address = store.getMedia(note, media).then((found) => (found && !found.lock ? URL.createObjectURL(new Blob([found.bytes], { type: found.mime })) : null), () => null);
      made.current.set(key, address);
      void address.then((url) => { if (!url) made.current.delete(key); });
    }
    return address;
  }, [store]);
}

/** Everything a card has room for: nested tables and long code only cost time. */
const BLOCKS = 14;
export const NoteCard = React.memo(function NoteCard({ note, picture, index }: { note: LocalNote; picture: (note: string) => (media: string) => Promise<string | null>; index: number }) {
  const t = useT();
  const when = useWhen();
  const nb = useNotebook();
  const entries = useNoteEntries();
  const fields = shownOf(note);
  const props = readProps(fields.props);
  const locked = isLocked(note);
  const folder = nb.groups.find((group) => group.id === props.folder);
  const find = React.useMemo(() => picture(note.id), [picture, note.id]);
  const labels = nb.groups.filter((group) => group.kind === "label" && group.scope === note.scope);
  return (
    <article className="n-card t-in" data-color={props.color} style={{ "--i": index } as React.CSSProperties} aria-labelledby={`n-${note.id}`}>
      <div className="n-cardhead">
        <h3 id={`n-${note.id}`}><button type="button" className="n-open" onClick={() => nb.open(note.id)}>{fields.kind === "document" && <FileText size={16} aria-hidden />}{fields.title}</button></h3>
        {locked && <Lock size={16} role="img" aria-label={t("Locked")} />}
        {fields.isPinned && <Pin size={16} role="img" aria-label={t("Pinned")} />}
        <Menu label={t("More for {title}", { title: fields.title })} items={() => entries(note)}><MoreVertical size={18} aria-hidden /></Menu>
      </div>
      <div className="n-cardbody">{locked ? <p className="t-muted">{t("This note is locked.")}</p> : isBlank(fields.content) ? <p className="t-muted">{t("Empty note")}</p> : <NoteView content={fields.content} picture={find} flat limit={BLOCKS} />}</div>
      <Notices note={note} />
      <div className="n-chips">
        {note.scope === "personal" && note.role !== "owner" ? <span className="n-chip"><Users size={14} aria-hidden />{t("Shared with you")}</span> : note.isShared && <span className="n-chip"><Users size={14} aria-hidden />{t("Shared")}</span>}
        {folder && <span className="n-chip"><Folder size={14} aria-hidden style={{ color: folder.color }} />{folder.name}</span>}
        {props.remind && <span className="n-chip" data-over={isPast(props.remind) ? "" : undefined}><Bell size={14} aria-hidden />{when(props.remind)}</span>}
        {fields.tags.map((tag) => <span key={tag} className="n-chip"><i className="n-dot" style={{ background: labels.find((label) => label.name === tag)?.color }} aria-hidden />{tag}</span>)}
        <time className="t-muted" dateTime={note.updatedAt}>{when(note.updatedAt)}</time>
      </div>
    </article>
  );
});
const isBlank = (content: NoteNode | null) => !content?.content?.some((block) => block.content?.length || !["paragraph", "heading"].includes(block.type));

/** Anything about one note the member should know before relying on it. */
function Notices({ note }: { note: LocalNote }) {
  const t = useT();
  const { store, drafts, open } = useNotebook();
  return (
    <>
      {note.conflicts > 0 && <p className="t-note" role="status">{t("Changed on two devices. Both versions were kept in the note.")}<Button onClick={() => void store.replace(note.id, async (current) => ({ ...current, conflicts: 0 }))}>{t("Got it")}</Button></p>}
      {note.blocked && <p className="t-note" role="status">{t("Changed on another device too. Unlock it to join both versions.")}<Button onClick={() => open(note.id)}>{t("Unlock")}</Button></p>}
      {note.problem && <p className="t-note" role="alert">{t(note.problem)} {t("Your text is safe on this device.")}<Button onClick={() => void store.retry(note.id)}>{t("Try again")}</Button></p>}
      {note.rescued && <p className="t-note">{t("Your copy: the shared note can no longer be changed by you.")}</p>}
      {!note.readable && <p className="t-note">{t("This note holds something this version of Famora cannot show, so it cannot be edited here.")}</p>}
      {drafts.has(note.id) && <p className="t-note">{t("Has changes you did not save. Open it to continue.")}</p>}
    </>
  );
}
