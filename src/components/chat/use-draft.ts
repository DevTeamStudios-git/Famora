"use client";

import * as React from "react";

export const DRAFT_SAVE_INTERVAL_MS = 12_000;

/**
 * Drafts stay on this device, one per account and conversation, so another
 * account signing in on the same browser never gets them.
 */
export function draftKey(memberId: string, conversationId: string) {
  return `famora:draft:${memberId}:${conversationId}`;
}

// Storage can be blocked or full; drafts are then simply not kept.
function read(key: string) {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function write(key: string, text: string) {
  try {
    if (text.trim()) window.localStorage.setItem(key, text);
    else window.localStorage.removeItem(key);
  } catch {
    // Nothing to do.
  }
}

/**
 * The composer's text, kept as a draft when `key` is given: restored on mount,
 * saved every few seconds and on leaving the conversation or the page.
 */
export function useDraft(key: string | undefined) {
  const [value, setState] = React.useState("");
  const latest = React.useRef("");
  /** Whether there are changes not yet saved; an untouched tab overwrites nothing. */
  const unsaved = React.useRef(false);
  const mounted = React.useRef(false);

  const setValue = React.useCallback(
    (next: string) => {
      latest.current = next;
      unsaved.current = true;
      setState(next);
      // Emptied: forget it now, not at the next save.
      if (key && !next.trim()) write(key, "");
    },
    [key],
  );

  React.useEffect(() => {
    if (!key) return;
    mounted.current = true;
    let active = true;
    const stored = read(key);
    latest.current = stored;
    unsaved.current = false;
    // After hydration, so the server's empty field and the first render agree.
    queueMicrotask(() => {
      if (active) setState(latest.current);
    });

    const save = () => {
      if (!unsaved.current) return;
      write(key, latest.current);
      unsaved.current = false;
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") save();
    };
    const timer = window.setInterval(save, DRAFT_SAVE_INTERVAL_MS);
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      active = false;
      mounted.current = false;
      window.clearInterval(timer);
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", onHide);
      save();
    };
  }, [key]);

  /**
   * Call once a message went through. Also works after the composer has gone
   * away, and leaves alone anything written since.
   */
  const clearSent = React.useCallback(
    (sent: string) => {
      if (latest.current.trim() !== sent) return;
      // Once gone, the stored draft may belong to a newer visit to this chat.
      if (key && (mounted.current || read(key).trim() === sent)) write(key, "");
      latest.current = "";
      unsaved.current = false;
      setState("");
    },
    [key],
  );

  return { value, setValue, clearSent };
}
