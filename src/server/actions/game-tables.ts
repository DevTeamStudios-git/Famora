"use server";

// Table games (Chess, UNO): lobby, moves, reactions, leaving and rematches.
// Every action resolves access, scopes the table to the caller's family, locks
// it, applies one change and answers with the caller's own view.

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma/client";
import { REACTION_PAUSE_MS, SEAT_LIMITS, isConnected, nextHost, startBlock, tKey, type Invitee, type TableView } from "@/lib/games/table";
import {
  answerSchema,
  createTableSchema,
  inviteSchema,
  joinTableSchema,
  moveSchema,
  reactSchema,
  readySchema,
  removeSeatSchema,
  tableIdSchema,
  tableSettingsSchema,
} from "@/lib/validation/game-tables";
import { GameError, NO_PERMISSION, canModerateGames, requireGameAccess, type GameAccess, type GameResult } from "@/server/games/access";
import { dbNow, type Tx } from "@/server/games/db";
import {
  MOVED_ON,
  cancelTable,
  contextAt,
  inviteTo,
  lockedTable,
  openTable,
  playersFor,
  renameEveryone,
  renameSeat,
  requireTable,
  retryOnClash,
  runTableAction,
  saveStep,
  settle,
  syncTableIn,
  takeSeat,
  updateTable,
  viewTable,
  viewerOf,
} from "@/server/games/tables/core";
import { blockPlayer } from "@/server/games/players";
import { engineFor } from "@/server/games/tables/engine";
import { loadState, publishTable, seated, type LoadedTable, type TakenSeat } from "@/server/games/tables/store";
import { listInvitees } from "@/server/queries/game-tables";

const NOT_SEATED = tKey("Take a seat at this table first.");
const HOST_ONLY = tKey("Only the host can change this table.");
const LOBBY_ONLY = tKey("This game has already started.");
const NOT_RUNNING = tKey("This game isn't running.");

type TableResult = Promise<GameResult<TableView>>;

function seatOf(table: LoadedTable, access: GameAccess): TakenSeat {
  const seat = seated(table).find((taken) => taken.memberId === access.memberId);
  if (!seat) throw new GameError(NOT_SEATED);
  return seat;
}

function requireLobbyHost(table: LoadedTable, access: GameAccess) {
  if (table.hostMemberId !== access.memberId) throw new GameError(HOST_ONLY);
  seatOf(table, access);
  if (table.status !== "LOBBY") throw new GameError(LOBBY_ONLY, undefined, "STARTED");
}

/** Lock, change, then answer with what the caller sees afterwards. */
function change(
  access: GameAccess,
  tableId: string,
  body: (tx: Tx, table: LoadedTable, now: Date) => Promise<void>,
): Promise<TableView> {
  return prisma.$transaction(async (tx) => {
    const table = await lockedTable(tx, access, tableId);
    const now = await dbNow(tx);
    await body(tx, table, now);
    return viewTable(tx, access, tableId, now);
  });
}

function seatCount(game: LoadedTable["game"], wanted: number | undefined, current: number): number {
  const { min, max } = SEAT_LIMITS[game];
  const count = wanted ?? current;
  if (count < min || count > max) throw new GameError(tKey("Choose a valid number of players."));
  return count;
}

// --- Lobby -----------------------------------------------------------------

export async function createTable(raw: unknown): Promise<GameResult<{ tableId: string }>> {
  return runTableAction(async () => {
    const input = createTableSchema.parse(raw);
    const access = await requireGameAccess("games.host", input.game);
    if (!viewerOf(access).canPlay) throw new GameError(NO_PERMISSION);
    const settings = engineFor(input.game).parseSettings(input.settings);
    const maxSeats = seatCount(input.game, input.maxSeats, SEAT_LIMITS[input.game].max);
    const table = await retryOnClash(() =>
      prisma.$transaction((tx) =>
        openTable(tx, access, { game: input.game, maxSeats, allowSpectators: input.allowSpectators, settings }),
      ),
    );
    revalidatePath("/games");
    return { tableId: table.id };
  }, tKey("Couldn't open a table. Please try again."));
}

