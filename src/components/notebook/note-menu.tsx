"use client";

import { Archive, ArchiveRestore, Bell, Copy, FileDown, Folder, History, Lock, LockOpen, Palette, Pin, PinOff, RotateCcw, Share2, Tag, Trash2 } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { canOrganise, shownOf } from "@/lib/notes/listing";
import { isLocked } from "@/lib/notes/locked";
import { NOTE_COLORS, readProps, type NoteColor } from "@/lib/notes/props";
import { canEditNote, type LocalNote } from "@/lib/notes/records";
import type { NoteSession } from "@/lib/notes/session";
import type { MenuEntry } from "@/components/notebook/menu";
import { useNotebook } from "@/components/notebook/context";

export function useColorItems() {
  const t = useT();
  return (now: NoteColor, pick: (color: NoteColor) => void): MenuEntry => ({ label: t("Color"), grid: NOTE_COLORS.map(([color, name]) => ({ label: t(name), on: color === now, show: <i className="n-swatch" data-color={color} />, run: () => pick(color) })) });
}

/** Everything that can be done with a note, wherever it is shown. `session`: while it is open. */
export function useNoteEntries() {
  const t = useT();
  const nb = useNotebook();
  const colors = useColorItems();
  return (note: LocalNote, session?: NoteSession): MenuEntry[] => {
    const fields = shownOf(note);
    const { color } = readProps(fields.props);
    const [locked, trashed, mine, edit] = [isLocked(note), fields.status === "TRASHED", canOrganise(note), canEditNote(note.role) && note.readable];
    const owner = note.scope === "personal" && note.role === "owner";
    const set = (change: Partial<typeof fields>) => void nb.perform(() => nb.store.edit(note.id, ({ data }) => ({ ...data, ...change })));
    if (trashed)
      return note.canDelete ? [
        { label: t("Restore"), icon: RotateCcw, run: () => set({ status: "ACTIVE" }) },
        { label: t("Delete for good"), icon: Trash2, danger: true, run: () => nb.ask({ type: "erase", note }) },
      ] : [];
    return [
      mine && { label: fields.isPinned ? t("Unpin") : t("Pin"), icon: fields.isPinned ? PinOff : Pin, run: () => set({ isPinned: !fields.isPinned }) },
      mine && { label: t("Color"), icon: Palette, items: [colors(color, (next) => nb.keepAs(note, { color: next }))] },
      mine && { label: t("Move to folder"), icon: Folder, run: () => nb.ask({ type: "folder", note }) },
      edit && !locked && { label: t("Labels"), icon: Tag, run: () => nb.ask(session ? { type: "labels-open", session } : { type: "labels", note }) },
      mine && { label: t("Reminder"), icon: Bell, run: () => nb.ask({ type: "reminder", note }) },
      "line",
      nb.canCreate && !locked && { label: t("Duplicate"), icon: Copy, run: () => void nb.perform(async () => {
        await session?.save();
        const now = (await nb.store.get(note.id)) ?? note;
        const id = crypto.randomUUID();
        const own = await nb.store.ownMedia(id, now.data.content!, note.id);
        const props = Object.fromEntries(Object.entries(now.data.props).filter(([name]) => !["remind", "reminded", "from"].includes(name)));
        await nb.store.create(nb.scope, { ...now.data, content: own.content, props, title: t("{title} (copy)", { title: now.data.title }).slice(0, 200), status: "ACTIVE", isPinned: false }, { id, media: own.media });
      }) },
      note.rev > 0 && (edit || note.scope === "family") && { label: t("History"), icon: History, run: () => nb.ask({ type: "history", note }) },
      owner && !locked && note.rev > 0 && { label: t("Share"), icon: Share2, run: () => nb.ask({ type: "share", note }) },
      owner && note.readable && (locked || !note.isShared) && { label: locked ? t("Remove the lock") : t("Lock note"), icon: locked ? LockOpen : Lock, run: () => nb.ask({ type: locked ? "remove-lock" : "lock", note }) },
      (!locked || session) && { label: t("Export"), icon: FileDown, run: () => nb.ask(session ? { type: "export-open", session } : { type: "export", note }) },
      "line",
      mine && (fields.status === "ARCHIVED"
        ? { label: t("Back to notes"), icon: ArchiveRestore, run: () => set({ status: "ACTIVE" }) }
        : { label: t("Archive"), icon: Archive, run: () => set({ status: "ARCHIVED" }) }),
      note.canDelete && { label: t("Move to trash"), icon: Trash2, danger: true, run: () => set({ status: "TRASHED" }) },
    ];
  };
}
