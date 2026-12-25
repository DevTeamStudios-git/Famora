"use client";

import * as React from "react";
import { NoteStore, type MediaLink, type NotesSnapshot, type NoteStatus } from "@/lib/notes/store";
import type { NoteSyncRequest, NoteSyncResponse } from "@/lib/notes/records";
import { LOCK_HEADER } from "@/lib/notes/media-rules";
import { mediaLockSchema } from "@/lib/notes/seal";
import { SyncFailure } from "@/lib/tools/store";
import { useFamilyChange } from "@/components/core/realtime-sync";

async function ask(userId: string, path: string, init: RequestInit = {}) {
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers: { ...init.headers, "X-Famora-User": userId }, signal: AbortSignal.timeout(45_000) });
  } catch {
    throw new SyncFailure("offline");
  }
  // Signed out, the proxy answers with the sign-in page instead of an answer.
  if (response.status === 401 || response.redirected) throw new SyncFailure("signed-out");
  return response;
}
async function send(userId: string, request: NoteSyncRequest): Promise<NoteSyncResponse> {
  const response = await ask(userId, "/api/notebook/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) });
  if (response.status === 403) throw new SyncFailure("signed-out");
  const answer = await response.json().catch(() => null);
  if (!response.ok || !answer) throw new SyncFailure("error", answer?.error);
  return answer;
}
const mediaLink = (userId: string): MediaLink => ({
  async get(id) {
    const response = await ask(userId, `/api/notebook/media/${id}`);
    if (!response.ok) return null;
    const lock = response.headers.get(LOCK_HEADER);
    return { mime: response.headers.get("x-famora-type") ?? "image/webp", bytes: new Uint8Array(await response.arrayBuffer()), lock: lock ? mediaLockSchema.parse(JSON.parse(lock)) : null };
  },
  async put({ id, pageId, mime, bytes, lock }) {
    const response = await ask(userId, `/api/notebook/media/${id}?note=${pageId}`, { method: "PUT", headers: { "Content-Type": mime, ...(lock ? { [LOCK_HEADER]: JSON.stringify(lock) } : {}) }, body: bytes });
    if (response.ok) return null;
    const answer = await response.json().catch(() => null);
    // The server's own trouble passes; a refusal does not.
    if (response.status >= 500 || !answer) throw new SyncFailure("error");
    return String(answer.error);
  },
});

/** This member's notes on this device, kept in step with the server. */
export function useNoteStore(userId: string) {
  const [store, setStore] = React.useState<NoteStore | null>(null);
  React.useEffect(() => {
    let current: NoteStore | null = null;
    let ended = false;
    void NoteStore.open(userId, (request) => send(userId, request), mediaLink(userId)).then((opened) => {
      if (ended) return opened.close();
      current = opened;
      setStore(opened);
      void opened.sync();
    });
    const sync = () => {
      if (document.visibilityState === "visible") void current?.sync();
    };
    // Others in the same note see each other's words within seconds.
    let ticks = 0;
    const timer = window.setInterval(() => { if (++ticks % 12 === 0 || (current?.looking && ticks % (current.snapshot.here.length ? 1 : 4) === 0)) sync(); }, 5_000);
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      ended = true;
      window.clearInterval(timer);
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
      setStore(null);
      current?.close();
    };
  }, [userId]);
  useFamilyChange(["notebook_pages", "shared_page_grants", "page_tags"], () => void store?.sync());
  return store;
}

const NOTHING: NotesSnapshot = { notes: [], drafts: new Set(), info: null, ops: [], here: [] };
const OPENING: NoteStatus = { sync: "syncing", pending: 0, problems: 0, onDevice: true };
const never = () => () => {};
export function useNotes(store: NoteStore | null) {
  const snapshot = React.useSyncExternalStore(store?.subscribe ?? never, () => store?.snapshot ?? NOTHING, () => NOTHING);
  const status = React.useSyncExternalStore(store?.subscribe ?? never, () => store?.status ?? OPENING, () => OPENING);
  return { ...snapshot, status };
}
