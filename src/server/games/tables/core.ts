import "server-only";

// The steps every table game shares: opening a table, seating people, saving
// what an engine decided, and settling a deadline that has passed.

import { Prisma } from "@/generated/prisma/client";
import { hasPermission } from "@/lib/authorization/authorization";
import { visibleMemberFilter } from "@/lib/authorization/roles";
import { generateJoinCode } from "@/lib/games/codes";
import { AWAY_AFTER_MS, HEARTBEAT_MS, freeSeat, hostIsGone, nextHost, tKey, type TableGame, type TableView } from "@/lib/games/table";
import { randomAvatar } from "@/lib/games/avatar";
import { drawGameName } from "@/lib/games/names";
import { secureRandomInt, secureRandomSource } from "@/lib/games/random";
import { GAME_NAMES } from "@/lib/games/game-catalog";
import { getT } from "@/lib/i18n/server";
import { NOTIFICATION_TYPES } from "@/lib/realtime/registry";
import {
  GAME_OFF,
  GameError,
  canModerateGames,
  isGameEnabled,
  isUniqueViolation,
  runGameAction,
  type GameAccess,
  type GameResult,
} from "@/server/games/access";
import { dbNow, type Tx } from "@/server/games/db";
import { engineFor, type EngineContext, type Step } from "@/server/games/tables/engine";
import { loadState, loadTable, lockTable, publishTable, saveState, seated, type LoadedTable } from "@/server/games/tables/store";
import { isBlockedBy } from "@/server/games/host-blocks";
import { BLOCKED, chosenName } from "@/server/games/players";
import { buildTableView, isInvited, keptOut, roleAt, type TableViewer } from "@/server/games/tables/views";
import { notifyStep, readTableNotifications, tableLink } from "@/server/games/tables/notify";
import { notifyFamily } from "@/server/notifications";

export const TABLE_NOT_FOUND = tKey("This table could not be found.");
export const MOVED_ON = tKey("The game moved on. Your screen has been refreshed.");
const TAKEN_OFF = tKey("The host took you off this table. Ask for a new invitation.");
const MAX_OPEN_TABLES = 10;

/**
 * Like runGameAction, but unexpected errors are logged by name and code only:
 * a database error can quote what was being saved, and that may be a hand.
 */
export function runTableAction<T>(body: () => Promise<T>, fallback?: string): Promise<GameResult<T>> {
  return runGameAction(body, fallback, (error) => {
    const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown };
    console.error("[famora-tables]", String(name ?? "Error"), String(code ?? ""));
  });
}

export function viewerOf(access: GameAccess): TableViewer {
  return {
    memberId: access.memberId,
    canRead: hasPermission(access.membership, "games.read"),
    canPlay: hasPermission(access.membership, "games.play"),
    canHost: hasPermission(access.membership, "games.host"),
    canModerate: canModerateGames(access),
  };
}

export function contextAt(now: Date): EngineContext {
  return { now, randomInt: secureRandomInt };
}

/** The caller's family's table, once its game's own switch has been checked. */
export async function requireTable(tx: Tx, access: GameAccess, tableId: string): Promise<LoadedTable> {
  const table = await loadTable(tx, access.familyId, tableId);
  if (!table) throw new GameError(TABLE_NOT_FOUND, undefined, "NOT_FOUND");
  if (!(await isGameEnabled(access, table.game))) throw new GameError(GAME_OFF);
  return table;
}

/** Checks the family before locking, so other families' rows are never locked. */
export async function lockedTable(tx: Tx, access: GameAccess, tableId: string): Promise<LoadedTable> {
  await requireTable(tx, access, tableId);
  await lockTable(tx, tableId);
  return requireTable(tx, access, tableId);
}

export async function viewTable(tx: Tx, access: GameAccess, tableId: string, now: Date): Promise<TableView> {
  const table = await requireTable(tx, access, tableId);
  const viewer = viewerOf(access);
  const role = roleAt(table, viewer);
  const started = table.status === "ACTIVE" || table.status === "FINISHED";
  // Nobody else's request even loads the hidden state.
  const state = started && (role === "PLAYER" || role === "SPECTATOR") ? await loadState(tx, tableId) : null;
  const view = buildTableView({ table, state, engine: state === null ? null : engineFor(table.game), viewer, now });
  if (!view) refuseKeptOut(table, access.memberId);
  if (!view) throw new GameError(tKey("This table isn't open to spectators."), undefined, "STARTED");
  return view;
}

