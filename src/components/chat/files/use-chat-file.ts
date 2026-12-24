"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { saveLink } from "@/lib/save-link";
import { useT } from "@/lib/i18n/client";
import { openChatFile } from "@/server/actions/attachments";
import type { ChatAttachment } from "@/server/queries/chat";

/**
 * The addresses of one attachment. They stay the same while the messages are
 * fetched again, so nothing reloads or stops playing, and they last an hour:
 * `refresh` gets new ones, and says whether that worked.
 */
export function useChatFile(attachment: ChatAttachment) {
  const { id } = attachment;
  const [links, setLinks] = useState({ url: attachment.url, posterUrl: attachment.posterUrl });
  const refresh = useCallback(async () => {
    const result = await openChatFile(id).catch(() => null);
    if (!result?.ok) return false;
    setLinks(result.data);
    return true;
  }, [id]);
  const download = useDownloadFile(id);
  return { ...links, refresh, download };
}

export function useDownloadFile(id: string) {
  const t = useT();
  return useCallback(async () => {
    const result = await openChatFile(id, "download").catch(() => null);
    if (result?.ok) saveLink(result.data.url);
    else toast.error(t(result?.error ?? "The file could not be opened. Please try again."));
  }, [id, t]);
}

export type Trouble = "link" | "format";

/**
 * What to do when a picture or player reports an error: get a new address
 * once, and if the file still fails, this browser can't show it.
 */
export function useTrouble(refresh?: () => Promise<boolean>) {
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [refreshed, setRefreshed] = useState(false);
  const retry = useCallback(async () => {
    setTrouble(null);
    if (refresh && !(await refresh())) setTrouble("link");
  }, [refresh]);
  const onError = useCallback(() => {
    if (!refresh || refreshed) return setTrouble("format");
    setRefreshed(true);
    void retry();
  }, [refresh, refreshed, retry]);
  /** It works, so a later error is an expired address again. */
  const onReady = useCallback(() => setRefreshed(false), []);
  return { trouble, onError, onReady, retry };
}

/** Pauses every other chat player when one starts. */
export function useOnePlayer() {
  useEffect(() => {
    if (++listeners === 1) document.addEventListener("play", pauseOthers, true);
    return () => {
      if (--listeners === 0) document.removeEventListener("play", pauseOthers, true);
    };
  }, []);
}
let listeners = 0;
function pauseOthers(event: Event) {
  const started = event.target;
  if (!(started instanceof HTMLMediaElement) || !started.dataset.chatMedia) return;
  for (const other of document.querySelectorAll<HTMLMediaElement>("[data-chat-media]")) if (other !== started) other.pause();
}
