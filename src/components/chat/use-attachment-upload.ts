"use client";

import * as React from "react";
import { quickValidateFile, CHAT_MAX_ATTACHMENTS_PER_MESSAGE } from "@/lib/validation/attachments";
import { cancelUploadStaging, createChatUpload } from "@/server/actions/attachments";
import { describeFile, type Description } from "@/components/chat/files/describe-file";
import { chatFileType, LARGE_ON_MOBILE_DATA, viewOf, type FileView } from "@/lib/chat/files";
import { putFile } from "@/lib/put-file";
import { useT } from "@/lib/i18n/client";

export type StagedAttachment = {
  id: string;
  file: File;
  view: FileView;
  mime: string;
  /**
   * "held": a large video on mobile data, waiting for a yes. "refused": chat
   * doesn't take it, so trying again is no use.
   */
  status: "held" | "uploading" | "uploaded" | "error" | "refused";
  progress: number; // 0-100
  error?: string;
  /** Where the file is in storage, once uploaded. */
  path?: string;
  /** The file on this device, to show or play it before sending. */
  localUrl?: string;
  posterUrl?: string;
  description?: Description;
  hasPoster: boolean;
  caption: string;
};

export type SentAttachment = {
  path: string;
  fileName: string;
  caption?: string;
  durationMs?: number;
  width?: number;
  height?: number;
  pages?: number;
  poster?: boolean;
};

const onMobileData = () => {
  const { connection } = navigator as { connection?: { type?: string; saveData?: boolean } };
  return connection?.type === "cellular" || connection?.saveData === true;
};

/** Sends one file straight to storage and returns its path. The server checks it when the message is sent. */
export async function uploadChatFile(
  file: Blob,
  { fileName, purpose = "ATTACHMENT", signal, poster, onProgress }: {
    fileName: string;
    purpose?: "ATTACHMENT" | "VOICE";
    signal: AbortSignal;
    poster?: Promise<Blob | undefined>;
    onProgress?: (percent: number) => void;
  },
): Promise<{ path: string; hasPoster: boolean }> {
  const ticket = await createChatUpload({ fileName, mimeType: file.type, size: file.size, purpose });
  if (!ticket.ok) throw new UploadRefused(ticket.error);
  const { path, uploadUrl, contentType, posterUrl } = ticket.data;
  try {
    const [, hasPoster] = await Promise.all([
      putFile(uploadUrl, file, contentType, signal, onProgress),
      (async () => {
        const picture = posterUrl ? await poster : undefined;
        if (!picture) return false;
        // The message is fine without its preview picture.
        return putFile(posterUrl!, picture, "image/jpeg", signal).then(() => true, () => false);
      })(),
    ]);
    signal.throwIfAborted();
    return { path, hasPoster };
  } catch (error) {
    void cancelUploadStaging(path).catch(() => {});
    throw error;
  }
}

/** The server's reason, as a text key or already translated. */
export class UploadRefused extends Error {}

export function useAttachmentUpload() {
  const t = useT();
  const [attachments, setAttachments] = React.useState<StagedAttachment[]>([]);
  const running = React.useRef(new Map<string, AbortController>());

  function update(id: string, patch: Partial<StagedAttachment>) {
    setAttachments((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }

  async function start(id: string, file: File, description: Promise<Description>) {
    const controller = new AbortController();
    running.current.set(id, controller);
    update(id, { status: "uploading", progress: 0, error: undefined });
    try {
      const sent = await uploadChatFile(file, {
        fileName: file.name,
        signal: controller.signal,
        poster: description.then((d) => d.poster),
        onProgress: (progress) => update(id, { progress }),
      });
      update(id, { ...sent, status: "uploaded", progress: 100, description: await description });
    } catch (error) {
      if (controller.signal.aborted) return;
      update(id, {
        status: "error",
        error: error instanceof UploadRefused ? t(error.message) : t("Upload failed — check your connection."),
      });
    } finally {
      running.current.delete(id);
    }
  }

  function addFiles(files: FileList | File[]) {
    const room = CHAT_MAX_ATTACHMENTS_PER_MESSAGE - attachments.length;
    for (const file of Array.from(files).slice(0, Math.max(0, room))) {
      const id = crypto.randomUUID();
      const check = quickValidateFile(file, t);
      const type = chatFileType(file.name, file.type);
      const base = { id, file, progress: 0, hasPoster: false, caption: "" };
      if (!check.ok || !type || !file.size) {
        const error = check.ok ? t("This file is empty.") : check.error;
        setAttachments((prev) => [...prev, { ...base, view: "file", mime: "", status: "refused", error }]);
        continue;
      }
      const view = viewOf(type.mime);
      const localUrl = view === "image" || view === "video" || view === "audio" ? URL.createObjectURL(file) : undefined;
      const held = view === "video" && file.size > LARGE_ON_MOBILE_DATA && onMobileData();
      setAttachments((prev) => [...prev, { ...base, view, mime: type.mime, localUrl, status: held ? "held" : "uploading" }]);
      const description = describeFile(file, type.mime);
      void description.then((found) =>
        update(id, { description: found, posterUrl: found.poster && URL.createObjectURL(found.poster) }),
      );
      if (!held) void start(id, file, description);
    }
  }

  /** Tries a failed file again, or sends one that was held back. */
  function retry(id: string) {
    const target = attachments.find((a) => a.id === id);
    if (target && !running.current.has(id))
      void start(id, target.file, target.description ? Promise.resolve(target.description) : describeFile(target.file, target.mime));
  }

  function release(a: StagedAttachment) {
    if (a.localUrl) URL.revokeObjectURL(a.localUrl);
    if (a.posterUrl) URL.revokeObjectURL(a.posterUrl);
  }

  /** Stops the upload if it is running, and removes the file from storage. */
  function removeAttachment(id: string) {
    running.current.get(id)?.abort();
    const target = attachments.find((a) => a.id === id);
    if (!target) return;
    release(target);
    if (target.path) void cancelUploadStaging(target.path).catch(() => {});
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }

  function updateCaption(id: string, caption: string) {
    update(id, { caption });
  }

  /** After sending. */
  function reset() {
    for (const a of attachments) release(a);
    setAttachments([]);
  }

  // Stop uploads when the room closes. The server removes unsent files after a day.
  React.useEffect(() => {
    const uploads = running.current;
    return () => {
      for (const controller of uploads.values()) controller.abort();
    };
  }, []);

  const readyToSend: SentAttachment[] = attachments.flatMap(({ path, status, file, caption, description, hasPoster }) =>
    path && status === "uploaded"
      ? {
          path,
          fileName: file.name,
          caption: caption.trim() || undefined,
          durationMs: description?.durationMs,
          width: description?.width,
          height: description?.height,
          pages: description?.pages,
          poster: hasPoster,
        }
      : [],
  );
  const isUploading = attachments.some((a) => a.status === "uploading");
  /** Files that would be left out if the message were sent now. */
  const hasUnsent = attachments.some((a) => a.status !== "uploading" && a.status !== "uploaded");

  return { attachments, addFiles, retry, removeAttachment, updateCaption, reset, readyToSend, isUploading, hasUnsent };
}