/** Takes a seat, with an invitation or after entering the code. */
export async function joinTable(raw: unknown): TableResult {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.play", null);
    const { tableId, name } = joinTableSchema.parse(raw);
    const view = await change(access, tableId, (tx, table, now) => takeSeat(tx, access, table, now, name));
    revalidatePath("/games");
    return view;
  });
}

export async function answerInvitation(raw: unknown): Promise<GameResult<{ tableId: string }>> {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.play", null);
    const { tableId, accept } = answerSchema.parse(raw);
    await prisma.$transaction(async (tx) => {
      const table = await lockedTable(tx, access, tableId);
      const now = await dbNow(tx);
      if (accept) return takeSeat(tx, access, table, now);
      const declined = await tx.gameInvitation.updateMany({
        where: { tableId, memberId: access.memberId, status: "PENDING" },
        data: { status: "DECLINED", answeredAt: now },
      });
      if (declined.count) await publishTable(tx, tableId, table.stateVersion);
    });
    revalidatePath("/games");
    return { tableId };
  });
}

export async function inviteToTable(raw: unknown): TableResult {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.host", null);
    const { tableId, memberIds } = inviteSchema.parse(raw);
    return change(access, tableId, async (tx, table) => {
      requireLobbyHost(table, access);
      // Only people the caller can see and who may play; others are ignored.
      const allowed = await playersFor(tx, access);
      const wanted = allowed.filter((member) => memberIds.includes(member.id)).map((member) => member.id);
      if (await inviteTo(tx, access, table, wanted)) await publishTable(tx, tableId, table.stateVersion);
    });
  });
}

export async function setReady(raw: unknown): TableResult {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.play", null);
    const { tableId, ready } = readySchema.parse(raw);
    return change(access, tableId, async (tx, table) => {
      const seat = seatOf(table, access);
      if (table.status !== "LOBBY" || seat.ready === ready) return;
      await tx.gameSeat.update({ where: { id: seat.id }, data: { ready }, select: { id: true } });
      await updateTable(tx, table, {});
    });
  });
}

/** Another name for this game, or none for the family name. */
export async function setTableName(raw: unknown): TableResult {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.play", null);
    const { tableId, name } = joinTableSchema.parse(raw);
    return change(access, tableId, async (tx, table) => {
      seatOf(table, access);
      if (table.status !== "LOBBY") throw new GameError(tKey("Names are locked once the game starts."), undefined, "STARTED");
      if (table.randomNames) throw new GameError(tKey("The host turned on random names for this game."));
      await renameSeat(tx, access, table, name);
      await updateTable(tx, table, {});
    });
  });
}

export async function updateTableSettings(raw: unknown): TableResult {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.host", null);
    const input = tableSettingsSchema.parse(raw);
    return change(access, input.tableId, async (tx, table) => {
      requireLobbyHost(table, access);
      const players = seated(table);
      const maxSeats = seatCount(table.game, input.maxSeats, table.maxSeats);
      if (players.some((player) => player.seat >= maxSeats))
        throw new GameError(tKey("Someone already sits in that seat. Take them off the table first."));
      const settings = input.settings ? engineFor(table.game).parseSettings(input.settings) : null;
      // People said they were ready for the old rules.
      if (settings) await tx.gameSeat.updateMany({ where: { tableId: table.id }, data: { ready: false } });
      const randomNames = input.randomNames ?? table.randomNames;
      if (randomNames !== table.randomNames) await renameEveryone(tx, table, randomNames);
      await updateTable(tx, table, {
        maxSeats,
        randomNames,
        allowSpectators: input.allowSpectators ?? table.allowSpectators,
        ...(settings ? { settings: settings as object } : {}),
      });
    });
  });
}

/**
 * The host takes someone off the table, before or during the game, and may
 * keep them out of all their games from now on.
 */
