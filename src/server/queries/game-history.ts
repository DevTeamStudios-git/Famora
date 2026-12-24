import "server-only";

// Finished games of every kind, and the family leaderboard drawn from them.

import { prisma } from "@/lib/prisma/client";
import { isHiddenAdmin, visibleMemberFilter } from "@/lib/authorization/roles";
import { parseAvatar } from "@/lib/games/avatar";
import { GAME_KEYS, type GameKey } from "@/lib/games/game-catalog";
import { rankParticipants } from "@/lib/games/leaderboard";
import { parseGameSettings } from "@/lib/games/settings";
import type { HistoryGame, HistoryView, LeaderboardRow, TableGame } from "@/lib/games/table";
import { isGameEnabled, requireGameAccess, type GameAccess } from "@/server/games/access";
import { playableTableGames } from "@/server/games/tables/engine";
import { listRecentGames } from "@/server/queries/games";

const PAGE = 20;

type Tally = { played: number; wins: number; draws: number };

/** Most wins first; then more draws, then fewer games. Equals share a rank. */
export function rankTallies<T extends Tally & { name: string }>(rows: readonly T[]): (T & { rank: number })[] {
  const compare = (a: Tally, b: Tally) => b.wins - a.wins || b.draws - a.draws || a.played - b.played;
  const sorted = [...rows].sort((a, b) => compare(a, b) || a.name.localeCompare(b.name));
  return sorted.map((row) => ({ ...row, rank: sorted.findIndex((other) => compare(other, row) === 0) + 1 }));
}

async function finishedTables(access: GameAccess, games: TableGame[], take: number, before?: Date): Promise<HistoryGame[]> {
  if (!games.length) return [];
  const tables = await prisma.gameTable.findMany({
    where: {
      familyId: access.familyId,
      game: { in: games },
      status: "FINISHED",
      ...(before ? { finishedAt: { lt: before } } : {}),
      // Only games this person may open.
      OR: [{ allowSpectators: true }, { seats: { some: { memberId: access.memberId, seat: { not: null } } } }],
    },
    orderBy: { finishedAt: "desc" },
    take,
    select: {
      id: true,
      game: true,
      finishedAt: true,
      seats: { where: { seat: { not: null } }, orderBy: { seat: "asc" }, select: { displayName: true, outcome: true } },
    },
  });
  return tables.map((table) => ({
    id: table.id,
    game: table.game,
    title: null,
    players: table.seats.map((seat) => seat.displayName),
    playerCount: table.seats.length,
    winners: table.seats.filter((seat) => seat.outcome === "WIN").map((seat) => seat.displayName),
    finishedAt: (table.finishedAt ?? new Date(0)).toISOString(),
  }));
}

async function finishedQuizzes(take: number, before?: Date): Promise<HistoryGame[]> {
  return (await listRecentGames(take, before)).map((quiz) => ({
    id: quiz.sessionId,
    game: "QUIZORA",
    title: quiz.quizTitle,
    players: quiz.topScores.map((row) => row.name),
    playerCount: quiz.playerCount,
    winners: quiz.winnerNames,
    finishedAt: quiz.completedAt,
  }));
}

