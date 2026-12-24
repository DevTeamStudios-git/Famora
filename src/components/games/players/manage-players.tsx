"use client";

// The host's own list of players: who is behind each name, taking someone out
// of the game, and blocking them from every game this host opens.

import { useCallback, useEffect, useState } from "react";
import { Ban, Eye, EyeOff, UserMinus, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { BlockedPlayer } from "@/lib/games/table";
import { useT } from "@/lib/i18n/client";
import { listBlockedPlayers, unblockPlayer } from "@/server/actions/game-players";

const OFFLINE = "Couldn't reach Famora. Check your connection and try again.";
const ROW = "flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 py-1.5";

export type ManagedPlayer = { id: string; name: string; realName: string };

/** Everyone this host keeps out, with a way back in. */
function BlockedList({ reloadKey = 0 }: { reloadKey?: number }) {
  const t = useT();
  const [people, setPeople] = useState<BlockedPlayer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const show = useCallback(async (request: ReturnType<typeof listBlockedPlayers>) => {
    try {
      const result = await request;
      if (result.ok) setPeople(result.data.items);
      setError(result.ok ? null : result.error);
    } catch {
      setError(OFFLINE);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it only sets state once the server has answered
    void show(listBlockedPlayers());
  }, [show, reloadKey]);

  if (error) return <p role="alert" className="text-sm text-destructive">{t(error)}</p>;
  if (!people) return <p role="status" className="text-sm text-muted-foreground">{t("Loading…")}</p>;
  if (!people.length) return <p className="text-sm text-muted-foreground">{t("You haven't blocked anyone.")}</p>;
  return (
    <ul className="divide-y divide-border">
      {people.map((person) => (
        <li key={person.memberId} className={ROW}>
          <span className="min-w-0 flex-1 truncate text-[15px]">{person.name}</span>
          <Button
            variant="outline"
            className="h-12 rounded-xl"
            disabled={busy}
            aria-label={t("Unblock {name}", { name: person.name })}
            onClick={async () => {
              setBusy(true);
              await show(unblockPlayer({ memberId: person.memberId }));
              setBusy(false);
            }}
          >
            {t("Unblock")}
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function BlockedPlayersButton() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" className="h-12 rounded-xl px-5" onClick={() => setOpen(true)}>
        <Ban aria-hidden /> {t("Blocked players")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Blocked players")}</DialogTitle>
            <DialogDescription>{t("They can't join or watch the games you host.")}</DialogDescription>
          </DialogHeader>
          <BlockedList />
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ManagePlayers({
  players,
  removed = [],
  over = false,
  busy,
  small = false,
  warning,
  onRemove,
  onRestore,
}: {
  players: ManagedPlayer[];
  /** People taken out who may be let back in. */
  removed?: { id: string; name: string }[];
  /** The game has ended: there is nothing left to be taken out of. */
  over?: boolean;
  busy: boolean;
  /** Matches a row of small buttons. */
  small?: boolean;
  /** What taking someone out does to a running game. */
  warning?: string;
  /** Resolves to whether it worked. */
  onRemove: (id: string, block: boolean) => Promise<boolean>;
  onRestore?: (id: string) => Promise<boolean>;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [asking, setAsking] = useState<{ id: string; block: boolean } | null>(null);
  const [blocks, setBlocks] = useState(0);
  const hidden = players.some((player) => player.realName !== player.name);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={small ? "sm" : undefined}
        className={small ? undefined : "h-12 rounded-xl"}
        onClick={() => {
          // Closed again by default: the host's screen is often shared.
          setRevealed(false);
          setAsking(null);
          setOpen(true);
        }}
      >
        <Users aria-hidden /> {t("Manage players")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Manage players")}</DialogTitle>
            <DialogDescription>{t("Only you see this list.")}</DialogDescription>
          </DialogHeader>
          {hidden ? (
            <Button variant="outline" className="h-12 rounded-xl" aria-pressed={revealed} onClick={() => setRevealed(!revealed)}>
              {revealed ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
              {revealed ? t("Hide real names") : t("Show real names")}
            </Button>
          ) : null}
          {players.length ? (
            <ul className="divide-y divide-border">
              {players.map((player) => (
                <li key={player.id} className={ROW}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{player.name}</span>
                    {revealed && player.realName !== player.name ? (
                      <span className="block truncate text-[13px] text-muted-foreground">{player.realName}</span>
                    ) : null}
                  </span>
                  {asking?.id === player.id ? (
                    <div role="group" className="w-full space-y-2 pb-2">
                      <p role="alert" className="text-sm">
                        {asking.block
                          ? t("Block {name}? They leave this game and can't join or watch any game you host.", { name: player.name })
                          : t("Take {name} out of this game?", { name: player.name })}
                        {warning ? ` ${warning}` : null}
                      </p>
                      <div className="flex gap-2">
                        <Button variant="outline" className="h-12 flex-1 rounded-xl" onClick={() => setAsking(null)}>
                          {t("Cancel")}
                        </Button>
                        <Button
                          variant="destructive"
                          className="h-12 flex-1 rounded-xl"
                          disabled={busy}
                          onClick={async () => {
                            if (!(await onRemove(asking.id, asking.block))) return;
                            setAsking(null);
                            if (asking.block) setBlocks((count) => count + 1);
                          }}
                        >
                          {asking.block ? t("Block") : t("Take out")}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <span className="flex gap-1">
                      {over ? null : (
                        <Button
                          variant="ghost"
                          className="h-12 rounded-xl"
                          aria-label={t("Take {name} out", { name: player.name })}
                          onClick={() => setAsking({ id: player.id, block: false })}
                        >
                          <UserMinus aria-hidden /> {t("Take out")}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        className="h-12 rounded-xl"
                        aria-label={t("Block {name}", { name: player.name })}
                        onClick={() => setAsking({ id: player.id, block: true })}
                      >
                        <Ban aria-hidden /> {t("Block")}
                      </Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t("Nobody else is in this game yet.")}</p>
          )}
          {removed.length && onRestore && !over ? (
            <section className="space-y-1" aria-labelledby="taken-out">
              <h3 id="taken-out" className="text-sm font-semibold">{t("Taken out of this game")}</h3>
              <ul className="divide-y divide-border">
                {removed.map((person) => (
                  <li key={person.id} className={ROW}>
                    <span className="min-w-0 flex-1 truncate text-[15px]">{person.name}</span>
                    <Button
                      variant="outline"
                      className="h-12 rounded-xl"
                      disabled={busy}
                      aria-label={t("Let {name} back in", { name: person.name })}
                      onClick={() => void onRestore(person.id)}
                    >
                      {t("Let back in")}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <section className="space-y-1" aria-labelledby="blocked">
            <h3 id="blocked" className="text-sm font-semibold">{t("Blocked players")}</h3>
            <BlockedList reloadKey={blocks} />
          </section>
        </DialogContent>
      </Dialog>
    </>
  );
}