function refuseKeptOut(table: LoadedTable, memberId: string) {
  const why = keptOut(table, memberId);
  if (why) throw new GameError(why === "BLOCKED" ? BLOCKED : TAKEN_OFF, undefined, why);
}

/** Saves a change to the table itself and tells everyone to look again. */
export async function updateTable(tx: Tx, table: LoadedTable, data: Prisma.GameTableUncheckedUpdateInput) {
  const stateVersion = table.stateVersion + 1;
  await tx.gameTable.update({ where: { id: table.id }, data: { ...data, stateVersion }, select: { id: true } });
  await publishTable(tx, table.id, stateVersion);
}

/** Saves what an engine decided: state, public log, scores and any result. */
export async function saveStep(
  tx: Tx,
  table: LoadedTable,
  step: Step<unknown>,
  now: Date,
  move?: { seat: number; moveId?: string },
): Promise<void> {
  const version = table.stateVersion + 1;
  // Every step leaves a trace, so a repeated moveId is always recognised.
  const log = step.log.length ? step.log : [{ type: "MOVE", seat: move?.seat ?? null, payload: {} }];
  await saveState(tx, table.id, step.state);
  await tx.gameMove.createMany({
    data: log.map((entry, index) => ({
      tableId: table.id,
      sequence: table.moveCount + index + 1,
      version,
      seat: entry.seat,
      moveId: index === 0 ? (move?.moveId ?? null) : null,
      type: entry.type,
      payload: entry.payload as Prisma.InputJsonObject,
    })),
  });
  for (const seat of table.seats) {
    if (seat.seat === null) continue;
    const score = step.scores?.[seat.seat];
    const won = step.result?.winners.includes(seat.seat);
    const outcome = !step.result
      ? undefined
      : won
        ? "WIN"
        : step.result.winners.length || seat.status !== "SEATED"
          ? "LOSS"
          : "DRAW";
    if (score !== undefined || outcome)
      await tx.gameSeat.update({ where: { id: seat.id }, data: { score, outcome }, select: { id: true } });
  }
  await updateTable(tx, table, {
    moveCount: table.moveCount + log.length,
    turnSeats: step.result ? [] : step.turnSeats,
    deadlineAt: step.result ? null : step.deadlineAt,
    ...(step.result ? { status: "FINISHED", finishedAt: now, result: step.result } : {}),
  });
  await notifyStep(tx, table, step, now, move?.seat ?? null);
}

export function isOverdue(table: Pick<LoadedTable, "status" | "deadlineAt">, now: Date): boolean {
  return table.status === "ACTIVE" && table.deadlineAt !== null && table.deadlineAt <= now;
}

/** Applies a passed deadline. Call with the table locked; true if it did. */
export async function settle(tx: Tx, table: LoadedTable, now: Date): Promise<boolean> {
  if (!isOverdue(table, now)) return false;
  const state = await loadState(tx, table.id);
  await saveStep(tx, table, engineFor(table.game).timeout(state, contextAt(now)), now);
  return true;
}

function hostMissing(table: LoadedTable, now: Date): boolean {
  return table.status === "LOBBY" && hostIsGone(seated(table), table.hostMemberId, now);
}

/** Heartbeat and catch-up: anyone's visit settles what time has decided. */
export async function syncTableIn(tx: Tx, access: GameAccess, tableId: string): Promise<TableView> {
  let table = await requireTable(tx, access, tableId);
  let now = await dbNow(tx);
  const me = seated(table).find((seat) => seat.memberId === access.memberId);
  if (!roleAt(table, viewerOf(access))) return viewTable(tx, access, tableId, now);

  if (me && now.getTime() - me.lastSeenAt.getTime() > HEARTBEAT_MS) {
    await tx.gameSeat.update({ where: { id: me.id }, data: { lastSeenAt: now }, select: { id: true } });
    // Back after a while: the others see it at once.
    if (now.getTime() - me.lastSeenAt.getTime() > AWAY_AFTER_MS) {
      await publishTable(tx, table.id, table.stateVersion);
      await readTableNotifications(tx, access, table.id, now);
    }
  }
  if (isOverdue(table, now) || (me && hostMissing(table, now))) {
    table = await lockedTable(tx, access, tableId);
    now = await dbNow(tx);
    if (!(await settle(tx, table, now)) && me && hostMissing(table, now)) {
      const host = nextHost(seated(table), table.hostMemberId, now);
      if (host && host !== table.hostMemberId) await updateTable(tx, table, { hostMemberId: host });
    }
  }
  return viewTable(tx, access, tableId, now);
}