export async function removeFromTable(raw: unknown): TableResult {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.host", null);
    const { tableId, seatId, block } = removeSeatSchema.parse(raw);
    return change(access, tableId, async (tx, table, now) => {
      if (table.hostMemberId !== access.memberId) throw new GameError(HOST_ONLY);
      seatOf(table, access);
      const seat = seated(table).find((taken) => taken.id === seatId);
      if (!seat || seat.memberId === access.memberId) return;
      // After the game there is nothing to leave, but blocking still works.
      if (block) await blockPlayer(tx, access, seat.memberId);
      if (table.status === "ACTIVE") return removeWhilePlaying(tx, table, access, seat, now);
      if (table.status !== "LOBBY") return;
      await tx.gameSeat.update({
        where: { id: seat.id },
        data: { status: "REMOVED", seat: null, ready: false },
        select: { id: true },
      });
      await updateTable(tx, table, {});
    });
  });
}

async function removeWhilePlaying(tx: Tx, before: LoadedTable, access: GameAccess, seat: TakenSeat, now: Date) {
  let table = before;
  if (await settle(tx, table, now)) {
    table = await requireTable(tx, access, table.id);
    if (table.status !== "ACTIVE") return;
  }
  const engine = engineFor(table.game);
  const state = await loadState(tx, table.id);
  const step = engine.leave(state, seat.seat, contextAt(now));
  await tx.gameSeat.update({ where: { id: seat.id }, data: { status: "REMOVED" }, select: { id: true } });
  // Nobody wins by throwing the others out. Someone who stopped playing is
  // another matter: that game was theirs to lose.
  if (step.result && !engine.mayRemove?.(state, seat.seat)) return cancelTable(tx, table, now);
  const seats = table.seats.map((other) => (other.id === seat.id ? { ...other, status: "REMOVED" as const } : other));
  await saveStep(tx, { ...table, seats }, step, now, { seat: seat.seat });
}

export async function startTable(raw: unknown): TableResult {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.host", null);
    const { tableId } = tableIdSchema.parse(raw);
    return change(access, tableId, async (tx, table, now) => {
      // A double tap on Start.
      if (table.status === "ACTIVE" && table.hostMemberId === access.memberId) return;
      requireLobbyHost(table, access);
      const players = seated(table);
      const block = startBlock(table.game, players, table.hostMemberId);
      if (block)
        throw new GameError(
          block === "NEED_PLAYERS" ? tKey("Not enough players yet.") : tKey("Not everyone is ready yet."),
        );
      const engine = engineFor(table.game);
      const step = engine.start(
        players.map((player) => player.seat),
        engine.parseSettings(table.settings),
        contextAt(now),
        seatOf(table, access).seat,
      );
      await tx.gameTable.update({ where: { id: tableId }, data: { status: "ACTIVE", startedAt: now }, select: { id: true } });
      await saveStep(tx, table, step, now);
    });
  });
}

// --- Playing ---------------------------------------------------------------

/** Heartbeat and refresh: also applies a clock that ran out. */
export async function syncTable(raw: unknown): TableResult {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.read", null);
    const { tableId } = tableIdSchema.parse(raw);
    return prisma.$transaction((tx) => syncTableIn(tx, access, tableId));
  }, tKey("Couldn't refresh the game."));
}

