"use client";

import { Check, CloudUpload, Save } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import type { LocalNote } from "@/lib/notes/records";
import type { NoteSession } from "@/lib/notes/session";
import { useNotebook, useSession } from "@/components/notebook/context";
import { Button } from "@/components/tools/ui";

/** Saved, being saved, or waiting for the Save button. */
export function SaveState({ session }: { session: NoteSession }) {
  const t = useT();
  const { settings } = useNotebook();
  const { unsaved, saving } = useSession(session)!;
  if (!session.canEdit) return <span className="t-muted">{t("Read only")}</span>;
  if (unsaved && !settings.notebookAutosave) return <Button look="primary" onClick={() => void session.save()}><Save size={16} aria-hidden />{t("Save")}</Button>;
  return <span className="n-saved t-muted" data-testid="note-saved">{unsaved || saving ? <><CloudUpload size={16} aria-hidden />{t("Saving…")}</> : <><Check size={16} aria-hidden />{t("Saved")}</>}</span>;
}

/** What the member has to know about the open note. */
export function SessionNotices({ session, note, whole }: { session: NoteSession; note: LocalNote | null; whole: boolean }) {
  const t = useT();
  const { store, here, settings } = useNotebook();
  const { restored, problem, shut, conflicts } = useSession(session)!;
  const others = here.map((one) => one.name).filter(Boolean);
  return (
    <>
      {others.length > 0 && <p className="n-here" data-testid="note-here"><i aria-hidden />{t("Also here: {names}", { names: others.join(", ") })}</p>}
      {restored && !settings.notebookAutosave && <p role="status" className="t-note">{t("This is what you typed before without saving it.")}<Button onClick={() => void session.discard()}>{t("Discard it")}</Button></p>}
      {(problem || note?.problem) && <p role="alert" className="t-note n-problem">{t(problem ?? note!.problem!)} {t("Your text is safe on this device.")}{note?.problem && !problem && <Button onClick={() => void store.retry(note.id)}>{t("Try again")}</Button>}</p>}
      {shut && <p role="alert" className="t-note">{t("This note was locked on another device. Close it and open it with the passphrase; what you typed is kept.")}</p>}
      {(conflicts > 0 || Boolean(note?.conflicts)) && <p role="status" className="t-note">{t("Changed on two devices. Both versions were kept in the note.")}</p>}
      {(!whole || note?.readable === false) && <p role="status" className="t-note">{t("This note holds something this version of Famora cannot show, so it cannot be edited here.")}</p>}
      {note?.rescued && <p className="t-note">{t("Your copy: the shared note can no longer be changed by you.")}</p>}
    </>
  );
}
