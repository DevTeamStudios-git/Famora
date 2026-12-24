import "server-only";

// Reads for the Playroom hub, the invite picker and the "enter a code" box.

import { prisma } from "@/lib/prisma/client";
import { hasPermission } from "@/lib/authorization/authorization";
import { parseAvatar } from "@/lib/games/avatar";
import { isValidJoinCode, normalizeJoinCode } from "@/lib/games/codes";
import { TERMINAL_STATES } from "@/lib/games/constants";
import { GAME_KEYS } from "@/lib/games/game-catalog";
import { sortForHub, tKey, type EnterTarget, type GameHome, type HubTable, type HubView, type Invitee, type TableGame } from "@/lib/games/table";
import { tableIdSchema } from "@/lib/validation/game-tables";
import { GameError, canModerateGames, isGameEnabled, requireGameAccess, type GameAccess, type GameResult } from "@/server/games/access";
import { TABLE_NOT_FOUND, playersFor, requireTable, runTableAction, syncTableIn } from "@/server/games/tables/core";
import { isBlockedBy } from "@/server/games/host-blocks";
import { engineFor, playableTableGames } from "@/server/games/tables/engine";
import { seated } from "@/server/games/tables/store";
import { listMyActiveGames } from "@/server/queries/games";

const listed = {
  id: true,
  game: true,
  status: true,
  turnSeats: true,
  deadlineAt: true,
  seats: {
    where: { status: "SEATED" },
    orderBy: { seat: "asc" },
    select: { memberId: true, seat: true, displayName: true },
  },
} as const;

async function myTables(access: GameAccess, games: TableGame[]): Promise<HubTable[]> {
  if (!games.length) return [];
  const find = () =>
    prisma.gameTable.findMany({
      where: {
        familyId: access.familyId,
        game: { in: games },
        status: { in: ["LOBBY", "ACTIVE"] },
        seats: { some: { memberId: access.memberId, status: "SEATED" } },
      },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: listed,
    });
  let tables = await find();
  // A clock may have run out while nobody was looking.
  const overdue = tables.filter((table) => table.status === "ACTIVE" && table.deadlineAt && table.deadlineAt <= new Date());
  if (overdue.length) {
    for (const table of overdue.slice(0, 5))
      await runTableAction(() => prisma.$transaction((tx) => syncTableIn(tx, access, table.id)));
    tables = await find();
  }
  return sortForHub(tables.map((table) => hubTable(table, access.memberId)));
}

function hubTable(
  table: { id: string; game: TableGame; status: HubTable["status"]; turnSeats: number[]; seats: { memberId: string; seat: number | null; displayName: string }[] },
  memberId: string,
): HubTable {
  const mine = table.seats.find((seat) => seat.memberId === memberId);
  return {
    tableId: table.id,
    game: table.game,
    status: table.status,
    yourTurn: table.status === "ACTIVE" && mine?.seat != null && table.turnSeats.includes(mine.seat),
    others: table.seats.filter((seat) => seat !== mine).map((seat) => seat.displayName),
  };
}

/** Everything on the Playroom's front page, for web and Android. */
export async function getHub(): Promise<HubView> {
  const access = await requireGameAccess("games.read", null);
  const switches = await Promise.all(GAME_KEYS.map((game) => isGameEnabled(access, game)));
  const on = GAME_KEYS.filter((_, index) => switches[index]);
  const tableGames = playableTableGames().filter((game) => on.includes(game));
  const canPlay = hasPermission(access.membership, "games.play");

  const notBlocked = { NOT: { host: { blockedPlayers: { some: { memberId: access.memberId } } } } };
  const moderator = canModerateGames(access);

  const [quizzes, tables, invitations, watch] = await Promise.all([
    on.includes("QUIZORA") ? listMyActiveGames() : [],
    myTables(access, tableGames),
    tableGames.length && canPlay
      ? prisma.gameInvitation.findMany({
          where: {
            memberId: access.memberId,
            status: "PENDING",
            table: { familyId: access.familyId, status: "LOBBY", game: { in: tableGames }, ...notBlocked },
          },
          orderBy: { createdAt: "desc" },
          take: 10,
          select: {
            invitedBy: { select: { user: { select: { displayName: true } } } },
            table: { select: { id: true, game: true, maxSeats: true, _count: { select: { seats: { where: { status: "SEATED" } } } } } },
          },
        })
      : [],
    tableGames.length
      ? prisma.gameTable.findMany({
          where: {
            familyId: access.familyId,
            game: { in: tableGames },
            // Moderators also find closed tables here, to end a stuck one.
            ...(moderator
              ? { status: { in: ["LOBBY", "ACTIVE"] } }
              : { status: "ACTIVE", allowSpectators: true, ...notBlocked }),
            seats: { none: { memberId: access.memberId, status: { in: moderator ? ["SEATED"] : ["SEATED", "REMOVED"] } } },
          },
          orderBy: { updatedAt: "desc" },
          take: 6,
          select: listed,
        })
      : [],
  ]);

  return {
    games: on.map((game) => ({ game, playable: game === "QUIZORA" || tableGames.includes(game) })),
    canPlay,
    canHost: canPlay && hasPermission(access.membership, "games.host"),
    quizzes,
    tables,
    invitations: invitations.map(({ invitedBy, table }) => ({
      tableId: table.id,
      game: table.game,
      from: invitedBy?.user.displayName ?? null,
      players: table._count.seats,
      maxSeats: table.maxSeats,
    })),
    watch: watch.map((table) => hubTable(table, access.memberId)),
  };
}

