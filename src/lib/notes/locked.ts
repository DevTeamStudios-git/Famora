/**
 * Reading and changing notes together with their lock. Readable text of a
 * locked note exists only in what these functions return, never in the store.
 */
import { asSecret, joined, mergeSecrets, type LocalNote, type NoteFields } from "@/lib/notes/records";
import { openComment, sealComment, type CommentText } from "@/lib/notes/organise";
import { KeyRing, WrongPassphrase, deriveNoteKey, openBytes, openSealed, sealBytes, sealNote, type NoteKey, type NoteSecret, type Sealed } from "@/lib/notes/seal";
import type { NoteStore } from "@/lib/notes/store";
import { normalizeNoteContent } from "@/lib/notebook";
import { documentText, textDocument } from "@/lib/workspace";

const locked = (note: LocalNote) => note.data.sealed ?? note.blocked?.fields.sealed ?? null;
export const isLocked = (note: LocalNote) => locked(note) !== null;

const read = (fields: NoteFields, id: string, keys: KeyRing, passphrase?: string) =>
  fields.sealed ? keys.open(id, fields.sealed, passphrase) : Promise.resolve(asSecret(fields));

/** Opens a note, and joins edits that had to wait for its passphrase. */
export async function unlockNote(store: NoteStore, id: string, passphrase: string): Promise<{ keys: KeyRing; secret: NoteSecret }> {
  const keys = new KeyRing();
  let secret: NoteSecret | null = null;
  const note = await store.get(id);
  if (!note) throw new Error("This note is no longer available.");
  if (!note.blocked) return { keys, secret: await read(note.data, id, keys, passphrase) };
  await store.replace(id, async (current) => {
    if (!current.blocked) {
      secret = await read(current.data, id, keys, passphrase);
      return current;
    }
    const remote = await read(current.blocked.fields, id, keys, passphrase);
    const local = await read(current.data, id, keys, passphrase);
    // A base nobody can open any more: keep all of both sides.
    const base = current.base
      ? await read(current.base, id, keys, passphrase).catch(() => null)
      : null;
    const merged = mergeSecrets(base ?? { title: remote.title, tags: [], content: { type: "doc", content: [] } }, local, remote);
    secret = merged.value;
    const lock = current.blocked.fields.sealed ?? current.data.sealed!;
    const title = (current.blocked.fields.sealed ? current.blocked.fields : current.data).title;
    return joined(current, current.blocked, { ...current.data, title, content: null, tags: [], sealed: await sealNote(keys.get(lock)!, id, merged.value) }, merged.conflicts);
  });
  return { keys, secret: secret! };
}

/** Saves what was typed on top of whatever the note says by now. */
export async function saveNoteEdit(store: NoteStore, id: string, opened: NoteSecret, typed: NoteSecret, keys?: KeyRing, options: { quiet?: boolean } = {}) {
  let conflicts = 0;
  await store.replace(id, async (current) => {
    const sealed = current.data.sealed;
    const key = sealed && keys?.get(sealed);
    if (sealed && !key) throw new Error("This note was locked on another device. Close it and open it with the passphrase; what you typed is kept.");
    const now = sealed ? await openSealed(key!, id, sealed) : asSecret(current.data);
    const merged = mergeSecrets(opened, typed, now);
    conflicts = merged.conflicts;
    const data: NoteFields = sealed
      ? { ...current.data, sealed: await sealNote(key!, id, merged.value) }
      : { ...current.data, ...merged.value };
    const next = store.edited(current, data);
    return conflicts ? { ...next, conflicts: next.conflicts + conflicts } : next;
  }, options);
  return conflicts;
}

