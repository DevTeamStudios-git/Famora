import "server-only";

// The only door to the private `shared` bucket. Clients have no rights on it,
// so every call here uses the service role: callers must have checked the
// member's permission and the post's audience first.

import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { deleteUploadedObjects, statUploadedObject } from "@/lib/storage/sniff";
import { extensionOf, storedContentType } from "@/lib/shared/config";

export const SHARED_BUCKET = "shared";
const VIEW_SECONDS = 5 * 60;
const DOWNLOAD_SECONDS = 60;

const bucket = () => getSupabaseAdminClient().storage.from(SHARED_BUCKET);

/** A fresh path in the family's folder. Names never come from the client. */
export const newSharedPath = (familyId: string, fileName: string) =>
  `${familyId}/${crypto.randomUUID()}.${extensionOf(fileName)}`;

/** A one-time upload address for one path. It can't overwrite a stored file. */
export async function signSharedUpload(path: string): Promise<{ token: string; signedUrl: string }> {
  const { data, error } = await bucket().createSignedUploadUrl(path, { upsert: false });
  if (error || !data) throw error ?? new Error("No upload address");
  return { token: data.token, signedUrl: data.signedUrl };
}

/** The stored size, or null when nothing was uploaded. */
export const sharedObjectSize = async (path: string) => (await statUploadedObject(SHARED_BUCKET, path))?.size ?? null;

export async function readSharedObject(path: string): Promise<Uint8Array> {
  const { data, error } = await bucket().download(path);
  if (error || !data) throw error ?? new Error("File missing");
  return new Uint8Array(await data.arrayBuffer());
}

/** Throws unless the object was there and `to` was free. */
export async function moveSharedObject(from: string, to: string): Promise<void> {
  const { error } = await bucket().move(from, to);
  if (error) throw error;
}

/** Saves a link's preview image, which the server fetched and checked. */
export async function storeSharedImage(path: string, bytes: Uint8Array, contentType: string): Promise<void> {
  const { error } = await bucket().upload(path, bytes, { contentType, upsert: false });
  if (error) throw error;
}

export async function signSharedFile(path: string, name: string, mode: "view" | "download"): Promise<string> {
  const { data, error } = await bucket().createSignedUrl(
    path,
    mode === "download" ? DOWNLOAD_SECONDS : VIEW_SECONDS,
    // Everything but a PDF is only ever handed over as an attachment.
    mode === "download" || storedContentType(path) !== "application/pdf" ? { download: name } : undefined,
  );
  if (error || !data) throw error ?? new Error("No file address");
  return data.signedUrl;
}

export async function signSharedImages(paths: string[]): Promise<Map<string, string>> {
  const signed = new Map<string, string>();
  if (!paths.length) return signed;
  const { data } = await bucket().createSignedUrls(paths, VIEW_SECONDS);
  for (const item of data ?? []) if (item.path && item.signedUrl) signed.set(item.path, item.signedUrl);
  return signed;
}

/** Throws if Storage refuses, so callers keep the rows that name the files. */
export async function removeSharedObjects(paths: string[]): Promise<void> {
  if (!paths.length) return;
  const { error } = await bucket().remove(paths);
  if (error) throw error;
}

/** Best effort: whatever is left is cleaned up with its draft. */
export const discardSharedObjects = (paths: string[]) => deleteUploadedObjects(SHARED_BUCKET, paths);