/** Family members who can be asked to play, as far as the caller may see. */
export async function playersFor(tx: Pick<Tx, "familyMember">, access: GameAccess, options: { hidden?: boolean } = {}) {
  const members = await tx.familyMember.findMany({
    where: {
      familyId: access.familyId,
      status: "ACTIVE",
      id: { not: access.memberId },
      ...(options.hidden ? {} : visibleMemberFilter(access.internalRole)),
    },
    select: {
      id: true,
      internalRole: true,
      grants: { select: { permission: true, granted: true } },
      user: { select: { displayName: true, avatarUrl: true } },
      playerAvatar: { select: { config: true } },
    },
  });
  return members.filter((member) =>
    hasPermission(
      {
        internalRole: member.internalRole,
        grants: Object.fromEntries(member.grants.map((grant) => [grant.permission, grant.granted])),
        membershipActive: true,
      },
      "games.play",
    ),
  );
}

/** Asks people to the table. Anyone already asked or seated is left alone. */
export async function inviteTo(tx: Tx, access: GameAccess, table: LoadedTable, memberIds: string[]): Promise<number> {
  const fresh = memberIds.filter(
    (id) => !isBlockedBy(table.host, id) && !isInvited(table, id) && !seated(table).some((seat) => seat.memberId === id),
  );
  if (!fresh.length) return 0;
  for (const memberId of fresh)
    await tx.gameInvitation.upsert({
      where: { tableId_memberId: { tableId: table.id, memberId } },
      create: { tableId: table.id, memberId, invitedByMemberId: access.memberId },
      update: { status: "PENDING", invitedByMemberId: access.memberId, answeredAt: null },
      select: { id: true },
    });
  // The host's own name: a made-up one would leave people guessing who asks.
  const me = seated(table).find((seat) => seat.memberId === access.memberId);
  const t = await getT();
  await notifyFamily(tx, {
    familyId: access.familyId,
    actorUserId: access.user.id,
    memberIds: fresh,
    category: "games",
    type: NOTIFICATION_TYPES.GAME_SESSION_INVITATION,
    title: t("{name} invites you to play {game}", { name: me?.member.user.displayName ?? "", game: t(GAME_NAMES[table.game]) }),
    link: tableLink(table.id),
  });
  return fresh.length;
}

/** The names in use at the table, except one player's own. */
function otherNames(table: LoadedTable, memberId: string): string[] {
  return seated(table).filter((seat) => seat.memberId !== memberId).map((seat) => seat.displayName);
}

/**
 * How players look at the table. A made-up or chosen name comes with a random
 * character and no photo, since the usual ones would give the player away.
 */
export async function identitiesFor(
  tx: Tx,
  familyId: string,
  /** The name each member goes by, or null for their family name. */
  names: ReadonlyMap<string, string | null>,
) {
  const members = await tx.familyMember.findMany({
    where: { id: { in: [...names.keys()] }, familyId, status: "ACTIVE" },
    select: { id: true, user: { select: { displayName: true, avatarUrl: true } }, playerAvatar: { select: { config: true } } },
  });
  return new Map(
    members.map((member) => {
      const name = names.get(member.id);
      const config = name ? randomAvatar(secureRandomSource()) : member.playerAvatar?.config;
      return [
        member.id,
        {
          displayName: (name || member.user.displayName).slice(0, 120),
          disguised: !!name,
          avatarPath: name ? null : member.user.avatarUrl,
          avatarConfig: config ? (config as Prisma.InputJsonObject) : Prisma.DbNull,
        },
      ];
    }),
  );
}

/** Gives everyone at the table a made-up name, or their family name back. */
export async function renameEveryone(tx: Tx, table: LoadedTable, random: boolean): Promise<void> {
  const names = new Map<string, string | null>();
  const used: string[] = [];
  for (const seat of seated(table)) {
    if (random) used.push(drawGameName(used, secureRandomSource()));
    names.set(seat.memberId, random ? used[used.length - 1] : null);
  }
  const looks = await identitiesFor(tx, table.familyId, names);
  for (const seat of seated(table)) {
    const data = looks.get(seat.memberId);
    if (data) await tx.gameSeat.update({ where: { id: seat.id }, data, select: { id: true } });
  }
}

