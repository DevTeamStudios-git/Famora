"use client";

import { useEffect, useState } from "react";
import { Check, UserPlus } from "lucide-react";

import { PlayerAvatar } from "@/components/games/live/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { TableControls } from "@/components/games/table/use-table";
import type { AvatarConfig } from "@/lib/games/avatar";
import type { Invitee } from "@/lib/games/table";
import { useT } from "@/lib/i18n/client";
import { inviteToTable, loadInvitees } from "@/server/actions/game-tables";

/** Family members the host may ask, one tap each. */
export function InviteDialog({ table, open, onOpenChange }: { table: TableControls; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const { act, busy } = table;
  const { tableId, stateVersion } = table.view;
  const [people, setPeople] = useState<Invitee[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    loadInvitees({ tableId })
      .then((result) => {
        if (stale) return;
        if (result.ok) setPeople(result.data.items);
        setError(result.ok ? null : result.error);
      })
      .catch(() => !stale && setError("Couldn't reach Famora. Check your connection and try again."));
    return () => {
      stale = true;
    };
  }, [open, tableId, stateVersion]);

  const invite = async (person: Invitee) => {
    if (await act(() => inviteToTable({ tableId, memberIds: [person.memberId] })))
      setPeople((all) => all?.map((other) => (other === person ? { ...other, state: "INVITED" } : other)) ?? null);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Invite family")}</DialogTitle>
          <DialogDescription>{t("They get a notification with a link to this table.")}</DialogDescription>
        </DialogHeader>
        {error ? <p role="alert" className="text-sm text-destructive">{t(error)}</p> : null}
        {!people && !error ? <p role="status" className="py-6 text-center text-sm text-muted-foreground">{t("Loading…")}</p> : null}
        {people && !people.length ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("Nobody else in your family can play yet.")}</p>
        ) : null}
        <ul className="divide-y divide-border">
          {people?.map((person) => (
            <li key={person.memberId} className="flex items-center gap-3 py-2">
              <PlayerAvatar token="star-teal" avatar={person.avatar as AvatarConfig | null} imageUrl={person.imageUrl} name={person.name} size={40} />
              <span className="min-w-0 flex-1 truncate text-[15px]">{person.name}</span>
              {person.state === "FREE" ? (
                <Button
                  variant="outline"
                  className="h-12 rounded-xl"
                  disabled={busy}
                  aria-label={t("Invite {name}", { name: person.name })}
                  onClick={() => void invite(person)}
                >
                  <UserPlus aria-hidden /> {t("Invite")}
                </Button>
              ) : (
                <span className="flex h-12 items-center gap-1.5 text-sm text-muted-foreground">
                  <Check className="size-4" aria-hidden /> {person.state === "SEATED" ? t("At the table") : t("Invited")}
                </span>
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