/** One game's page: the hub's lists for it, and finished games to replay. */
export async function getGameHome(game: TableGame): Promise<GameHome> {
  const access = await requireGameAccess("games.read", game);
  engineFor(game); // Refuses a game that is not ready yet.
  const [hub, finished] = await Promise.all([
    getHub(),
    prisma.gameTable.findMany({
      where: {
        familyId: access.familyId,
        game,
        status: "FINISHED",
        OR: [{ allowSpectators: true }, { seats: { some: { memberId: access.memberId, seat: { not: null } } } }],
      },
      orderBy: { finishedAt: "desc" },
      take: 10,
      select: {
        id: true,
        finishedAt: true,
        seats: { where: { seat: { not: null } }, orderBy: { seat: "asc" }, select: { displayName: true, outcome: true } },
      },
    }),
  ]);
  const only = <T extends { game: TableGame }>(items: T[]) => items.filter((item) => item.game === game);
  return {
    game,
    canPlay: hub.canPlay,
    canHost: hub.canHost,
    tables: only(hub.tables),
    invitations: only(hub.invitations),
    watch: only(hub.watch),
    finished: finished.map((table) => ({
      tableId: table.id,
      players: table.seats.map((seat) => seat.displayName),
      winners: table.seats.filter((seat) => seat.outcome === "WIN").map((seat) => seat.displayName),
      finishedAt: (table.finishedAt ?? new Date(0)).toISOString(),
    })),
  };
}

/** The host's list of people to ask. Hidden admins never appear in it. */
export async function listInvitees(raw: unknown): Promise<GameResult<{ items: Invitee[] }>> {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.host", null);
    const { tableId } = tableIdSchema.parse(raw);
    return prisma.$transaction(async (tx) => {
      const table = await requireTable(tx, access, tableId);
      if (table.hostMemberId !== access.memberId) throw new GameError(TABLE_NOT_FOUND, undefined, "NOT_FOUND");
      const members = await playersFor(tx, access);
      const items = members.filter((member) => !isBlockedBy(table.host, member.id)).map((member): Invitee => ({
        memberId: member.id,
        name: member.user.displayName,
        avatar: parseAvatar(member.playerAvatar?.config),
        imageUrl: member.user.avatarUrl,
        state: seated(table).some((seat) => seat.memberId === member.id)
          ? "SEATED"
          : table.invitations.some((invitation) => invitation.memberId === member.id && invitation.status === "PENDING")
            ? "INVITED"
            : "FREE",
      }));
      return { items: items.sort((a, b) => a.name.localeCompare(b.name)) };
    });
  });
}

// Slows down guessing within a family. Kept per server process, as for quizzes.
const misses = new Map<string, number[]>();
const MISS_WINDOW_MS = 5 * 60_000;
const MAX_MISSES = 10;

/** Finds what a code opens: a quiz or a table. It joins nothing. */
export async function findByCode(raw: string): Promise<GameResult<EnterTarget>> {
  return runTableAction(async () => {
    const access = await requireGameAccess("games.play", null);
    const now = Date.now();
    const recent = (misses.get(access.memberId) ?? []).filter((time) => now - time < MISS_WINDOW_MS);
    misses.set(access.memberId, recent);
    if (recent.length >= MAX_MISSES) throw new GameError(tKey("Too many attempts. Wait a few minutes and try again."));

    const code = normalizeJoinCode(raw);
    if (isValidJoinCode(code)) {
      const where = { code, familyId: access.familyId };
      const quiz = (await isGameEnabled(access, "QUIZORA"))
        ? await prisma.quizSession.findFirst({ where, select: { state: true } })
        : null;
      const target: EnterTarget = { kind: "QUIZ", code };
      if (quiz && !(TERMINAL_STATES as readonly string[]).includes(quiz.state)) return target;
      const table = playableTableGames().length
        ? await prisma.gameTable.findFirst({ where, select: { id: true } })
        : null;
      if (table) return { kind: "TABLE", tableId: table.id };
      if (quiz) return target;
    }
    recent.push(now);
    throw new GameError(
      tKey("No open game uses that code in your family. Check the code and try again."),
      undefined,
      "NOT_FOUND",
    );
  });
}
