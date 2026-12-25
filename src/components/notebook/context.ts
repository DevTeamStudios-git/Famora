"use client";

import * as React from "react";
import type { NoteNode, NotebookScope } from "@/lib/notebook";
import type { NoteGroup } from "@/lib/notes/organise";
import type { NoteKind, NoteSettings } from "@/lib/notes/props";
import type { LocalNote } from "@/lib/notes/records";
import type { NoteSession } from "@/lib/notes/session";
import type { NotebookSettings } from "@/lib/notes/settings";
import type { NotesSnapshot, NoteStatus, NoteStore } from "@/lib/notes/store";

/** What a dialog is about. */
export type Ask =
  | { type: "history" | "share" | "lock" | "remove-lock" | "folder" | "labels" | "reminder" | "erase" | "export"; note: LocalNote }
  | { type: "export-open" | "folder-open" | "labels-open" | "reminder-open"; session: NoteSession }
  | { type: "groups" | "import" | "shortcuts" | "empty-trash" }
  | { type: "unlock"; note: LocalNote; then: (passphrase: string) => Promise<void> };

export type Notebook = NotesSnapshot & {
  store: NoteStore;
  status: NoteStatus;
  settings: NotebookSettings;
  setSetting: <K extends keyof NotebookSettings>(key: K, value: NotebookSettings[K]) => void;
  scope: NotebookScope;
  /** Folders and labels of both notebooks, with changes that still wait. */
  groups: NoteGroup[];
  canCreate: boolean;
  busy: boolean;
  /** Runs a change and says so when it fails. */
  perform: (work: () => Promise<unknown>) => Promise<boolean>;
  ask: (ask: Ask) => void;
  open: (id: string) => void;
  begin: (kind: NoteKind, start?: { title?: string; content?: NoteNode; props?: Partial<NoteSettings>; checklist?: boolean }) => void;
  /** Changes how a note is kept: colour, folder, reminder, page look. */
  keepAs: (target: LocalNote | NoteSession, change: Partial<NoteSettings>) => void;
};
export const NotebookContext = React.createContext<Notebook | null>(null);
export function useNotebook() {
  const value = React.useContext(NotebookContext);
  if (!value) throw new Error("Use this inside the notebook.");
  return value;
}
const server = () => null;
export const useSession = (session: NoteSession | null) =>
  React.useSyncExternalStore(session?.subscribe ?? (() => () => {}), () => session?.state ?? null, server);
