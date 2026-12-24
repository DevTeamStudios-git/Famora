import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The real actions and views against an in-memory database with row locks,
// playing a toy game whose hidden cards all contain the word SECRET.

const m = vi.hoisted(() => ({
  now: new Date("2026-12-23T12:00:00.000Z"),
  memberId: "",
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: null as any,
  grants: {} as Record<string, Record<string, boolean>>,
  roles: {} as Record<string, string>,
  ready: true,
}));
const FAMILY = "00000000-0000-4000-8000-000000000001";
const OTHER_FAMILY = "00000000-0000-4000-8000-000000000002";
const member = (n: number) => `00000000-0000-4000-8000-0000000000a${n}`;
const [ANA, BEN, CLEO, DEV, MOD, STRANGER] = [1, 2, 3, 4, 5, 6].map(member);

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/i18n/server", () => {
  const t = (key: string, values: Record<string, string> = {}) => key.replace(/\{(\w+)\}/g, (_, name) => values[name] ?? "");
  return { getT: async () => t, translatorFor: () => t };
});
vi.mock("@/lib/prisma/client", () => ({
  prisma: new Proxy({}, { get: (_, key) => m.db.prisma[key as string] }),
}));
vi.mock("@/lib/auth/session", () => ({
  getAccessState: async () => {
    const familyId = m.memberId === STRANGER ? OTHER_FAMILY : FAMILY;
    const internalRole = m.roles[m.memberId] ?? "MEMBER";
    return {
      status: "authorized",
      familyId,
      memberId: m.memberId,
      user: { id: `user-${m.memberId}` },
      internalRole,
      membership: { familyId, memberId: m.memberId, internalRole, grants: m.grants[m.memberId] ?? {}, membershipActive: true },
    };
  },
}));
vi.mock("@/server/games/tables/engine", async () => {
  const { toyEngine } = await import("@/server/games/tables/testing");
  return { engineFor: () => toyEngine, playableTableGames: () => (m.ready ? ["CHESS", "UNO"] : []) };
});

import * as actions from "@/server/actions/game-tables";
import { listBlockedPlayers, unblockPlayer } from "@/server/actions/game-players";
import { findByCode, listInvitees } from "@/server/queries/game-tables";
import { TOY_TURN_MS, createTestDb } from "@/server/games/tables/testing";
import { AWAY_AFTER_MS, HOST_GONE_AFTER_MS } from "@/lib/games/table";
import { FEATURE_KEYS } from "@/lib/realtime/registry";
import type { GameResult } from "@/server/games/access";

const as = async <T>(memberId: string, run: () => Promise<T>): Promise<T> => {
  m.memberId = memberId;
  return run();
};
const ok = <T>(result: GameResult<T>): T => {
  if (!result.ok) throw new Error(result.error);
  return result.data;
};
const wait = (ms: number) => (m.now = new Date(m.now.getTime() + ms));
const sync = (who: string, tableId: string) => as(who, () => actions.syncTable({ tableId }));
const table = (id: string) => m.db.data.gameTable.find((row: { id: string }) => row.id === id);

async function lobby(players = [ANA, BEN], game: "CHESS" | "UNO" = "UNO") {
  const { tableId } = ok(await as(players[0], () => actions.createTable({ game })));
  for (const player of players.slice(1)) {
    ok(await as(player, () => actions.joinTable({ tableId })));
    ok(await as(player, () => actions.setReady({ tableId, ready: true })));
  }
  return tableId;
}
async function running(players = [ANA, BEN]) {
  const tableId = await lobby(players);
  return ok(await as(players[0], () => actions.startTable({ tableId })));
}
const move = (who: string, tableId: string, expectedVersion: number, add: number, moveId: string = randomUUID()) =>
  as(who, () => actions.makeMove({ tableId, expectedVersion, moveId, move: { add } }));

beforeEach(() => {
  m.now = new Date("2026-12-23T12:00:00.000Z");
  m.db = createTestDb({ now: () => m.now });
  m.grants = {};
  m.roles = { [MOD]: "FAMILY_CHIEF" };
  m.ready = true;
  for (const [id, name] of [[ANA, "Ana"], [BEN, "Ben"], [CLEO, "Cleo"], [DEV, "Dev"], [MOD, "Mod"], [STRANGER, "Sam"]])
    m.db.data.familyMember.push({
      id,
      userId: `user-${id}`,
      familyId: id === STRANGER ? OTHER_FAMILY : FAMILY,
      status: "ACTIVE",
      internalRole: m.roles[id] ?? "MEMBER",
      grants: [],
      user: { displayName: name, avatarUrl: null, language: "en", settings: null },
      playerAvatar: null,
    });
});