export async function makeMove(raw: unknown): TableResult {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.play", null);
    const input = moveSchema.parse(raw);
    const view = await prisma.$transaction(async (tx) => {
      const table = await lockedTable(tx, access, input.tableId);
      const now = await dbNow(tx);
      const seat = seatOf(table, access);
      // The same move sent twice, for example after a lost answer.
      const done = await tx.gameMove.findUnique({
        where: { tableId_moveId: { tableId: table.id, moveId: input.moveId } },
        select: { seat: true },
      });
      if (done?.seat === seat.seat) return viewTable(tx, access, table.id, now);
      if (table.status !== "ACTIVE") throw new GameError(NOT_RUNNING, undefined, "FINISHED");
      if (done || table.stateVersion !== input.expectedVersion) return null;
      // Too late: keep what the clock decided instead of undoing it.
      if (await settle(tx, table, now)) return null;
      const engine = engineFor(table.game);
      const wanted = engine.parseMove(input.move);
      if (!table.turnSeats.includes(seat.seat) && !engine.outOfTurn?.(wanted))
        throw new GameError(tKey("It isn't your turn."));
      const state = await loadState(tx, table.id);
      const step = engine.move(state, seat.seat, wanted, contextAt(now));
      await saveStep(tx, table, step, now, { seat: seat.seat, moveId: input.moveId });
      return viewTable(tx, access, table.id, now);
    });
    if (!view) throw new GameError(MOVED_ON, undefined, "STALE");
    return view;
  });
}

/**
 * The host moves on when the player to move is away and no timer runs. When
 * the host is the one who is away, any other player may do it.
 */
export async function skipAwayPlayer(raw: unknown): TableResult {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.play", null);
    const { tableId } = tableIdSchema.parse(raw);
    return change(access, tableId, async (tx, table, now) => {
      if (table.status !== "ACTIVE") throw new GameError(NOT_RUNNING, undefined, "FINISHED");
      seatOf(table, access);
      const engine = engineFor(table.game);
      const state = await loadState(tx, tableId);
      const player = seated(table).find((seat) => seat.seat === table.turnSeats[0]);
      if (table.hostMemberId !== access.memberId && player?.memberId !== table.hostMemberId) throw new GameError(HOST_ONLY);
      if (!engine.hostMaySkip?.(state) || table.deadlineAt || !player || isConnected(player.lastSeenAt, now))
        throw new GameError(tKey("Only a player who is away can be skipped."));
      await saveStep(tx, table, engine.timeout(state, contextAt(now)), now);
    });
  });
}

export async function reactAtTable(raw: unknown): TableResult {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.play", null);
    const { tableId, reaction } = reactSchema.parse(raw);
    return change(access, tableId, async (tx, table, now) => {
      const seat = seatOf(table, access);
      if (seat.lastReactionAt && now.getTime() - seat.lastReactionAt.getTime() < REACTION_PAUSE_MS) return;
      await tx.gameSeat.update({
        where: { id: seat.id },
        data: { lastReaction: reaction, lastReactionAt: now },
        select: { id: true },
      });
      // Not a change to the game, so nobody's move becomes out of date.
      await publishTable(tx, tableId, table.stateVersion);
    });
  });
}

// --- Leaving, closing, playing again ---------------------------------------

/** Gives up but stays at the table to see how it ends. */
export async function resignTable(raw: unknown): TableResult {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.play", null);
    const { tableId } = tableIdSchema.parse(raw);
    return change(access, tableId, async (tx, table, now) => {
      const seat = seatOf(table, access);
      if (table.status !== "ACTIVE") throw new GameError(NOT_RUNNING, undefined, "FINISHED");
      const step = engineFor(table.game).leave(await loadState(tx, tableId), seat.seat, contextAt(now));
      await saveStep(tx, table, step, now, { seat: seat.seat });
    });
  });
}

