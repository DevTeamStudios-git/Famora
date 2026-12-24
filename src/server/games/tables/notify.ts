import "server-only";

// Notifications for people who are away from their table. They say whose turn
// it is or who won, and nothing about anyone's cards.

import { GAME_NAMES } from "@/lib/games/game-catalog";
import { isConnected } from "@/lib/games/table";
import { NOTIFICATION_TYPES } from "@/lib/realtime/registry";
import type { GameAccess } from "@/server/games/access";
import type { Tx } from "@/server/games/db";
import type { Step } from "@/server/games/tables/engine";
import { seated, type LoadedTable } from "@/server/games/tables/store";
import { notifyFamily, type NotificationText } from "@/server/notifications";

export const tableLink = (tableId: string) => `/games/table/${tableId}`;

/** Call with the table as it was before the step. */
export async function notifyStep(
  tx: Tx,
  table: LoadedTable,
  step: Pick<Step<unknown>, "turnSeats" | "result">,
  now: Date,
  actorSeat: number | null,
): Promise<void> {
  const players = seated(table);
  const told = players.filter(
    (player) =>
      player.seat !== actorSeat &&
      !isConnected(player.lastSeenAt, now) &&
      (step.result || (step.turnSeats.includes(player.seat) && !table.turnSeats.includes(player.seat))),
  );
  if (!told.length) return;
  const send = (memberIds: string[], type: string, text: NotificationText) =>
    notifyFamily(tx, {
      familyId: table.familyId,
      memberIds,
      category: "games",
      type,
      text,
      link: tableLink(table.id),
      // A long game leaves one line in the list, not one per turn.
      replaceUnread: true,
    });

  if (step.result) {
    const { winners } = step.result;
    const names = table.seats.filter((seat) => seat.seat !== null && winners.includes(seat.seat)).map((seat) => seat.displayName);
    await send(
      told.map((player) => player.memberId),
      NOTIFICATION_TYPES.GAME_RESULTS_READY,
      (t) => ({
        title: t("Your {game} game is over", { game: t(GAME_NAMES[table.game]) }),
        body: names.length ? t("{name} won", { name: names.join(", ") }) : t("It's a draw"),
      }),
    );
    return;
  }
  for (const player of told)
    await send(
      [player.memberId],
      NOTIFICATION_TYPES.GAME_YOUR_TURN,
      (t) => ({
        title: t("It's your turn in {game}", { game: t(GAME_NAMES[table.game]) }),
        body: players.filter((other) => other !== player).map((other) => other.displayName).join(", "),
      }),
    );
}

/** Opening the table answers whatever was said about it. */
export async function readTableNotifications(tx: Tx, access: GameAccess, tableId: string, now: Date): Promise<void> {
  await tx.notification.updateMany({
    where: { familyId: access.familyId, userId: access.user.id, link: tableLink(tableId), readAt: null },
    data: { readAt: now },
  });
}
