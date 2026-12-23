"use client";

import { useEffect, useState } from "react";
import { Check, Crown, Hourglass, Trophy, WifiOff, X } from "lucide-react";

import { PlayerAvatar } from "@/components/games/live/ui";
import type { AvatarConfig } from "@/lib/games/avatar";
import { AVATAR_COLORS, AVATAR_SHAPES } from "@/lib/games/names";
import { REACTIONS, REACTION_PAUSE_MS, REACTION_SHOWN_MS, reactionOf, type TableSeat } from "@/lib/games/table";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import type { TableControls } from "@/components/games/table/use-table";
import { reactAtTable } from "@/server/actions/game-tables";

/** A badge that differs from seat to seat, for players without a photo. */
export const seatToken = (seat: number) => `${AVATAR_SHAPES[seat % AVATAR_SHAPES.length]}-${AVATAR_COLORS[seat % AVATAR_COLORS.length]}`;

/** A player's last quick reaction, for a few seconds. */
export function ReactionBubble({ reaction, now }: { reaction: NonNullable<TableSeat["reaction"]>; now: () => number }) {
  const t = useT();
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const left = Date.parse(reaction.at) + REACTION_SHOWN_MS - now();
    const timer = window.setTimeout(() => setGone(true), Math.max(0, left));
    return () => window.clearTimeout(timer);
  }, [reaction.at, now]);
  const shown = reactionOf(reaction.key);
  if (gone || !shown) return null;
  return (
    <span role="img" aria-label={t(shown.label)} className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-lg leading-none">
      {shown.symbol}
    </span>
  );
}

function SeatStatus({ table, seat }: { table: TableControls; seat: TableSeat }) {
  const t = useT();
  const { view } = table;
  const line = (icon: React.ReactNode, text: string, tone = "text-muted-foreground") => (
    <span className={cn("flex items-center gap-1 text-[13px]", tone)}>
      {icon} {text}
    </span>
  );
  if (view.status === "FINISHED" && seat.outcome) {
    if (seat.outcome === "WIN") return line(<Trophy className="size-3.5" aria-hidden />, t("Winner"), "text-[var(--play-amber)]");
    return line(null, seat.left ? t("Left the game") : seat.outcome === "DRAW" ? t("Draw") : t("Finished"));
  }
  if (seat.left) return line(<X className="size-3.5" aria-hidden />, t("Left the game"));
  if (!seat.connected) return line(<WifiOff className="size-3.5" aria-hidden />, t("Away"));
  if (view.status === "ACTIVE")
    return view.turnSeats.includes(seat.seat)
      ? line(<Hourglass className="size-3.5" aria-hidden />, seat.isYou ? t("Your turn") : t("Playing now"), "text-[var(--play-teal)]")
      : line(null, t("Waiting"));
  return seat.ready
    ? line(<Check className="size-3.5" aria-hidden />, t("Ready"), "text-[var(--play-green)]")
    : line(<Hourglass className="size-3.5" aria-hidden />, t("Not ready yet"));
}

export function SeatList({ table, onRemove }: { table: TableControls; onRemove?: (seat: TableSeat) => void }) {
  const t = useT();
  const { view } = table;
  const empty = view.status === "LOBBY" ? view.maxSeats - view.seats.length : 0;
  return (
    <ul className="space-y-2" aria-label={t("Players")}>
      {view.seats.map((seat) => (
        <li
          key={seat.id}
          className={cn(
            "flex min-h-16 items-center gap-3 rounded-2xl border bg-card px-3 py-2",
            view.turnSeats.includes(seat.seat) ? "border-[var(--play-teal)] ring-1 ring-[var(--play-teal)]" : "border-border",
          )}
        >
          <PlayerAvatar token={seatToken(seat.seat)} avatar={seat.avatar as AvatarConfig | null} imageUrl={seat.imageUrl} name={seat.name} size={40} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-[15px] font-medium">{seat.name}</span>
              {seat.isYou ? <span className="shrink-0 text-[13px] text-muted-foreground">{t("(you)")}</span> : null}
              {seat.isHost && view.status === "LOBBY" ? (
                <Crown className="size-4 shrink-0 text-[var(--play-amber)]" aria-label={t("Table host")} />
              ) : null}
            </span>
            <SeatStatus table={table} seat={seat} />
          </span>
          {seat.reaction ? <ReactionBubble key={seat.reaction.at} reaction={seat.reaction} now={table.clock.now} /> : null}
          {onRemove && !seat.isYou ? (
            <button
              type="button"
              aria-label={t("Take {name} off the table", { name: seat.name })}
              onClick={() => onRemove(seat)}
              className="flex size-12 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-5" aria-hidden />
            </button>
          ) : null}
        </li>
      ))}
      {empty > 0 ? (
        <li className="flex min-h-16 items-center justify-center rounded-2xl border border-dashed border-border px-4 text-sm text-muted-foreground">
          {empty === 1 ? t("1 free seat") : t("{count} free seats", { count: empty })}
        </li>
      ) : null}
    </ul>
  );
}

export function ReactionBar({ table }: { table: TableControls }) {
  const t = useT();
  const [resting, setResting] = useState(false);
  useEffect(() => {
    if (!resting) return;
    const timer = window.setTimeout(() => setResting(false), REACTION_PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [resting]);
  return (
    <div role="group" aria-label={t("Quick reactions")} className="flex flex-wrap justify-center">
      {REACTIONS.map((reaction) => (
        <button
          key={reaction.key}
          type="button"
          title={t(reaction.label)}
          aria-label={t(reaction.label)}
          disabled={resting}
          onClick={() => {
            setResting(true);
            void table.act(() => reactAtTable({ tableId: table.view.tableId, reaction: reaction.key }));
          }}
          className="flex size-12 items-center justify-center rounded-xl text-2xl hover:bg-muted disabled:opacity-50"
        >
          <span aria-hidden>{reaction.symbol}</span>
        </button>
      ))}
    </div>
  );
}