/** The caller plays under another name, or their own again. Lobby only. */
export async function renameSeat(tx: Tx, access: GameAccess, table: LoadedTable, wanted: string | null): Promise<void> {
  const name = await chosenName(tx, access, wanted, otherNames(table, access.memberId));
  const look = (await identitiesFor(tx, access.familyId, new Map([[access.memberId, name]]))).get(access.memberId);
  await tx.gameSeat.update({
    where: { tableId_memberId: { tableId: table.id, memberId: access.memberId } },
    data: look ?? {},
    select: { id: true },
  });
}

/** Gives the caller the lowest free seat. Call with the table locked. */
export async function takeSeat(
  tx: Tx,
  access: GameAccess,
  table: LoadedTable,
  now: Date,
  /** The name they chose, if any. */
  wanted: string | null = null,
): Promise<void> {
  if (seated(table).some((seat) => seat.memberId === access.memberId)) return;
  if (table.status === "ACTIVE") throw new GameError(tKey("This game has already started."), undefined, "STARTED");
  if (table.status !== "LOBBY") throw new GameError(tKey("This game is over."), undefined, "FINISHED");
  refuseKeptOut(table, access.memberId);
  const seat = freeSeat(seated(table), table.maxSeats);
  if (seat === null) throw new GameError(tKey("This table is full."), undefined, "FULL");

  const others = otherNames(table, access.memberId);
  const name = table.randomNames
    ? drawGameName(others, secureRandomSource())
    : await chosenName(tx, access, wanted, others);
  const look = (await identitiesFor(tx, access.familyId, new Map([[access.memberId, name]]))).get(access.memberId);
  if (!look) throw new GameError("Your family membership is not active.");
  const data = { ...look, seat, status: "SEATED" as const, ready: false, joinedAt: now, lastSeenAt: now };
  await tx.gameSeat.upsert({
    where: { tableId_memberId: { tableId: table.id, memberId: access.memberId } },
    create: { tableId: table.id, memberId: access.memberId, ...data },
    update: data,
    select: { id: true },
  });
  await tx.gameInvitation.updateMany({
    where: { tableId: table.id, memberId: access.memberId },
    data: { status: "ACCEPTED", answeredAt: now },
  });
  await readTableNotifications(tx, access, table.id, now);
  await updateTable(tx, table, table.hostMemberId ? {} : { hostMemberId: access.memberId });
}

/** Ends a table without a winner and throws its hidden cards away. */
export async function cancelTable(tx: Tx, table: LoadedTable, now: Date): Promise<void> {
  await tx.gameState.deleteMany({ where: { tableId: table.id } });
  await updateTable(tx, table, {
    status: "CANCELLED",
    finishedAt: now,
    turnSeats: [],
    deadlineAt: null,
    rematchOfId: null,
  });
}

async function newCode(tx: Tx): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateJoinCode();
    // A quiz and a table never share a code, so one box can open either.
    const [table, quiz] = [
      await tx.gameTable.findUnique({ where: { code }, select: { id: true } }),
      await tx.quizSession.findUnique({ where: { code }, select: { id: true } }),
    ];
    if (!table && !quiz) return code;
  }
  throw new GameError(tKey("Couldn't open a table. Please try again."));
}

/** Opens a table with the caller as host in the first seat. */
export async function openTable(
  tx: Tx,
  access: GameAccess,
  input: {
    game: TableGame;
    maxSeats: number;
    allowSpectators: boolean;
    settings: Record<string, unknown>;
    randomNames?: boolean;
    rematchOfId?: string;
    /** The name the host plays under, if not their own. */
    name?: string | null;
  },
): Promise<LoadedTable> {
  const open = await tx.gameTable.count({
    where: { hostMemberId: access.memberId, status: { in: ["LOBBY", "ACTIVE"] } },
  });
  if (open >= MAX_OPEN_TABLES)
    throw new GameError(tKey("You already have many games open. Finish or close one first."));
  const { id } = await tx.gameTable.create({
    data: {
      familyId: access.familyId,
      hostMemberId: access.memberId,
      code: await newCode(tx),
      game: input.game,
      maxSeats: input.maxSeats,
      allowSpectators: input.allowSpectators,
      settings: input.settings as Prisma.InputJsonObject,
      randomNames: input.randomNames ?? false,
      rematchOfId: input.rematchOfId,
    },
    select: { id: true },
  });
  await takeSeat(tx, access, await requireTable(tx, access, id), await dbNow(tx), input.name);
  return requireTable(tx, access, id);
}

/** Runs again if two tables drew the same code at the same moment. */
export async function retryOnClash<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++)
    try {
      return await run();
    } catch (error) {
      if (attempt >= 2 || !isUniqueViolation(error)) throw error;
    }
}

