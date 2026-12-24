import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  off: [] as string[],
  tables: vi.fn(),
  quizzes: vi.fn(),
  members: vi.fn(),
  seats: vi.fn(),
  recent: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma/client", () => ({
  prisma: {
    gameTable: { findMany: m.tables },
    quizSession: { findMany: m.quizzes },
    familyMember: { findMany: m.members },
    gameSeat: { groupBy: m.seats },
  },
}));
vi.mock("@/server/games/access", () => ({
  requireGameAccess: async () => ({ familyId: "fam", memberId: "ana", internalRole: "MEMBER" }),
  isGameEnabled: async (_: unknown, game: string) => !m.off.includes(game),
}));
vi.mock("@/server/games/tables/engine", () => ({ playableTableGames: () => ["CHESS", "UNO"] }));
vi.mock("@/server/queries/games", () => ({ listRecentGames: m.recent }));

import { getGameHistory, rankTallies } from "@/server/queries/game-history";
import { DEFAULT_GAME_SETTINGS } from "@/lib/games/settings";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 12, minute));
const uno = (minute: number) => ({
  id: `uno${minute}`,
  game: "UNO",
  finishedAt: at(minute),
  seats: [{ displayName: "Ana", outcome: "WIN" }, { displayName: "Ben", outcome: "LOSS" }],
});
const quiz = (minute: number) => ({
  sessionId: `quiz${minute}`,
  quizTitle: "Capitals",
  completedAt: at(minute).toISOString(),
  playerCount: 7,
  winnerNames: ["Ben"],
  topScores: [{ name: "Ben", score: 9, rank: 1 }],
});
const participant = (memberId: string, score: number) => ({ id: memberId, memberId, score, correctCount: 0, totalResponseMs: 0 });

beforeEach(() => {
  m.off = [];
  m.tables.mockReset().mockResolvedValue([]);
  m.quizzes.mockReset().mockResolvedValue([]);
  m.recent.mockReset().mockResolvedValue([]);
  m.seats.mockReset().mockResolvedValue([]);
  m.members.mockReset().mockResolvedValue(
    ["ana", "ben", "cleo"].map((id) => ({ id, user: { displayName: id, avatarUrl: null }, playerAvatar: null })),
  );
});

describe("history", () => {
  it("mixes every game, newest first, and pages through them", async () => {
    m.tables.mockResolvedValue([uno(9), uno(3)]);
    m.recent.mockResolvedValue([quiz(5), quiz(1)]);
    const first = await getGameHistory({ take: 3 });
    expect(first.items.map((item) => item.id)).toEqual(["uno9", "quiz5", "uno3"]);
    expect(first.items[1]).toMatchObject({ title: "Capitals", playerCount: 7, winners: ["Ben"] });
    expect(first.nextBefore).toBe(at(3).getTime());

    m.tables.mockResolvedValue([]);
    m.recent.mockResolvedValue([quiz(1)]);
    const next = await getGameHistory({ take: 3, before: String(first.nextBefore) });
    expect(m.tables.mock.lastCall![0].where.finishedAt).toEqual({ lt: at(3) });
    expect(m.recent).toHaveBeenLastCalledWith(4, at(3));
    expect(next).toMatchObject({ nextBefore: null, leaderboard: null });
  });

  it("filters by game, and never asks for one that is off", async () => {
    expect((await getGameHistory({ game: "CHESS" })).game).toBe("CHESS");
    expect(m.recent).not.toHaveBeenCalled();
    m.off = ["UNO", "QUIZORA"];
    const view = await getGameHistory({ game: "UNO", before: "nonsense" });
    expect(view).toMatchObject({ game: null, games: ["CHESS"] });
    expect(m.tables.mock.lastCall![0].where.game).toEqual({ in: ["CHESS"] });
    expect(m.recent).not.toHaveBeenCalled();
  });

  it("lists closed games only for the people who played them", async () => {
    await getGameHistory();
    expect(m.tables.mock.lastCall![0].where.OR).toEqual([
      { allowSpectators: true },
      { seats: { some: { memberId: "ana", seat: { not: null } } } },
    ]);
  });
});

describe("leaderboard", () => {
  it("adds up every game, without solo quizzes or made-up names", async () => {
    m.seats.mockResolvedValue([
      { memberId: "ana", outcome: "WIN", _count: { _all: 2 } },
      { memberId: "ana", outcome: "DRAW", _count: { _all: 1 } },
      { memberId: "ben", outcome: "LOSS", _count: { _all: 2 } },
      { memberId: "gone", outcome: "WIN", _count: { _all: 9 } },
    ]);
    const settings = DEFAULT_GAME_SETTINGS;
    m.quizzes.mockResolvedValue([
      { settings, participants: [participant("ben", 10), participant("ana", 5)] },
      { settings, participants: [participant("ben", 10)] },
      { settings: { ...settings, nameMode: "RANDOM" }, participants: [participant("cleo", 10), participant("ana", 5)] },
    ]);
    const { leaderboard } = await getGameHistory();
    expect(leaderboard!.map(({ name, rank, played, wins, draws, isYou }) => ({ name, rank, played, wins, draws, isYou }))).toEqual([
      { name: "ana", rank: 1, played: 4, wins: 2, draws: 1, isYou: true },
      { name: "ben", rank: 2, played: 3, wins: 1, draws: 0, isYou: false },
    ]);
    // Hidden admins are looked for only when the viewer may see them.
    expect(m.members.mock.lastCall![0].where.OR).toEqual([{ id: "ana" }, { internalRole: { not: "HIDDEN_ADMIN" } }]);
  });

  it("shares a rank between equals", () => {
    const row = (name: string, wins: number, played: number) => ({ name, wins, played, draws: 0 });
    expect(rankTallies([row("c", 1, 4), row("b", 2, 3), row("a", 2, 3)]).map(({ name, rank }) => [name, rank])).toEqual([
      ["a", 1],
      ["b", 1],
      ["c", 3],
    ]);
  });
});
