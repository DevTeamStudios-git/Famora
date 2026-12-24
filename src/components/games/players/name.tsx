"use client";

// Choosing a name for one game, when joining or in the waiting room.

import { useId, useState } from "react";
import { Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PLAYER_NAME_MAX } from "@/lib/games/table";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

export function NameField({
  value,
  onChange,
  onStage = false,
}: {
  value: string;
  onChange: (name: string) => void;
  /** On the dark stage, where the usual grays don't show. */
  onStage?: boolean;
}) {
  const t = useT();
  const id = useId();
  return (
    <div className="w-full space-y-1.5 text-left">
      <label htmlFor={id} className="text-sm font-medium">{t("Your name in this game")}</label>
      <Input
        id={id}
        value={value}
        maxLength={PLAYER_NAME_MAX}
        autoComplete="off"
        placeholder={t("Your family name")}
        aria-describedby={`${id}-hint`}
        onChange={(event) => onChange(event.target.value)}
        className={cn("h-12 rounded-xl text-base", onStage && "border-white/25 bg-white/10 text-white placeholder:text-white/60")}
      />
      <p id={`${id}-hint`} className={cn("text-[13px]", onStage ? "text-[var(--play-stage-muted)]" : "text-muted-foreground")}>
        {t("Leave it empty to use your family name. The host can always see who you are.")}
      </p>
    </div>
  );
}

/** A button for the waiting room that opens the same field. */
export function ChangeName({
  current,
  busy,
  onSave,
  className,
}: {
  current: string;
  busy: boolean;
  /** Resolves to whether the new name was accepted. */
  onSave: (name: string) => Promise<boolean>;
  className?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(current);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className={cn("h-12 rounded-xl", className)}
        onClick={() => {
          setName(current);
          setOpen(true);
        }}
      >
        <Pencil aria-hidden /> {t("Change my name")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Change my name")}</DialogTitle>
            <DialogDescription>{t("You can change it until the game starts.")}</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if (await onSave(name)) setOpen(false);
            }}
          >
            <NameField value={name} onChange={setName} />
            <Button type="submit" className="h-12 w-full rounded-xl" loading={busy}>{t("Save name")}</Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
