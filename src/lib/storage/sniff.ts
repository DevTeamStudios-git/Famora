import "server-only";

import { fileTypeFromBuffer } from "file-type";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { CHAT_FILE_TYPES, extensionOf, MAX_BYTES, plainMime } from "@/lib/chat/files";
import { officeBinary, readText } from "@/lib/shared/file-check";
import { looksLikePlainText } from "@/lib/validation/attachments";

// Enough for magic numbers, for the type list inside most Office files and for
// the track list of a WebM. Still tiny compared to a real attachment.
const SNIFF_BYTES = 64 * 1024;

export type StoredObjectInfo = {
  /** The real, storage-reported byte size — NOT the client's declared size. */
  size: number;
  exists: true;
};

/**
 * Looks up an uploaded object's real size directly from Storage. Storage's
 * recorded size reflects actual bytes received, so — unlike the recorded
 * `mimetype` (which is just whatever Content-Type header the uploader sent)
 * — this number is not client-spoofable and is safe to use as the security
 * boundary for size limits.
 */
export async function statUploadedObject(
  bucket: string,
  path: string,
): Promise<StoredObjectInfo | null> {
  const admin = getSupabaseAdminClient();
  const slash = path.lastIndexOf("/");
  const folder = slash === -1 ? "" : path.slice(0, slash);
  const fileName = slash === -1 ? path : path.slice(slash + 1);

  const { data, error } = await admin.storage
    .from(bucket)
    .list(folder, { search: fileName, limit: 1 });

  if (error || !data || data.length === 0) return null;
  const object = data.find((f) => f.name === fileName);
  if (!object?.metadata) return null;

  return { size: object.metadata.size, exists: true };
}

async function readStart(bucket: string, path: string, bytes: number): Promise<Uint8Array | null> {
  const { data: signed, error } = await getSupabaseAdminClient().storage.from(bucket).createSignedUrl(path, 60);
  if (error || !signed?.signedUrl) return null;
  // storage-js can't send a Range header. A backend that ignores it sends the
  // whole object, of which only the start is read here.
  const response = await fetch(signed.signedUrl, { headers: { Range: `bytes=0-${bytes - 1}` } });
  if (!response.ok || !response.body) return null;
  const reader = response.body.getReader();
  const buffer = new Uint8Array(bytes);
  let filled = 0;
  while (filled < bytes) {
    const { done, value } = await reader.read();
    if (done) break;
    const part = value.subarray(0, bytes - filled);
    buffer.set(part, filled);
    filled += part.length;
  }
  void reader.cancel().catch(() => {});
  return buffer.slice(0, filled);
}

const EXCERPT_LINES = 8;
const EXCERPT_LINE_LENGTH = 160;

export type Sniffed = { mime: string; excerpt?: string };

/**
 * What the first bytes of a file really are, or null when that isn't clear.
 * "needsAll" means only the whole file can tell (old and unusual Office files).
 */
export async function detectType(fileName: string, start: Uint8Array): Promise<Sniffed | "needsAll" | null> {
  const found = await fileTypeFromBuffer(start).catch(() => undefined);
  // An archive that is cut short can't be read, so it comes back as nothing.
  if (!found && start[0] === 0x50 && start[1] === 0x4b && start[2] === 3 && start[3] === 4) return "needsAll";
  if (found) {
    const mime = plainMime(found.mime);
    if (mime === "application/ogg") return { mime: "audio/ogg" };
    if (mime === "application/x-cfb" || mime === "application/zip") return "needsAll";
    // The containers of WebM and MP4 don't say whether there is a picture.
    if (mime === "video/webm" && !hasText(start, "V_") && hasText(start, "A_")) return { mime: "audio/webm" };
    if (mime === "video/mp4" && extensionOf(fileName) === "m4a") return { mime: "audio/mp4" };
    return { mime };
  }
  // Text has no magic bytes. The name alone is never enough: the bytes must be
  // text as well, so nothing else gets in by being called "notes.txt".
  const ext = extensionOf(fileName);
  if (ext !== "txt" && ext !== "md") return null;
  const text = textOf(start);
  if (text === null) return null;
  const excerpt = text
    .split(/\r\n|\r|\n/)
    .slice(0, EXCERPT_LINES)
    .map((line) => line.slice(0, EXCERPT_LINE_LENGTH))
    .join("\n")
    .trimEnd();
  return { mime: CHAT_FILE_TYPES[ext].mime, excerpt };
}

/** Codec names in a WebM's track list, such as V_VP9 and A_OPUS. */
function hasText(bytes: Uint8Array, prefix: "V_" | "A_"): boolean {
  const names = prefix === "V_" ? ["V_VP8", "V_VP9", "V_AV1", "V_MPEG"] : ["A_OPUS", "A_VORBIS", "A_AAC"];
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
  return names.some((name) => text.includes(name));
}

/** The text, also from old Windows notes. UTF-8 goes first because its last character may be cut. */
function textOf(bytes: Uint8Array): string | null {
  if (looksLikePlainText(bytes)) return new TextDecoder("utf-8").decode(bytes);
  return readText(bytes, true)?.text ?? null;
}

/** An Office file, from all of its bytes. */
export async function detectOffice(bytes: Uint8Array): Promise<Sniffed | null> {
  const old = officeBinary(bytes);
  if (old) return { mime: CHAT_FILE_TYPES[old].mime };
  const found = await fileTypeFromBuffer(bytes).catch(() => undefined);
  // A plain archive stays one, and chat doesn't take those.
  return found && found.mime !== "application/zip" && found.mime !== "application/x-cfb" ? { mime: plainMime(found.mime) } : null;
}

/**
 * The real type of an uploaded object, read from its bytes. Neither the type
 * the client declared nor the one Storage recorded (an echo of it) counts.
 */
export async function sniffUploaded(bucket: string, path: string, size: number): Promise<Sniffed | null> {
  const start = await readStart(bucket, path, SNIFF_BYTES);
  if (!start) return null;
  const result = await detectType(path, start);
  if (result !== "needsAll") return result;
  if (size > MAX_BYTES.DOCUMENT) return null;
  const all = size <= start.length ? start : await readStart(bucket, path, size);
  return all && detectOffice(all);
}

/** Best-effort delete — used for cleanup after failed/rejected uploads. */
export async function deleteUploadedObjects(
  bucket: string,
  paths: string[],
): Promise<void> {
  if (paths.length === 0) return;
  const admin = getSupabaseAdminClient();
  await admin.storage.from(bucket).remove(paths);
}