/** An unencrypted version may be older than today's rules for notes. */
function versionContent(content: unknown) {
  try { return normalizeNoteContent(content); } catch { return textDocument(documentText(content)); }
}
/** What locking needs from the server besides the notes themselves. */
export type Versions = {
  readable: (id: string) => Promise<{ id: string; content: unknown; title?: string | null }[]>;
  seal: (id: string, versions: { id: string; sealed: Sealed }[]) => Promise<void>;
  comments: (id: string, comments: { id: string; sealed: Sealed | null; text: CommentText | null }[]) => Promise<void>;
  media: (id: string) => Promise<{ id: string; locked: boolean }[]>;
};
async function sealPictures(store: NoteStore, id: string, key: NoteKey, versions: Versions) {
  for (const { id: mediaId, locked: done } of await versions.media(id)) {
    if (done) continue;
    const media = await store.getMedia(id, mediaId);
    if (!media) throw new Error("A picture of this note could not be read. Try again in a moment.");
    if (!media.lock) await store.swapMedia({ ...media, ...(await sealBytes(key, id, media.bytes)) });
  }
}
async function sealComments(note: LocalNote, key: NoteKey, versions: Versions) {
  const open = note.comments.flatMap(({ id, text }) => (text ? [{ id, text }] : []));
  if (open.length) await versions.comments(note.id, await Promise.all(open.map(async ({ id, text }) => ({ id, text: null, sealed: await sealComment(key, note.id, text) }))));
}
async function sealVersions(id: string, title: string, key: NoteKey, versions: Versions) {
  for (;;) {
    const batch = await versions.readable(id);
    if (!batch.length) return;
    await versions.seal(id, await Promise.all(batch.map(async (version) =>
      ({ id: version.id, sealed: await sealNote(key, id, { title: version.title || title, tags: [], content: versionContent(version.content) }) }))));
  }
}

/**
 * Locks a note. Its earlier versions are encrypted first, so that at the
 * moment it counts as locked nothing readable is left. Needs a connection.
 * False when it is locked here but the server does not have that yet.
 */
export async function lockNote(store: NoteStore, id: string, passphrase: string, label: string, versions: Versions) {
  await store.sync();
  const start = await store.get(id);
  if (!start || start.dirty || store.status.sync !== "idle") throw new Error("Locking needs a connection, so that no readable copy stays behind.");
  // Typed and not saved: it would be lost, or stay behind readable.
  if (await store.getDraft(id)) throw new Error("Has changes you did not save. Open it to continue.");
  const key = await deriveNoteKey(passphrase);
  for (let attempt = 0; attempt < 3; attempt++) {
    if ((await store.hasUploads(id)) || store.snapshot.ops.some((op) => "pageId" in op && op.pageId === id)) throw new Error("Locking needs a connection, so that no readable copy stays behind.");
    await sealVersions(id, start.data.title, key, versions);
    await sealPictures(store, id, key, versions);
    await sealComments((await store.get(id)) ?? start, key, versions);
    // Pictures and comments count as changes: start from the newest state.
    await store.sync();
    await store.replace(id, async (current) => {
      if (current.data.sealed) return { ...current, problem: null, edit: current.edit + 1 };
      const sealed = await sealNote(key, id, asSecret(current.data));
      const next = store.edited(current, { ...current.data, title: label, tags: [], content: null, sealed });
      // Until the server has it, the text it grew from is kept encrypted too.
      // (Encrypted apart: were it the same, the lock would not look like a change.)
      return next.base?.content
        ? { ...next, base: { ...next.base, title: label, tags: [], content: null, sealed: await sealNote(key, id, asSecret(next.base)) } }
        : next;
    });
    await store.sync();
    const note = await store.get(id);
    if (note && !note.dirty) return note.data.sealed !== null;
    // Someone saved in between and left one more readable version.
    if (!note?.problem) break;
  }
  return false;
}

/** Pictures and comments first: once the note itself is readable, its key is gone. */
export async function removeLock(store: NoteStore, id: string, keys: KeyRing, versions: Pick<Versions, "comments" | "media">) {
  for (const { id: mediaId, locked: sealed } of await versions.media(id)) {
    const media = sealed && (await store.getMedia(id, mediaId));
    if (!media || !media.lock) continue;
    const key = keys.get(media.lock);
    if (!key) throw new WrongPassphrase();
    await store.swapMedia({ ...media, lock: null, bytes: await openBytes(key, id, media.lock, media.bytes) });
  }
  const note = await store.get(id);
  const comments = (note?.comments ?? []).flatMap(({ id: commentId, sealed }) => (sealed ? [{ id: commentId, sealed }] : []));
  if (comments.length)
    await versions.comments(id, await Promise.all(comments.map(async ({ id: commentId, sealed }) => {
      const key = keys.get(sealed);
      if (!key) throw new WrongPassphrase();
      return { id: commentId, sealed: null, text: await openComment(key, id, sealed) };
    })));
  await store.edit(id, async (current) => {
    const sealed = current.data.sealed;
    if (!sealed) return current.data;
    const key = keys.get(sealed);
    if (!key) throw new WrongPassphrase();
    return { ...current.data, ...(await openSealed(key, id, sealed)), sealed: null };
  });
}
