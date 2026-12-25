/** Which notes a list shows, and in what order. */
import type { NotebookScope } from "@/lib/notebook";
import type { LocalNote, NoteFields } from "@/lib/notes/records";
import { NOTE_COLORS, readProps, type NoteKind } from "@/lib/notes/props";
import type { NotebookSettings } from "@/lib/notes/settings";
import { plainText } from "@/lib/notes/text";

export type Shelf = "active" | "archived" | "trash";
/** `folder`: null for every folder, "none" for notes in no folder. */
export type Filter = { scope: NotebookScope; kind: NoteKind | null; shelf: Shelf; folder: string | null; label: string | null; query: string };

/** What may be shown of a note: a locked one only has the name it was given. */
export function shownOf(note: LocalNote): NoteFields {
  return note.blocked?.fields.sealed ? note.blocked.fields : note.data;
}
const SHELF = { ACTIVE: "active", ARCHIVED: "archived", TRASHED: "trash" } as const;
export const shelfOf = (note: LocalNote): Shelf => SHELF[shownOf(note).status];

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const texts = new WeakMap<NoteFields, string>();
/** Accents and capitals do not count; every word must be somewhere. */
export function matches(note: LocalNote, query: string) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const fields = shownOf(note);
  let text = texts.get(fields);
  if (text === undefined) texts.set(fields, (text = plain(`${fields.title}\n${fields.tags.join(" ")}\n${plainText(fields.content)}`)));
  return words.every((word) => text.includes(word));
}

/** A folder that was deleted no longer hides its notes. */
export function filterNotes(notes: LocalNote[], { scope, kind, shelf, folder, label, query }: Filter, folders: ReadonlySet<string>) {
  return notes.filter((note) => {
    const fields = shownOf(note);
    if (note.scope !== scope || (kind && fields.kind !== kind) || shelfOf(note) !== shelf) return false;
    const place = readProps(fields.props).folder;
    if (folder === "none" ? place && folders.has(place) : folder && place !== folder) return false;
    return (!label || fields.tags.includes(label)) && matches(note, query);
  });
}

const colors = NOTE_COLORS.map(([color]) => color);
export function sortNotes(notes: LocalNote[], { notebookSort: by, notebookReverse: reverse }: Pick<NotebookSettings, "notebookSort" | "notebookReverse">, locale?: string) {
  const compare = new Intl.Collator(locale, { numeric: true, sensitivity: "base" }).compare;
  const order = (a: LocalNote, b: LocalNote) =>
    by === "title" ? compare(shownOf(a).title, shownOf(b).title)
    : by === "created" ? b.createdAt.localeCompare(a.createdAt)
    : by === "color" ? colors.indexOf(readProps(shownOf(a).props).color) - colors.indexOf(readProps(shownOf(b).props).color)
    : b.updatedAt.localeCompare(a.updatedAt);
  // Pinned notes stay on top either way.
  return [...notes].sort((a, b) => Number(shownOf(b).isPinned) - Number(shownOf(a).isPinned) || (reverse ? -order(a, b) : order(a, b)) || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
}

/** May this member file, colour, pin or archive it? As on the server. */
export const canOrganise = (note: LocalNote) => note.role === "owner" || (note.scope === "family" && note.role === "editor");
