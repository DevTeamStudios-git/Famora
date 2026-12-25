"use client";

import { useId, useState } from "react";
import { PASSPHRASE_MIN, WrongPassphrase } from "@/lib/notes/seal";
import { messageOf } from "@/lib/notes/session";
import { Button, ToolDialog } from "@/components/tools/ui";
import { useT } from "@/lib/i18n/client";

export function Passphrase({ label, value, onChange, fresh = false, start }: { label: string; value: string; onChange: (value: string) => void; fresh?: boolean; start?: boolean }) {
  const id = useId();
  return (
    <div className="n-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="password" className="t-field" data-autofocus={start ? "" : undefined} autoComplete={fresh ? "new-password" : "off"} value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}
/** What is wrong with a new passphrase, or nothing. */
export function usePassphraseProblem(passphrase: string, again: string) {
  const t = useT();
  return passphrase.length < PASSPHRASE_MIN
    ? t("Use at least {count} characters. A few unrelated words work well.", { count: PASSPHRASE_MIN })
    : again && again !== passphrase ? t("The two passphrases are not the same.") : "";
}

/** Asks for the passphrase and hands it on; it is not kept anywhere. */
export function UnlockDialog({ name, onClose, onUnlock }: { name: string; onClose: () => void; onUnlock: (passphrase: string) => Promise<void> }) {
  const t = useT();
  const [passphrase, setPassphrase] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <ToolDialog title={t("Unlock note")} description={name} open onClose={() => { if (!busy) onClose(); }}>
      <form className="t-group" onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setError("");
        onUnlock(passphrase).catch((problem) => setError(t(problem instanceof WrongPassphrase ? "That passphrase does not open this note." : messageOf(problem)))).finally(() => setBusy(false));
      }}>
        <Passphrase start label={t("Passphrase")} value={passphrase} onChange={setPassphrase} />
        {error && <p role="alert" className="n-problem">{error}</p>}
        <div className="t-actions">
          <Button onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
          <Button look="primary" type="submit" disabled={busy || !passphrase}>{t("Unlock")}</Button>
        </div>
      </form>
    </ToolDialog>
  );
}

export function LockDialog({ name, onClose, onLock }: { name: string; onClose: () => void; onLock: (passphrase: string, label: string) => Promise<void> }) {
  const t = useT();
  const labelId = useId();
  const [passphrase, setPassphrase] = useState("");
  const [again, setAgain] = useState("");
  const [label, setLabel] = useState(t("Locked note"));
  const [understood, setUnderstood] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const problem = usePassphraseProblem(passphrase, again);
  return (
    <ToolDialog title={t("Lock note")} description={name} open onClose={() => { if (!busy) onClose(); }}>
      <form className="t-group" onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setError("");
        onLock(passphrase, label.trim() || t("Locked note")).catch((failure) => setError(t(messageOf(failure)))).finally(() => setBusy(false));
      }}>
        <p className="t-note n-problem">{t("If you lose the passphrase, nobody can open this note again. Famora cannot reset it.")}</p>
        <ul className="n-list t-muted">
          <li>{t("The title, tags and text are encrypted on this device before they are saved.")}</li>
          <li>{t("Its pictures, comments and earlier versions are encrypted with the same passphrase.")}</li>
          <li>{t("Its color, folder and reminder stay readable.")}</li>
          <li>{t("System backups made before today can hold the old text until they expire.")}</li>
          <li>{t("The Android app shows the note as locked but cannot open it yet.")}</li>
        </ul>
        <Passphrase fresh start label={t("Passphrase")} value={passphrase} onChange={setPassphrase} />
        <Passphrase fresh label={t("Repeat the passphrase")} value={again} onChange={setAgain} />
        {passphrase && problem ? <p className="t-muted" role="status">{problem}</p> : null}
        <div className="n-field">
          <label htmlFor={labelId}>{t("Name shown while locked")}</label>
          <input id={labelId} className="t-field" maxLength={200} value={label} onChange={(event) => setLabel(event.target.value)} />
          <span className="t-muted">{t("This name is not encrypted.")}</span>
        </div>
        <label className="n-check"><input type="checkbox" checked={understood} onChange={(event) => setUnderstood(event.target.checked)} />{t("I have kept the passphrase somewhere safe.")}</label>
        {error && <p role="alert" className="n-problem">{error}</p>}
        <div className="t-actions">
          <Button onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
          <Button look="primary" type="submit" disabled={busy || Boolean(problem) || again !== passphrase || !understood}>{t("Lock note")}</Button>
        </div>
      </form>
    </ToolDialog>
  );
}
