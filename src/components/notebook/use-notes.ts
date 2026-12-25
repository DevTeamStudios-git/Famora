"use client";

import * as React from "react";
import { NoteStore, type NotesSnapshot, type NoteStatus } from "@/lib/notes/store";
import type { NoteSyncRequest, NoteSyncResponse } from "@/lib/notes/records";
import { SyncFailure } from "@/lib/tools/store";
import { useFamilyChange } from "@/components/core/realtime-sync";
import { keepPageOffline } from "@/components/tools/offline";

async function send(userId: string, request: NoteSyncRequest): Promise<NoteSyncResponse> {
  let response: Response;
  try {
    response = await fetch("/api/notebook/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Famora-User": userId },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new SyncFailure("offline");
  }
  // Signed out, the proxy answers with the sign-in page instead of JSON.
  if (response.status === 401 || response.status === 403 || response.redirected) throw new SyncFailure("signed-out");
  const answer = await response.json().catch(() => null);
  if (!response.ok || !answer) throw new SyncFailure("error", answer?.error);
  return answer;
}

/** This member's notes on this device, kept in step with the server. */
export function useNoteStore(userId: string) {
  const [store, setStore] = React.useState<NoteStore | null>(null);
  React.useEffect(() => {
    let current: NoteStore | null = null;
    let ended = false;
    void NoteStore.open(userId, (request) => send(userId, request)).then((opened) => {
      if (ended) return opened.close();
      current = opened;
      setStore(opened);
      void opened.sync();
    });
    const sync = () => {
      if (document.visibilityState === "visible") void current?.sync();
    };
    const timer = window.setInterval(sync, 60_000);
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    const forget = keepPageOffline();
    return () => {
      ended = true;
      window.clearInterval(timer);
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
      forget?.();
      setStore(null);
      current?.close();
    };
  }, [userId]);
  useFamilyChange(["notebook_pages", "shared_page_grants", "page_tags"], () => void store?.sync());
  return store;
}

const NOTHING: NotesSnapshot = { notes: [], drafts: new Set(), info: null };
const OPENING: NoteStatus = { sync: "syncing", pending: 0, problems: 0, onDevice: true };
const never = () => () => {};
export function useNotes(store: NoteStore | null) {
  const snapshot = React.useSyncExternalStore(store?.subscribe ?? never, () => store?.snapshot ?? NOTHING, () => NOTHING);
  const status = React.useSyncExternalStore(store?.subscribe ?? never, () => store?.status ?? OPENING, () => OPENING);
  return { ...snapshot, status };
}
