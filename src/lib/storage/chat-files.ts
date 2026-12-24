import "server-only";

// The only door to chat files in the `families` bucket. It uses the service
// role, so callers must first check that the member may use the conversation.
// Clients send and fetch files through the short-lived addresses made here.

import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { deleteUploadedObjects } from "@/lib/storage/sniff";

export const CHAT_BUCKET = "families";
const VIEW_SECONDS = 60 * 60;
const DOWNLOAD_SECONDS = 5 * 60;

const bucket = () => getSupabaseAdminClient().storage.from(CHAT_BUCKET);

/** The preview picture of an upload lives beside it, so its path is never sent by a client. */
export const posterPath = (path: string) => `${path.slice(0, path.lastIndexOf("/"))}/preview/poster.jpg`;

/** A one-time upload address for one path. It can't overwrite a stored file. */
export async function signChatUpload(path: string): Promise<string> {
  const { data, error } = await bucket().createSignedUploadUrl(path, { upsert: false });
  if (error || !data) throw error ?? new Error("No upload address");
  return data.signedUrl;
}

export async function signChatFiles(paths: string[]): Promise<Map<string, string>> {
  const signed = new Map<string, string>();
  if (!paths.length) return signed;
  const { data } = await bucket().createSignedUrls(paths, VIEW_SECONDS);
  for (const item of data ?? []) if (item.path && item.signedUrl) signed.set(item.path, item.signedUrl);
  return signed;
}

/** An address that saves the file under its own name instead of showing it. */
export async function signChatDownload(path: string, name: string): Promise<string> {
  const { data, error } = await bucket().createSignedUrl(path, DOWNLOAD_SECONDS, { download: name });
  if (error || !data) throw error ?? new Error("No file address");
  return data.signedUrl;
}

/** Best effort, with the preview pictures. */
export const discardChatFiles = (paths: string[]) =>
  deleteUploadedObjects(CHAT_BUCKET, paths.flatMap((path) => [path, posterPath(path)])).catch(() => {});
