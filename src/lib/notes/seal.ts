/**
 * Locked notes. The title, tags and text are encrypted in the browser with a
 * key made from the member's passphrase; Famora only ever gets the result.
 * Without the passphrase nobody can read it again, and nobody can reset it.
 *
 *   key    PBKDF2-SHA-256, 600,000 rounds, 16 random bytes of salt
 *   text   AES-256-GCM, a new random IV every time, tied to the note's id so
 *          one locked note cannot be passed off as another
 *   size   padded to whole kilobytes, so small edits do not show
 */
import { z } from "zod";
import { noteContentSchema, noteTagsSchema, noteTitleSchema, type NoteNode } from "@/lib/notebook";

export const SEAL_ROUNDS = 600_000;
export const PASSPHRASE_MIN = 10;
export const SEALED_CHARS = 2_900_000;

const base64 = (max: number) => z.string().max(max).regex(/^[A-Za-z0-9+/]+={0,2}$/);
/** Nothing but these fields, so no readable text can travel along. */
export const sealedSchema = z.strictObject({
  v: z.literal(1),
  kdf: z.literal("PBKDF2-SHA256"),
  rounds: z.number().int().min(SEAL_ROUNDS).max(5_000_000),
  salt: base64(24).length(24),
  iv: base64(16).length(16),
  data: base64(SEALED_CHARS),
});
export type Sealed = z.infer<typeof sealedSchema>;

/** What a lock hides. */
export type NoteSecret = { title: string; tags: string[]; content: NoteNode };
const secretSchema = z.object({ title: noteTitleSchema, tags: noteTagsSchema, content: noteContentSchema });

/** Lives in memory only. The browser never hands out the key itself. */
export type NoteKey = { salt: string; rounds: number; key: CryptoKey };
export class WrongPassphrase extends Error {
  constructor() { super("That passphrase does not open this note."); }
}

const encoder = new TextEncoder();
function toBase64(bytes: Uint8Array) {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

export async function deriveNoteKey(
  passphrase: string,
  { salt, rounds }: Pick<Sealed, "salt" | "rounds"> = { salt: toBase64(crypto.getRandomValues(new Uint8Array(16))), rounds: SEAL_ROUNDS },
): Promise<NoteKey> {
  // The same words typed on another keyboard must give the same key.
  const words = await crypto.subtle.importKey("raw", encoder.encode(passphrase.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: fromBase64(salt), iterations: rounds },
    words, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
  return { salt, rounds, key };
}

const cipher = (iv: Uint8Array<ArrayBuffer>, noteId: string) =>
  ({ name: "AES-GCM", iv, additionalData: encoder.encode(`famora-note:1:${noteId}`) });

export async function sealText({ salt, rounds, key }: NoteKey, noteId: string, value: unknown): Promise<Sealed> {
  const bytes = encoder.encode(JSON.stringify(value));
  const padded = new Uint8Array(Math.ceil(bytes.length / 1024) * 1024).fill(32);
  padded.set(bytes);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = toBase64(new Uint8Array(await crypto.subtle.encrypt(cipher(iv, noteId), key, padded)));
  if (data.length > SEALED_CHARS) throw new Error("This note is too large to lock.");
  return { v: 1, kdf: "PBKDF2-SHA256", rounds, salt, iv: toBase64(iv), data };
}
export async function openText({ key }: NoteKey, noteId: string, sealed: Sealed): Promise<unknown> {
  let bytes: ArrayBuffer;
  try {
    bytes = await crypto.subtle.decrypt(cipher(fromBase64(sealed.iv), noteId), key, fromBase64(sealed.data));
  } catch {
    throw new WrongPassphrase();
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

export const sealNote = (key: NoteKey, noteId: string, { title, tags, content }: NoteSecret) => sealText(key, noteId, { title, tags, content });
/** Checked like anything else that comes from outside. */
export const openSealed = async (key: NoteKey, noteId: string, sealed: Sealed): Promise<NoteSecret> => secretSchema.parse(await openText(key, noteId, sealed));

/** How a picture of a locked note is encrypted; the picture itself is stored apart. */
export const mediaLockSchema = sealedSchema.omit({ data: true });
export type MediaLock = z.infer<typeof mediaLockSchema>;
export async function sealBytes({ salt, rounds, key }: NoteKey, noteId: string, bytes: Uint8Array<ArrayBuffer>) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const lock: MediaLock = { v: 1, kdf: "PBKDF2-SHA256", rounds, salt, iv: toBase64(iv) };
  return { lock, bytes: new Uint8Array(await crypto.subtle.encrypt(cipher(iv, noteId), key, bytes)) };
}
export async function openBytes({ key }: NoteKey, noteId: string, lock: MediaLock, bytes: Uint8Array<ArrayBuffer>) {
  try { return new Uint8Array(await crypto.subtle.decrypt(cipher(fromBase64(lock.iv), noteId), key, bytes)); } catch { throw new WrongPassphrase(); }
}

/** The keys of one open note, by salt: its versions may have older locks. */
export class KeyRing {
  private keys = new Map<string, NoteKey>();
  add(key: NoteKey) { this.keys.set(key.salt, key); return key; }
  get(sealed: Pick<Sealed, "salt">) { return this.keys.get(sealed.salt); }
  async open(noteId: string, sealed: Sealed, passphrase?: string) {
    const known = this.get(sealed);
    if (known) return openSealed(known, noteId, sealed);
    if (passphrase === undefined) throw new WrongPassphrase();
    const key = await deriveNoteKey(passphrase, sealed);
    const secret = await openSealed(key, noteId, sealed);
    this.add(key);
    return secret;
  }
}
