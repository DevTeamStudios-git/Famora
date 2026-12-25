/** Puts what was read from an old app into the notebook. Safe to run again. */
import type { NoteNode } from "@/lib/notebook";
import type { ImportNote, ImportPlan } from "@/lib/notes/notepad-pro";
import { groupsAfter, sealComment } from "@/lib/notes/organise";
import { bytesOfData, preparePicture, type Picture } from "@/lib/notes/pictures";
import { readProps, writeProps } from "@/lib/notes/props";
import { deriveNoteKey, sealBytes, sealNote, type NoteKey } from "@/lib/notes/seal";
import type { NoteMedia, NoteStore } from "@/lib/notes/store";
import { plainText } from "@/lib/notes/text";

export type ImportResult = { added: number; same: number; copies: number; leftLocked: number; lostPictures: number; failed: string[] };
export type ImportChoices = {
  /** For notes that had a PIN. Without one they are left out, never imported readable. */
  passphrase: string | null;
  /** The name a locked note shows. */
  lockedName: string;
  versions: boolean;
  progress?: (done: number, all: number) => void;
  prepare?: (bytes: Uint8Array<ArrayBuffer>) => Promise<Picture>;
};

const without = (node: NoteNode, gone: ReadonlySet<string>): NoteNode => ({
  ...node, ...(node.content ? { content: node.content.map((child) => (child.type === "image" && gone.has(String(child.attrs?.media)) ? { type: "paragraph", ...(child.attrs?.alt ? { content: [{ type: "text", text: String(child.attrs.alt) }] } : {}) } : without(child, gone))) } : {}),
});

/** Where it goes: null when the very same text was imported before. */
async function placeOf(store: NoteStore, note: ImportNote): Promise<{ id: string; copy: boolean } | null> {
  const there = await store.get(note.id);
  if (!there) return { id: note.id, copy: false };
  if (note.locked || there.data.sealed || there.data.props.from === note.source) return null;
  return (await store.get(note.otherId)) ? null : { id: note.otherId, copy: true };
}

export async function applyImport(store: NoteStore, plan: ImportPlan, { passphrase, lockedName, versions, progress, prepare = preparePicture }: ImportChoices): Promise<ImportResult> {
  const result: ImportResult = { added: 0, same: 0, copies: 0, leftLocked: 0, lostPictures: 0, failed: [] };
  const notes = plan.notes.filter((note) => versions || !note.version);
  // A folder with the same name is the same folder.
  const known = groupsAfter(store.snapshot.info?.groups ?? [], store.snapshot.ops);
  const places = new Map<string, string>();
  for (const group of plan.groups) {
    const same = known.find((one) => one.id === group.id) ?? known.find((one) => one.scope === group.scope && one.kind === group.kind && one.name === group.name);
    if (same) { places.set(group.id, same.id); continue; }
    if (group.kind === "folder" && !notes.some((note) => readProps(note.props).folder === group.id) && plan.notes.some((note) => readProps(note.props).folder === group.id)) continue;
    await store.run({ op: "group", ...group, removed: false });
    known.push(group);
  }
  let key: NoteKey | null = null;
  for (const [index, note] of notes.entries()) {
    progress?.(index, notes.length);
    try {
      const place = await placeOf(store, note);
      if (!place) { result.same++; continue; }
      if (note.locked && !passphrase) { result.leftLocked++; continue; }
      if (note.locked) key ??= await deriveNoteKey(passphrase!);
      const lock = note.locked ? key : null;
      const media: NoteMedia[] = [];
      const gone = new Set<string>();
      for (const { id, data } of note.pictures) {
        try {
          const picture = await prepare(bytesOfData(data));
          media.push({ id, pageId: place.id, mime: picture.mime, ...(lock ? await sealBytes(lock, place.id, picture.bytes) : { bytes: picture.bytes, lock: null }) });
        } catch { gone.add(id); result.lostPictures++; }
      }
      const content = gone.size ? without(note.content, gone) : note.content;
      const folder = readProps(note.props).folder;
      const props = { ...writeProps(note.props, { folder: folder && (places.get(folder) ?? folder) }), from: note.source };
      const secret = { title: note.title, tags: note.tags, content };
      const rest = { status: note.status, isPinned: note.isPinned, isFavorite: false, kind: note.kind, props };
      await store.create("personal", lock
        ? { title: lockedName, tags: [], content: null, sealed: await sealNote(lock, place.id, secret), ...rest }
        : { ...secret, sealed: null, ...rest }, { id: place.id, made: { createdAt: note.createdAt, updatedAt: note.updatedAt }, media });
      const text = note.comments.length ? plainText(content) : "";
      for (const { quote, body } of note.comments) {
        const words = { body: body.trim().slice(0, 4000), anchor: quote && text.includes(quote) ? { quote, before: "", after: "" } : null };
        if (words.body) await store.run({ op: "comment", id: crypto.randomUUID(), pageId: place.id, parentId: null, text: lock ? null : words, sealed: lock ? await sealComment(lock, place.id, words) : null });
      }
      result.added++;
      if (place.copy) result.copies++;
    } catch { result.failed.push(note.locked ? lockedName : note.title); }
  }
  progress?.(notes.length, notes.length);
  return result;
}