describe("lobby", () => {
  it("seats people, waits for everyone to be ready, and starts", async () => {
    const { tableId } = ok(await as(ANA, () => actions.createTable({ game: "UNO" })));
    const early = await as(ANA, () => actions.startTable({ tableId }));
    expect(early).toMatchObject({ ok: false, error: "Not enough players yet." });
    expect(ok(await as(BEN, () => actions.joinTable({ tableId }))).startBlock).toBe("NOT_READY");
    expect(await as(ANA, () => actions.startTable({ tableId }))).toMatchObject({ ok: false, error: "Not everyone is ready yet." });
    ok(await as(BEN, () => actions.setReady({ tableId, ready: true })));
    expect(await as(BEN, () => actions.startTable({ tableId }))).toMatchObject({ ok: false });
    const view = ok(await as(ANA, () => actions.startTable({ tableId })));
    expect(view).toMatchObject({ status: "ACTIVE", seat: 0, turnSeats: [0], isHost: true });
    // A second tap on Start changes nothing.
    expect(ok(await as(ANA, () => actions.startTable({ tableId }))).stateVersion).toBe(view.stateVersion);
  });

  it("never overfills when two people take the last seat at once", async () => {
    const { tableId } = ok(await as(ANA, () => actions.createTable({ game: "CHESS" })));
    m.memberId = BEN;
    const ben = actions.joinTable({ tableId });
    await Promise.resolve();
    const cleo = as(CLEO, () => actions.joinTable({ tableId }));
    const results = await Promise.all([ben, cleo]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toMatchObject({ reason: "FULL" });
    expect(m.db.data.gameSeat.filter((seat: { status: string }) => seat.status === "SEATED")).toHaveLength(2);
  });

  it("invites only people the host can see and who may play", async () => {
    m.db.data.familyMember.find((row: { id: string }) => row.id === CLEO).internalRole = "HIDDEN_ADMIN";
    m.db.data.familyMember.find((row: { id: string }) => row.id === DEV).grants = [{ permission: "games.play", granted: false }];
    const { tableId } = ok(await as(ANA, () => actions.createTable({ game: "UNO" })));
    const list = ok(await as(ANA, () => listInvitees({ tableId }))).items;
    expect(list.map((person) => person.name)).toEqual(["Ben", "Mod"]);
    ok(await as(ANA, () => actions.inviteToTable({ tableId, memberIds: [BEN, CLEO, DEV, STRANGER] })));
    // Asking twice does not notify twice.
    ok(await as(ANA, () => actions.inviteToTable({ tableId, memberIds: [BEN] })));
    expect(m.db.data.gameInvitation.map((row: { memberId: string }) => row.memberId)).toEqual([BEN]);
    expect(m.db.data.notification).toHaveLength(1);
    expect(m.db.data.notification[0]).toMatchObject({ userId: `user-${BEN}`, title: "Ana invites you to play UNO", link: `/games/table/${tableId}` });
    expect(await as(BEN, () => listInvitees({ tableId }))).toMatchObject({ ok: false });
  });

  it("lets an invited person accept or decline", async () => {
    const { tableId } = ok(await as(ANA, () => actions.createTable({ game: "UNO" })));
    ok(await as(ANA, () => actions.inviteToTable({ tableId, memberIds: [BEN, DEV] })));
    ok(await as(DEV, () => actions.answerInvitation({ tableId, accept: false })));
    ok(await as(BEN, () => actions.answerInvitation({ tableId, accept: true })));
    const view = ok(await sync(ANA, tableId));
    expect(view.seats.map((seat) => seat.name)).toEqual(["Ana", "Ben"]);
    expect(view.invitations).toEqual([{ name: "Dev", status: "DECLINED" }]);
    // Only the host sees who declined.
    expect(ok(await sync(BEN, tableId)).invitations).toEqual([]);
  });

  it("keeps a removed player out until they are invited again", async () => {
    const tableId = await lobby();
    const seatId = ok(await sync(ANA, tableId)).seats[1].id;
    expect(await as(BEN, () => actions.removeFromTable({ tableId, seatId }))).toMatchObject({ ok: false });
    ok(await as(ANA, () => actions.removeFromTable({ tableId, seatId })));
    expect(await as(BEN, () => actions.joinTable({ tableId }))).toMatchObject({ ok: false });
    ok(await as(ANA, () => actions.inviteToTable({ tableId, memberIds: [BEN] })));
    expect(ok(await as(BEN, () => actions.joinTable({ tableId }))).seat).toBe(1);
  });

  it("asks everyone to be ready again when the rules change", async () => {
    const tableId = await lobby();
    const view = ok(await as(ANA, () => actions.updateTableSettings({ tableId, settings: { goal: 20 } })));
    expect(view).toMatchObject({ startBlock: "NOT_READY", settings: { goal: 20 } });
    expect(await as(ANA, () => actions.updateTableSettings({ tableId, maxSeats: 1 }))).toMatchObject({ ok: false });
    expect(await as(BEN, () => actions.updateTableSettings({ tableId, maxSeats: 4 }))).toMatchObject({ ok: false });
  });

  it("passes hosting on when the host leaves or disappears, and closes an empty table", async () => {
    const first = await lobby([ANA, BEN, CLEO]);
    ok(await as(ANA, () => actions.leaveTable({ tableId: first })));
    expect(ok(await sync(BEN, first)).isHost).toBe(true);
    wait(HOST_GONE_AFTER_MS + 1);
    ok(await sync(CLEO, first)); // Cleo opens the table again, Ben is still away.
    expect(ok(await sync(CLEO, first)).isHost).toBe(true);
    ok(await as(BEN, () => actions.leaveTable({ tableId: first })));
    ok(await as(CLEO, () => actions.leaveTable({ tableId: first })));
    expect(table(first).status).toBe("CANCELLED");
  });
});

describe("names", () => {
  const names = (view: { seats: { name: string }[] }) => view.seats.map((seat) => seat.name);

  it("shows a chosen name to everyone, and who it is to the host alone", async () => {
    m.db.data.familyMember[1].user.avatarUrl = "https://example.com/ben.png";
    const { tableId } = ok(await as(ANA, () => actions.createTable({ game: "UNO" })));
    const mine = ok(await as(BEN, () => actions.joinTable({ tableId, name: " Captain  Uno " })));
    expect(names(mine)).toEqual(["Ana", "Captain Uno"]);
    expect(mine.identities).toBeNull();
    ok(await as(CLEO, () => actions.joinTable({ tableId })));
    for (const who of [CLEO, DEV, MOD]) expect(JSON.stringify(ok(await sync(who, tableId)))).not.toMatch(/"Ben"|ben\.png/);
    const host = ok(await sync(ANA, tableId));
    expect(host.identities).toContainEqual({ seatId: host.seats[1].id, memberName: "Ben" });
    // It stays with them, and can be seen by the host, once the game is on.
    for (const who of [BEN, CLEO]) ok(await as(who, () => actions.setReady({ tableId, ready: true })));
    const playing = ok(await as(ANA, () => actions.startTable({ tableId })));
    expect(playing.identities).toContainEqual({ seatId: host.seats[1].id, memberName: "Ben" });
    expect(await as(BEN, () => actions.setTableName({ tableId, name: "Other" }))).toMatchObject({ ok: false });
  });

  it("refuses names that belong to someone else", async () => {
    const { tableId } = ok(await as(ANA, () => actions.createTable({ game: "UNO" })));
    ok(await as(BEN, () => actions.joinTable({ tableId, name: "Captain" })));
    ok(await as(CLEO, () => actions.joinTable({ tableId })));
    const rename = (name: string) => as(CLEO, () => actions.setTableName({ tableId, name }));
    for (const taken of ["CAPTAIN", "dev", "Ana"]) expect(await rename(taken)).toMatchObject({ ok: false });
    expect(names(ok(await rename("Queen")))).toEqual(["Ana", "Captain", "Queen"]);
    expect(names(ok(await rename("")))).toEqual(["Ana", "Captain", "Cleo"]);
  });

  it("does not give away a hidden member by refusing their name", async () => {
    m.db.data.familyMember[3].internalRole = "HIDDEN_ADMIN";
    const { tableId } = ok(await as(ANA, () => actions.createTable({ game: "UNO" })));
    expect(names(ok(await as(BEN, () => actions.joinTable({ tableId, name: "Dev" }))))).toEqual(["Ana", "Dev"]);
  });

  it("hands out random names while the host wants them", async () => {
    const tableId = await lobby();
    const random = ok(await as(ANA, () => actions.updateTableSettings({ tableId, randomNames: true })));
    expect(random.randomNames).toBe(true);
    expect(names(random)).not.toContain("Ben");
    expect(new Set(names(random)).size).toBe(2);
    expect(await as(BEN, () => actions.setTableName({ tableId, name: "Captain" }))).toMatchObject({ ok: false });
    expect(names(ok(await as(CLEO, () => actions.joinTable({ tableId, name: "Captain" }))))).not.toContain("Captain");
    const plain = ok(await as(ANA, () => actions.updateTableSettings({ tableId, randomNames: false })));
    expect(names(plain)).toEqual(["Ana", "Ben", "Cleo"]);
  });

  it("carries a chosen name into the rematch", async () => {
    const { tableId } = ok(await as(ANA, () => actions.createTable({ game: "UNO" })));
    ok(await as(BEN, () => actions.joinTable({ tableId, name: "Captain" })));
    ok(await as(BEN, () => actions.setReady({ tableId, ready: true })));
    ok(await as(ANA, () => actions.startTable({ tableId })));
    ok(await as(BEN, () => actions.resignTable({ tableId })));
    const next = ok(await as(ANA, () => actions.rematchTable({ tableId })));
    ok(await as(BEN, () => actions.rematchTable({ tableId })));
    expect(names(ok(await sync(ANA, next.tableId)))).toEqual(["Ana", "Captain"]);
  });
});

describe("blocking", () => {
  it("keeps someone out of all of the host's tables until unblocked", async () => {
    const tableId = await lobby([ANA, BEN, CLEO]);
    const seatId = ok(await sync(ANA, tableId)).seats[1].id;
    ok(await as(ANA, () => actions.removeFromTable({ tableId, seatId, block: true })));
    expect(ok(await as(ANA, listBlockedPlayers)).items).toEqual([{ memberId: BEN, name: "Ben" }]);
    expect(ok(await as(CLEO, listBlockedPlayers)).items).toEqual([]);

    const other = ok(await as(ANA, () => actions.createTable({ game: "UNO" })));
    for (const id of [tableId, other.tableId]) {
      expect(await as(BEN, () => actions.joinTable({ tableId: id }))).toMatchObject({ ok: false, reason: "BLOCKED" });
      expect(await sync(BEN, id)).toMatchObject({ ok: false, reason: "BLOCKED" });
    }
    ok(await as(ANA, () => actions.inviteToTable({ tableId, memberIds: [BEN, DEV] })));
    expect(m.db.data.gameInvitation.map((row: { memberId: string }) => row.memberId)).toEqual([DEV]);
    expect(ok(await as(ANA, () => listInvitees({ tableId }))).items.map((person) => person.name)).not.toContain("Ben");

    // Nor may they watch, though the rest of the family may.
    ok(await as(ANA, () => actions.startTable({ tableId })));
    expect(await sync(BEN, tableId)).toMatchObject({ ok: false, reason: "BLOCKED" });
    expect(ok(await sync(DEV, tableId)).role).toBe("SPECTATOR");

    // Someone else's table is not the host's business.
    const theirs = ok(await as(CLEO, () => actions.createTable({ game: "UNO" })));
    ok(await as(BEN, () => actions.joinTable({ tableId: theirs.tableId })));

    ok(await as(CLEO, () => unblockPlayer({ memberId: BEN })));
    expect(m.db.data.gameBlock).toHaveLength(1);
    expect(ok(await as(ANA, () => unblockPlayer({ memberId: BEN }))).items).toEqual([]);
    ok(await as(BEN, () => actions.joinTable({ tableId: other.tableId })));
  });

  it("ends a two-player game without a winner", async () => {
    const view = await running();
    const after = ok(await as(ANA, () => actions.removeFromTable({ tableId: view.tableId, seatId: view.seats[1].id, block: true })));
    expect(after).toMatchObject({ status: "CANCELLED", result: null });
    expect(m.db.data.gameState).toEqual([]);
  });
});

describe("codes", () => {
  it("opens a table by its code, inside the family only", async () => {
    const tableId = await lobby();
    const { code } = table(tableId);
    const typed = `${code.slice(0, 3).toLowerCase()} ${code.slice(3)}`;
    expect(ok(await as(CLEO, () => findByCode(typed)))).toEqual({ kind: "TABLE", tableId });
    expect(await as(STRANGER, () => findByCode(code))).toMatchObject({ ok: false, reason: "NOT_FOUND" });
    // Looking a code up takes no seat.
    expect(m.db.data.gameSeat).toHaveLength(2);
  });

  it("still finds quizzes, and slows down guessing", async () => {
    m.db.data.quizSession.push({ code: "ABC234", familyId: FAMILY, state: "LOBBY" });
    expect(ok(await as(DEV, () => findByCode("abc-234")))).toEqual({ kind: "QUIZ", code: "ABC234" });
    for (let i = 0; i < 10; i++) expect(await as(DEV, () => findByCode("ZZZZZZ"))).toMatchObject({ reason: "NOT_FOUND" });
    expect(await as(DEV, () => findByCode("ABC234"))).toMatchObject({ ok: false, error: expect.stringMatching(/Too many/) });
  });
});

describe("moves", () => {
  it("plays a move once, however often it is sent", async () => {
    const { tableId, stateVersion } = await running();
    const moveId = randomUUID();
    const first = ok(await move(ANA, tableId, stateVersion, 3, moveId));
    const again = ok(await move(ANA, tableId, stateVersion, 3, moveId));
    expect(first).toMatchObject({ stateVersion: stateVersion + 1, board: { total: 3 }, turnSeats: [1] });
    expect(again).toMatchObject({ stateVersion: stateVersion + 1, board: { total: 3 } });
  });

  it("accepts one of two moves sent at the same moment", async () => {
    const { tableId, stateVersion } = await running();
    const results = await Promise.all([move(ANA, tableId, stateVersion, 1), move(ANA, tableId, stateVersion, 2)]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toMatchObject({ reason: "STALE" });
    expect(table(tableId).stateVersion).toBe(stateVersion + 1);
  });

  it("refuses old screens, other people's turns, illegal moves and outsiders", async () => {
    const { tableId, stateVersion } = await running();
    expect(await move(ANA, tableId, stateVersion - 1, 1)).toMatchObject({ reason: "STALE" });
    expect(await move(BEN, tableId, stateVersion, 1)).toMatchObject({ error: "It isn't your turn." });
    expect(await move(ANA, tableId, stateVersion, 9)).toMatchObject({ error: "That move isn't allowed." });
    expect(await move(CLEO, tableId, stateVersion, 1)).toMatchObject({ error: "Take a seat at this table first." });
    expect(await move(STRANGER, tableId, stateVersion, 1)).toMatchObject({ reason: "NOT_FOUND" });
    expect(table(tableId).stateVersion).toBe(stateVersion);
  });

  it("keeps what the clock decided when a move comes too late", async () => {
    const { tableId, stateVersion } = await running();
    wait(TOY_TURN_MS);
    expect(await move(ANA, tableId, stateVersion, 1)).toMatchObject({ reason: "STALE" });
    expect(ok(await sync(BEN, tableId))).toMatchObject({ stateVersion: stateVersion + 1, turnSeats: [1], board: { total: 0 } });
  });

  it("settles a passed deadline once when several people look at once", async () => {
    const { tableId, stateVersion } = await running();
    wait(TOY_TURN_MS);
    await Promise.all([sync(ANA, tableId), sync(BEN, tableId), sync(CLEO, tableId)]);
    expect(table(tableId).stateVersion).toBe(stateVersion + 1);
  });

  it("does not make a move stale when someone reacts", async () => {
    const { tableId, stateVersion } = await running();
    const seen = ok(await as(BEN, () => actions.reactAtTable({ tableId, reaction: "CLAP" })));
    expect(seen.seats[1].reaction?.key).toBe("CLAP");
    expect((await move(ANA, tableId, stateVersion, 1)).ok).toBe(true);
    expect(await as(CLEO, () => actions.reactAtTable({ tableId, reaction: "CLAP" }))).toMatchObject({ ok: false });
    expect(await as(BEN, () => actions.reactAtTable({ tableId, reaction: "free text" }))).toMatchObject({ ok: false });
  });
});

describe("ending and playing again", () => {
  async function finished() {
    const { tableId, stateVersion } = await running();
    let version = stateVersion;
    for (const [who, add] of [[ANA, 3], [BEN, 3], [ANA, 3], [BEN, 1]] as const)
      version = ok(await move(who, tableId, version, add)).stateVersion;
    return tableId;
  }

  it("records the winner and stops taking moves", async () => {
    const tableId = await finished();
    const view = ok(await sync(ANA, tableId));
    expect(view).toMatchObject({ status: "FINISHED", result: { winners: [1] }, turnSeats: [], deadlineAt: null, code: null });
    expect(view.seats.map((seat) => seat.outcome)).toEqual(["LOSS", "WIN"]);
    expect(await move(ANA, tableId, view.stateVersion, 1)).toMatchObject({ reason: "FINISHED" });
  });

  it("resigns, or leaves a running game, and the others play on", async () => {
    const { tableId } = await running([ANA, BEN, CLEO]);
    ok(await as(ANA, () => actions.leaveTable({ tableId })));
    const view = ok(await sync(BEN, tableId));
    expect(view).toMatchObject({ status: "ACTIVE", isHost: true, turnSeats: [1] });
    expect(view.seats[0].left).toBe(true);
    const end = ok(await as(BEN, () => actions.resignTable({ tableId })));
    expect(end).toMatchObject({ status: "FINISHED", role: "PLAYER", result: { winners: [2] } });
    expect(end.seats.map((seat) => seat.outcome)).toEqual(["LOSS", "LOSS", "WIN"]);
  });

  it("puts everyone who wants a rematch at one table", async () => {
    const tableId = await finished();
    const [a, b] = await Promise.all([
      as(ANA, () => actions.rematchTable({ tableId })),
      as(BEN, () => actions.rematchTable({ tableId })),
    ]);
    expect(ok(a).tableId).toBe(ok(b).tableId);
    const next = ok(await sync(BEN, ok(b).tableId));
    expect(next.seats).toHaveLength(2);
    expect(ok(await sync(ANA, tableId)).rematchId).toBe(next.tableId);
    expect(await as(CLEO, () => actions.rematchTable({ tableId }))).toMatchObject({ ok: false });
  });

  it("lets a moderator close a stuck game, but not a losing host", async () => {
    const { tableId } = await running();
    expect(await as(ANA, () => actions.closeTable({ tableId }))).toMatchObject({ ok: false });
    ok(await as(MOD, () => actions.closeTable({ tableId })));
    expect(table(tableId).status).toBe("CANCELLED");
    expect(m.db.data.auditLog).toHaveLength(1);
    expect(m.db.data.gameState).toHaveLength(0);
  });
});

describe("coming back and watching", () => {
  it("restores the exact game after closing the app", async () => {
    const { tableId, stateVersion } = await running();
    const before = ok(await move(ANA, tableId, stateVersion, 2));
    wait(AWAY_AFTER_MS + 1);
    expect(ok(await sync(BEN, tableId)).seats[0].connected).toBe(false);
    const back = ok(await sync(ANA, tableId));
    expect(back).toMatchObject({ stateVersion: before.stateVersion, board: before.board, seat: 0, turnSeats: [1] });
    expect(back.seats[0].connected).toBe(true);
  });

  it("lets family watch only when the host allows it", async () => {
    const tableId = await lobby();
    ok(await as(ANA, () => actions.updateTableSettings({ tableId, allowSpectators: false })));
    ok(await as(ANA, () => actions.startTable({ tableId })));
    expect(await sync(CLEO, tableId)).toMatchObject({ ok: false });
    // A moderator can find the table to close it, without seeing the game.
    expect(ok(await sync(MOD, tableId))).toMatchObject({ role: "MODERATOR", board: null, code: null, canClose: true });
    expect(await as(CLEO, () => actions.joinTable({ tableId }))).toMatchObject({ reason: "STARTED" });
    expect(await sync(STRANGER, tableId)).toMatchObject({ reason: "NOT_FOUND" });
  });

  it("respects each switch and permission", async () => {
    const tableId = await lobby();
    m.grants[BEN] = { "games.play": false, "games.host": false };
    expect(await as(BEN, () => actions.joinTable({ tableId }))).toMatchObject({ ok: false });
    expect(await as(BEN, () => actions.createTable({ game: "UNO" }))).toMatchObject({ ok: false });
    m.db.data.familyFeature.push({ familyId_key: null, familyId: FAMILY, key: FEATURE_KEYS.GAME_UNO, enabled: false });
    expect(await sync(ANA, tableId)).toMatchObject({ ok: false, error: "This game is turned off for your family." });
    expect(await as(ANA, () => actions.createTable({ game: "UNO" }))).toMatchObject({ ok: false });
  });
});

describe("notifications", () => {
  type Row = { userId: string; type: string; title: string; body: string; link: string; readAt: Date | null };
  const sent = (type: string): Row[] => m.db.data.notification.filter((row: Row) => row.type === type);

  it("tells a player who is away that it is their turn, once per game", async () => {
    const view = await running();
    ok(await move(ANA, view.tableId, view.stateVersion, 1));
    expect(sent("GAME_YOUR_TURN")).toHaveLength(0); // Ben is at the table.

    ok(await move(BEN, view.tableId, view.stateVersion + 1, 1));
    wait(AWAY_AFTER_MS + 1);
    await sync(ANA, view.tableId);
    ok(await move(ANA, view.tableId, view.stateVersion + 2, 1));
    expect(sent("GAME_YOUR_TURN")).toEqual([
      expect.objectContaining({
        userId: `user-${BEN}`,
        title: "It's your turn in UNO",
        body: "Ana",
        link: `/games/table/${view.tableId}`,
        readAt: null,
      }),
    ]);

    // Ben runs out of time, Ana plays again: still one unread line.
    wait(TOY_TURN_MS + 1);
    const after = ok(await sync(ANA, view.tableId));
    ok(await move(ANA, view.tableId, after.stateVersion, 1));
    expect(sent("GAME_YOUR_TURN")).toHaveLength(1);
    expect(sent("GAME_YOUR_TURN")[0].readAt).toBeNull();

    // Opening the table answers it.
    await sync(BEN, view.tableId);
    expect(sent("GAME_YOUR_TURN")[0].readAt).toEqual(m.now);
  });

  it("tells only the players who are away how the game ended", async () => {
    const view = await running([ANA, BEN, CLEO]);
    wait(AWAY_AFTER_MS + 1);
    await sync(ANA, view.tableId);
    await sync(BEN, view.tableId);
    table(view.tableId).turnSeats = [0];
    m.db.data.gameState[0].state.total = 9;
    ok(await move(ANA, view.tableId, view.stateVersion, 1));
    expect(sent("GAME_RESULTS_READY")).toEqual([
      expect.objectContaining({ userId: `user-${CLEO}`, title: "Your UNO game is over", body: "Ana won" }),
    ]);
    expect(sent("GAME_YOUR_TURN")).toHaveLength(0);
    expect(JSON.stringify(m.db.data.notification)).not.toContain("SECRET");
  });

  it("marks an invitation read once the seat is taken", async () => {
    const { tableId } = ok(await as(ANA, () => actions.createTable({ game: "UNO" })));
    ok(await as(ANA, () => actions.inviteToTable({ tableId, memberIds: [BEN] })));
    expect(sent("GAME_SESSION_INVITATION")[0].readAt).toBeNull();
    ok(await as(BEN, () => actions.answerInvitation({ tableId, accept: true })));
    expect(sent("GAME_SESSION_INVITATION")[0].readAt).toEqual(m.now);
  });
});

describe("hidden cards", () => {
  it("shows each player only their own, and nobody else any", async () => {
    const { tableId, stateVersion } = await running();
    ok(await move(ANA, tableId, stateVersion, 1));
    const secrets = (value: unknown) => [...new Set(JSON.stringify(value).match(/SECRET-[A-Z]+(-\d)?/g) ?? [])];
    expect(secrets(await sync(ANA, tableId))).toEqual(["SECRET-HAND-0"]);
    expect(secrets(await sync(BEN, tableId))).toEqual(["SECRET-HAND-1"]);
    expect(secrets(await sync(CLEO, tableId))).toEqual([]);
    expect(secrets(await sync(MOD, tableId))).toEqual([]);
    expect(secrets([m.db.published, m.db.data.gameMove, m.db.data.gameTable, m.db.data.notification])).toEqual([]);
    expect(m.db.published.length).toBeGreaterThan(0);
  });

  it("never logs what was being saved when the database fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { tableId, stateVersion } = await running();
    const { $transaction } = m.db.prisma;
    m.db.prisma.$transaction = async () => {
      throw Object.assign(new Error("Invalid value SECRET-HAND-1 in state"), { code: "P2000", meta: { state: "SECRET-DECK" } });
    };
    const failed = await move(ANA, tableId, stateVersion, 1);
    m.db.prisma.$transaction = $transaction;
    expect(failed).toEqual({ ok: false, error: "Something went wrong. Please try again." });
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET");
    log.mockRestore();
  });
});
