"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Eye, Hourglass, Mail, Users } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { GAME_NAMES } from "@/lib/games/game-catalog";
import type { FinishedTable, HubInvitation, HubTable, TableGame } from "@/lib/games/table";
import { useLocale, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { answerInvitation, createTable } from "@/server/actions/game-tables";

export function TableList({ tables, watching = false }: { tables: HubTable[]; watching?: boolean }) {
  const t = useT();
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {tables.map((table) => {
        const state = table.yourTurn
          ? t("Your turn")
          : table.status === "LOBBY"
            ? t("Waiting room")
            : watching
              ? t("In progress")
              : t("Waiting for the others");
        const Icon = table.yourTurn ? Hourglass : watching ? Eye : Users;
        return (
          <li key={table.tableId}>
            <Link
              href={`/games/table/${table.tableId}`}
              // Opening a table marks you as present, so never do it ahead of time.
              prefetch={false}
              className={cn(
                "flex min-h-16 items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-[var(--play-teal)]",
                table.yourTurn ? "border-[var(--play-teal)]" : "border-border",
              )}
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--play-teal-soft)] text-[var(--play-teal)]">
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">
                  {t(GAME_NAMES[table.game])}
                  {table.others.length ? ` · ${table.others.join(", ")}` : ""}
                </span>
                <span className={cn("block text-[13px]", table.yourTurn ? "font-medium text-[var(--play-teal)]" : "text-muted-foreground")}>
                  {state}
                </span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function InvitationList({ invitations }: { invitations: HubInvitation[] }) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const answer = async (tableId: string, accept: boolean) => {
    setBusy(tableId);
    try {
      const result = await answerInvitation({ tableId, accept });
      if (!result.ok) toast.error(t(result.error));
      else if (accept) return router.push(`/games/table/${tableId}`);
      router.refresh();
    } catch {
      toast.error(t("Couldn't reach Famora. Check your connection and try again."));
    } finally {
      setBusy(null);
    }
  };
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {invitations.map((invitation) => {
        const game = t(GAME_NAMES[invitation.game]);
        return (
          <li key={invitation.tableId} className="space-y-3 rounded-2xl border border-border bg-card p-4">
            <p className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--play-coral-soft)] text-[var(--play-coral)]">
                <Mail className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium">
                  {invitation.from ? t("{name} invites you to play {game}", { name: invitation.from, game }) : game}
                </span>
                <span className="block text-[13px] text-muted-foreground">
                  {t("{count} of {max} seats taken", { count: invitation.players, max: invitation.maxSeats })}
                </span>
              </span>
            </p>
            <div className="flex gap-2">
              <Button className="h-12 flex-1 rounded-xl" disabled={busy !== null} onClick={() => void answer(invitation.tableId, true)}>
                {t("Accept")}
              </Button>
              <Button variant="outline" className="h-12 flex-1 rounded-xl" disabled={busy !== null} onClick={() => void answer(invitation.tableId, false)}>
                {t("Decline")}
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Finished games, to look at again move by move. */
export function FinishedList({ games }: { games: FinishedTable[] }) {
  const t = useT();
  const locale = useLocale();
  return (
    <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
      {games.map((game) => (
        <li key={game.tableId}>
          <Link href={`/games/table/${game.tableId}`} prefetch={false} className="flex min-h-16 items-center gap-3 px-4 py-2 hover:bg-muted">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium">{game.players.join(", ")}</span>
              <span className="block text-[13px] text-muted-foreground">
                {game.winners.length ? t("{name} won", { name: game.winners.join(", ") }) : t("It's a draw")}
              </span>
            </span>
            <time dateTime={game.finishedAt} className="shrink-0 text-[13px] text-muted-foreground" suppressHydrationWarning>
              {new Date(game.finishedAt).toLocaleDateString(locale, { day: "numeric", month: "short" })}
            </time>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Opens a table with the usual options; the host changes them in the lobby. */
export function NewTableButton({ game }: { game: TableGame }) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      const result = await createTable({ game });
      if (result.ok) return router.push(`/games/table/${result.data.tableId}`);
      toast.error(t(result.error));
    } catch {
      toast.error(t("Couldn't reach Famora. Check your connection and try again."));
    }
    setBusy(false);
  };
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void open()}
      className="inline-flex h-12 items-center gap-2 rounded-xl bg-[var(--pa)] px-5 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50 dark:text-[#141c29]"
    >
      {t("New game")} <ArrowRight className="size-4" aria-hidden />
    </button>
  );
}