/** Gets up from the table. In a running game this also gives up. */
export async function leaveTable(raw: unknown): Promise<GameResult<{ tableId: string }>> {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.read", null);
    const { tableId } = tableIdSchema.parse(raw);
    await prisma.$transaction(async (tx) => {
      const table = await lockedTable(tx, access, tableId);
      const now = await dbNow(tx);
      const players = seated(table);
      const seat = players.find((taken) => taken.memberId === access.memberId);
      if (!seat || (table.status !== "LOBBY" && table.status !== "ACTIVE")) return;
      const host =
        table.hostMemberId === access.memberId ? nextHost(players, access.memberId, now) : table.hostMemberId;

      if (table.status === "LOBBY") {
        await tx.gameSeat.update({
          where: { id: seat.id },
          data: { status: "LEFT", seat: null, ready: false },
          select: { id: true },
        });
        const empty = players.length === 1;
        await updateTable(tx, table, {
          hostMemberId: host,
          ...(empty ? { status: "CANCELLED", finishedAt: now, rematchOfId: null } : {}),
        });
        return;
      }
      const step = engineFor(table.game).leave(await loadState(tx, tableId), seat.seat, contextAt(now));
      await tx.gameSeat.update({ where: { id: seat.id }, data: { status: "LEFT" }, select: { id: true } });
      if (host !== table.hostMemberId)
        await tx.gameTable.update({ where: { id: tableId }, data: { hostMemberId: host }, select: { id: true } });
      const seats = table.seats.map((other) => (other.id === seat.id ? { ...other, status: "LEFT" as const } : other));
      await saveStep(tx, { ...table, seats }, step, now, { seat: seat.seat });
    });
    revalidatePath("/games");
    return { tableId };
  });
}

/** The host closes a lobby; a moderator can close any table that is stuck. */
export async function closeTable(raw: unknown): Promise<GameResult<{ tableId: string }>> {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.read", null);
    const { tableId } = tableIdSchema.parse(raw);
    await prisma.$transaction(async (tx) => {
      const table = await lockedTable(tx, access, tableId);
      if (table.status !== "LOBBY" && table.status !== "ACTIVE") return;
      const ownLobby = table.hostMemberId === access.memberId && table.status === "LOBBY";
      if (!ownLobby && !canModerateGames(access)) throw new GameError(HOST_ONLY);
      await cancelTable(tx, table, await dbNow(tx));
      if (!ownLobby)
        await tx.auditLog.create({
          data: {
            familyId: access.familyId,
            actorMemberId: access.memberId,
            actorRole: access.internalRole,
            action: "games.table.close",
            targetType: "game_table",
            targetId: tableId,
          },
        });
    });
    revalidatePath("/games");
    return { tableId };
  });
}

/** Same players, same options. Everyone who asks lands at the same table. */
export async function rematchTable(raw: unknown): Promise<GameResult<{ tableId: string }>> {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.play", null);
    const { tableId } = tableIdSchema.parse(raw);
    const next = await retryOnClash(() =>
      prisma.$transaction(async (tx) => {
        const table = await lockedTable(tx, access, tableId);
        if (table.status !== "FINISHED") throw new GameError(tKey("Finish this game first."));
        const me = table.seats.find((seat) => seat.memberId === access.memberId);
        const mine = me?.seat ?? null;
        if (mine === null) throw new GameError(NOT_SEATED);
        // A chosen name comes along, unless the new table hands out names.
        const name = me?.disguised && !table.randomNames ? me.displayName : null;
        if (table.rematch) {
          const open = await lockedTable(tx, access, table.rematch.id);
          if (open.status === "LOBBY") await takeSeat(tx, access, open, await dbNow(tx), name);
          return open.id;
        }
        if (!viewerOf(access).canHost) throw new GameError(NO_PERMISSION);
        const engine = engineFor(table.game);
        const settings = engine.rematch?.(await loadState(tx, table.id), mine) ?? table.settings;
        const created = await openTable(tx, access, {
          game: table.game,
          maxSeats: table.maxSeats,
          allowSpectators: table.allowSpectators,
          settings: engine.parseSettings(settings),
          randomNames: table.randomNames,
          rematchOfId: table.id,
          name,
        });
        // They just played together, so nobody new is revealed.
        const able = await playersFor(tx, access, { hidden: true });
        const others = seated(table).map((seat) => seat.memberId);
        await inviteTo(tx, access, created, able.map((member) => member.id).filter((id) => others.includes(id)));
        await publishTable(tx, table.id, table.stateVersion);
        return created.id;
      }),
    );
    revalidatePath("/games");
    return { tableId: next };
  });
}

/** The host's invite picker. */
export async function loadInvitees(raw: unknown): Promise<GameResult<{ items: Invitee[] }>> {
  return listInvitees(raw);
}
