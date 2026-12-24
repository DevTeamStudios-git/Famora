import "server-only";

// Builds what one viewer sees of a table. Everything sent to a client about a
// table game passes through here, one field at a time.

import {
  REACTION_SHOWN_MS,
  isConnected,
  reactionOf,
  startBlock,
  type TableRole,
  type TableView,
} from "@/lib/games/table";
import { parseAvatar } from "@/lib/games/avatar";
import { isBlockedBy } from "@/server/games/host-blocks";
import type { GameEngine } from "@/server/games/tables/engine";
import { seated, type LoadedTable, type TakenSeat } from "@/server/games/tables/store";

export type TableViewer = {
  memberId: string;
  canRead: boolean;
  canPlay: boolean;
  canHost: boolean;
  canModerate: boolean;
};

/** How this member may look at the table, or null when they may not. */
export function roleAt(table: LoadedTable, viewer: TableViewer): TableRole | null {
  const mine = table.seats.find((seat) => seat.memberId === viewer.memberId);
  if (mine?.status === "SEATED") return "PLAYER";
  if (table.status !== "FINISHED" && keptOut(table, viewer.memberId)) return viewer.canModerate ? "MODERATOR" : null;
  if (table.status === "LOBBY" || table.status === "CANCELLED") {
    if (viewer.canPlay) return "VISITOR";
  } else if (viewer.canRead && (table.allowSpectators || (table.status === "FINISHED" && mine && mine.seat !== null)))
    return "SPECTATOR";
  return viewer.canModerate ? "MODERATOR" : null;
}

/** Whether the host blocked this member, or took them off this table for now. */
export function keptOut(table: LoadedTable, memberId: string): "BLOCKED" | "REMOVED" | null {
  if (isBlockedBy(table.host, memberId)) return "BLOCKED";
  const removed = table.seats.some((seat) => seat.memberId === memberId && seat.status === "REMOVED");
  return removed && !isInvited(table, memberId) ? "REMOVED" : null;
}

export function isInvited(table: LoadedTable, memberId: string): boolean {
  return table.invitations.some((invitation) => invitation.memberId === memberId && invitation.status === "PENDING");
}

function readResult(raw: unknown): TableView["result"] {
  const result = raw as { reason?: unknown; winners?: unknown } | null;
  if (!result || typeof result.reason !== "string" || !Array.isArray(result.winners)) return null;
  return { reason: result.reason, winners: result.winners.filter((seat): seat is number => typeof seat === "number") };
}

export function buildTableView(input: {
  table: LoadedTable;
  /** The full hidden state; only the engine's own view function reads it. */
  state: unknown;
  engine: GameEngine | null;
  viewer: TableViewer;
  now: Date;
}): TableView | null {
  const { table, viewer, now } = input;
  const role = roleAt(table, viewer);
  if (!role) return null;
  const players = seated(table);
  const me = players.find((seat) => seat.memberId === viewer.memberId) ?? null;
  const isHost = role === "PLAYER" && table.hostMemberId === viewer.memberId;
  const open = table.status === "LOBBY" || table.status === "ACTIVE";
  const showsBoard = role === "PLAYER" || role === "SPECTATOR";

  // Someone who walked out mid-game keeps their place in the results.
  const places = table.seats
    .filter((seat): seat is TakenSeat => seat.seat !== null)
    .sort((a, b) => a.seat - b.seat);

  return {
    tableId: table.id,
    game: table.game,
    status: table.status,
    stateVersion: table.stateVersion,
    serverNow: now.toISOString(),
    code: role === "PLAYER" && open ? table.code : null,
    role,
    seat: me?.seat ?? null,
    isHost,
    canHost: viewer.canHost,
    canClose: open && (viewer.canModerate || (isHost && table.status === "LOBBY")),
    invited: isInvited(table, viewer.memberId),
    maxSeats: table.maxSeats,
    allowSpectators: table.allowSpectators,
    randomNames: table.randomNames,
    settings: table.settings,
    seats: places.map((seat) => {
      const reaction = reactionOf(seat.lastReaction);
      const at = seat.lastReactionAt;
      return {
        id: seat.id,
        seat: seat.seat,
        name: seat.displayName,
        avatar: parseAvatar(seat.avatarConfig),
        imageUrl: seat.avatarPath,
        isYou: seat.memberId === viewer.memberId,
        isHost: seat.memberId === table.hostMemberId,
        ready: seat.ready || seat.memberId === table.hostMemberId,
        connected: seat.status === "SEATED" && isConnected(seat.lastSeenAt, now),
        left: seat.status !== "SEATED",
        score: seat.score,
        outcome: seat.outcome,
        reaction:
          reaction && at && now.getTime() - at.getTime() < REACTION_SHOWN_MS
            ? { key: reaction.key, at: at.toISOString() }
            : null,
      };
    }),
    identities: isHost ? places.map((seat) => ({ seatId: seat.id, memberName: seat.member.user.displayName })) : null,
    invitations: isHost
      ? table.invitations.flatMap((invitation) =>
          invitation.status === "ACCEPTED"
            ? []
            : [{ name: invitation.member.user.displayName, status: invitation.status }],
        )
      : [],
    startBlock: table.status === "LOBBY" ? startBlock(table.game, players, table.hostMemberId) : null,
    turnSeats: table.turnSeats,
    deadlineAt: table.deadlineAt?.toISOString() ?? null,
    board:
      showsBoard && input.engine && input.state !== null
        ? input.engine.view(input.state, role === "PLAYER" ? (me?.seat ?? null) : null, now)
        : null,
    result: readResult(table.result),
    rematchId: table.rematch && table.rematch.status !== "CANCELLED" ? table.rematch.id : null,
  };
}
