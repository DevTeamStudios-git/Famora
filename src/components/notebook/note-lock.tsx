"use client";

import { useId, useState } from "react";
import { Lock, LockOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PASSPHRASE_MIN, WrongPassphrase } from "@/lib/notes/seal";
import { useT } from "@/lib/i18n/client";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

function Passphrase({ label, value, onChange, fresh = false }: { label: string; value: string; onChange: (value: string) => void; fresh?: boolean }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <Input id={id} type="password" className="h-11" autoComplete={fresh ? "new-password" : "off"} value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

/** Asks for the passphrase and hands it on; it is not kept anywhere. */
export function UnlockDialog({ name, onClose, onUnlock }: { name: string; onClose: () => void; onUnlock: (passphrase: string) => Promise<void> }) {
  const t = useT();
  const [passphrase, setPassphrase] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><LockOpen className="h-4 w-4 text-muted-foreground" aria-hidden />{t("Unlock note")}</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          onUnlock(passphrase).catch((problem) => setError(t(problem instanceof WrongPassphrase ? "That passphrase does not open this note." : messageOf(problem)))).finally(() => setBusy(false));
        }}>
          <Passphrase label={t("Passphrase")} value={passphrase} onChange={setPassphrase} />
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" className="h-11" onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
            <Button type="submit" className="h-11" loading={busy} disabled={!passphrase}>{t("Unlock")}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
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
  const problem = passphrase.length < PASSPHRASE_MIN
    ? t("Use at least {count} characters. A few unrelated words work well.", { count: PASSPHRASE_MIN })
    : again && again !== passphrase ? t("The two passphrases are not the same.") : "";
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Lock className="h-4 w-4 text-muted-foreground" aria-hidden />{t("Lock note")}</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          onLock(passphrase, label.trim() || t("Locked note")).catch((failure) => setError(t(messageOf(failure)))).finally(() => setBusy(false));
        }}>
          <p className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm">
            {t("If you lose the passphrase, nobody can open this note again. Famora cannot reset it.")}
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>{t("The title, tags and text are encrypted on this device before they are saved.")}</li>
            <li>{t("Earlier versions of the note are encrypted with the same passphrase.")}</li>
            <li>{t("System backups made before today can hold the old text until they expire.")}</li>
            <li>{t("The Android app shows the note as locked but cannot open it yet.")}</li>
          </ul>
          <Passphrase fresh label={t("Passphrase")} value={passphrase} onChange={setPassphrase} />
          <Passphrase fresh label={t("Repeat the passphrase")} value={again} onChange={setAgain} />
          {passphrase && problem ? <p className="text-sm text-muted-foreground" role="status">{problem}</p> : null}
          <div className="space-y-1.5">
            <label htmlFor={labelId} className="text-sm font-medium">{t("Name shown while locked")}</label>
            <Input id={labelId} className="h-11" maxLength={200} value={label} onChange={(event) => setLabel(event.target.value)} />
            <p className="text-xs text-muted-foreground">{t("This name is not encrypted.")}</p>
          </div>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" className="size-5 accent-primary" checked={understood} onChange={(event) => setUnderstood(event.target.checked)} />
            {t("I have kept the passphrase somewhere safe.")}
          </label>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" className="h-11" onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
            <Button type="submit" className="h-11" loading={busy} disabled={Boolean(problem) || again !== passphrase || !understood}>{t("Lock note")}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