/** Every finished game counts, so everyone sees the same standings. */
async function leaderboardOf(access: GameAccess, games: GameKey[]): Promise<LeaderboardRow[]> {
  const tableGames = games.filter((game): game is TableGame => game !== "QUIZORA");
  const [members, outcomes, quizzes] = await Promise.all([
    prisma.familyMember.findMany({
      where: {
        familyId: access.familyId,
        status: "ACTIVE",
        // A hidden admin sees everyone, so there is no condition to add. Their
        // empty filter must stay out of the OR: Prisma drops `{}` there, which
        // would leave only the viewer.
        ...(isHiddenAdmin(access.internalRole)
          ? {}
          : { OR: [{ id: access.memberId }, visibleMemberFilter(access.internalRole)] }),
      },
      select: {
        id: true,
        user: { select: { displayName: true, avatarUrl: true } },
        playerAvatar: { select: { config: true } },
      },
    }),
    tableGames.length
      ? prisma.gameSeat.groupBy({
          by: ["memberId", "outcome"],
          where: {
            outcome: { not: null },
            // Counting it would tell the family who played under that name.
            disguised: false,
            table: { familyId: access.familyId, game: { in: tableGames }, status: "FINISHED" },
          },
          _count: { _all: true },
        })
      : [],
    games.includes("QUIZORA")
      ? prisma.quizSession.findMany({
          where: { familyId: access.familyId, state: "COMPLETED" },
          select: {
            settings: true,
            participants: {
              where: { answeredCount: { gt: 0 }, removedAt: null },
              select: { id: true, memberId: true, gameName: true, score: true, correctCount: true, totalResponseMs: true },
            },
          },
        })
      : [],
  ]);

  const tallies = new Map<string, Tally>();
  const add = (memberId: string, outcome: string, count = 1) => {
    const tally = tallies.get(memberId) ?? { played: 0, wins: 0, draws: 0 };
    tally.played += count;
    if (outcome === "WIN") tally.wins += count;
    if (outcome === "DRAW") tally.draws += count;
    tallies.set(memberId, tally);
  };
  for (const row of outcomes) add(row.memberId, row.outcome!, row._count._all);
  for (const { settings, participants } of quizzes) {
    // Playing alone is no win, and counting a game with made-up names would
    // give away who was who.
    if (participants.length < 2 || parseGameSettings(settings).nameMode === "RANDOM") continue;
    for (const player of rankParticipants(participants)) if (!player.gameName) add(player.memberId, player.rank === 1 ? "WIN" : "LOSS");
  }

  return rankTallies(
    members.flatMap((member) => {
      const tally = tallies.get(member.id);
      return tally
        ? [
            {
              memberId: member.id,
              name: member.user.displayName,
              avatar: parseAvatar(member.playerAvatar?.config),
              imageUrl: member.user.avatarUrl,
              isYou: member.id === access.memberId,
              ...tally,
            },
          ]
        : [];
    }),
  );
}

async function shownGames(access: GameAccess): Promise<GameKey[]> {
  const switches = await Promise.all(GAME_KEYS.map((game) => isGameEnabled(access, game)));
  const playable: GameKey[] = ["QUIZORA", ...playableTableGames()];
  return GAME_KEYS.filter((game, index) => switches[index] && playable.includes(game));
}

async function finished(access: GameAccess, games: GameKey[], take: number, before?: Date): Promise<HistoryGame[]> {
  const [tables, quizzes] = await Promise.all([
    finishedTables(access, games.filter((game): game is TableGame => game !== "QUIZORA"), take, before),
    games.includes("QUIZORA") ? finishedQuizzes(take, before) : [],
  ]);
  return [...tables, ...quizzes].sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt)).slice(0, take);
}

/** The last few finished games, for the Playroom's front page. */
export async function listRecent(take = 5): Promise<HistoryGame[]> {
  const access = await requireGameAccess("games.read", null);
  return finished(access, await shownGames(access), take);
}

/** History, newest first, with the leaderboard on the first page. */
export async function getGameHistory(
  input: { game?: string; before?: string; take?: number } = {},
): Promise<HistoryView> {
  const access = await requireGameAccess("games.read", null);
  const games = await shownGames(access);
  const game = games.find((key) => key === input.game) ?? null;
  const shown = game ? [game] : games;
  const time = /^\d{1,14}$/.test(input.before ?? "") ? Number(input.before) : null;
  const before = time === null ? undefined : new Date(time);
  const take = input.take ?? PAGE;

  // One more than the page, to know whether there are older ones.
  const [found, leaderboard] = await Promise.all([
    finished(access, shown, take + 1, before),
    before ? null : leaderboardOf(access, shown),
  ]);
  const items = found.slice(0, take);
  return {
    games,
    game,
    items,
    nextBefore: found.length > take ? Date.parse(items[take - 1].finishedAt) : null,
    leaderboard,
  };
}
