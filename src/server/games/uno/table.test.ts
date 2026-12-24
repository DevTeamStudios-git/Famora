import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Real UNO through the real actions, on the in-memory database.

const m = vi.hoisted(() => ({
  now: new Date("2026-12-23T12:00:00.000Z"),
  memberId: "",
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: null as any,
}));
const FAMILY = "00000000-0000-4000-8000-000000000001";
const [ANA, BEN, CLEO, DAN] = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-0000000000a${n}`);

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getT: async () => (key: string) => key, translatorFor: () => (key: string) => key }));
vi.mock("@/lib/prisma/client", () => ({
  prisma: new Proxy({}, { get: (_, key) => m.db.prisma[key as string] }),
}));
vi.mock("@/lib/auth/session", () => ({
  getAccessState: async () => ({
    status: "authorized",
    familyId: FAMILY,
    memberId: m.memberId,
    user: { id: `user-${m.memberId}` },
    internalRole: "MEMBER",
    membership: { familyId: FAMILY, memberId: m.memberId, internalRole: "MEMBER", grants: {}, membershipActive: true },
  }),
}));

import * as actions from "@/server/actions/game-tables";
import type { UnoView } from "@/lib/games/uno";
import type { TableView } from "@/lib/games/table";
import { createTestDb } from "@/server/games/tables/testing";
import type { UnoState } from "@/server/games/uno/engine";
import type { GameResult } from "@/server/games/access";

const as = async <T>(memberId: string, run: () => Promise<T>): Promise<T> => {
  m.memberId = memberId;
  return run();
};
const ok = <T>(result: GameResult<T>): T => {
  if (!result.ok) throw new Error(result.error);
  return result.data;
};
const sync = async (who: string, tableId: string) => ok(await as(who, () => actions.syncTable({ tableId })));
const uno = (view: TableView) => view.board as UnoView;
const send = (who: string, view: TableView, move: unknown, moveId = randomUUID()) =>
  as(who, () => actions.makeMove({ tableId: view.tableId, expectedVersion: view.stateVersion, moveId, move }));

async function start(settings: Record<string, unknown> = {}, guests = [BEN, CLEO]) {
  const { tableId } = ok(await as(ANA, () => actions.createTable({ game: "UNO", settings })));
  for (const guest of guests) {
    ok(await as(guest, () => actions.joinTable({ tableId })));
    ok(await as(guest, () => actions.setReady({ tableId, ready: true })));
  }
  return ok(await as(ANA, () => actions.startTable({ tableId })));
}
/** The saved state, which only a test may look into. */
const saved = () => m.db.data.gameState[0].state as UnoState;
const who = (seat: number) => [ANA, BEN, CLEO][seat];
/** Lays out a quiet position with Ana to move and unmistakable hidden cards. */
function lay() {
  Object.assign(saved(), {
    phase: "PLAY", turn: 0, direction: 1, pending: 0, drawn: null, uno: null, four: null, reveal: null, discard: ["R9"], color: "R",
    hands: { 0: ["R1", "R2", "W4"], 1: ["BEN-1", "BEN-2"], 2: ["CLEO-1", "CLEO-2"] },
    draw: ["DECK-1", "DECK-2", "DECK-3", "DECK-4", "DECK-5", "DECK-6", "DECK-7"],
  } satisfies Partial<UnoState>);
  m.db.data.gameTable[0].turnSeats = [0];
}
const minutes = (n: number) => (m.now = new Date(m.now.getTime() + n * 60_000));

beforeEach(() => {
  m.now = new Date("2026-12-23T12:00:00.000Z");
  m.db = createTestDb({ now: () => m.now });
  for (const [id, name] of [[ANA, "Ana"], [BEN, "Ben"], [CLEO, "Cleo"], [DAN, "Dan"]])
    m.db.data.familyMember.push({
      id, userId: `user-${id}`, familyId: FAMILY, status: "ACTIVE", internalRole: "MEMBER", grants: [],
      user: { displayName: name, avatarUrl: null, language: "en", settings: null }, playerAvatar: null,
    });
});

describe("UNO at a table", () => {
  it("applies one of two simultaneous moves", async () => {
    const view = await start();
    lay();
    const results = await Promise.all(["R1", "R2"].map((card) => send(ANA, view, { type: "PLAY", card })));
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toMatchObject({ reason: "STALE" });
    expect(saved().hands[0]).toHaveLength(2);
  });

  it("lets anyone catch a forgotten call out of turn, but no spectator", async () => {
    let view = await start();
    lay();
    saved().hands[0] = ["R1", "R2"];
    view = ok(await send(ANA, view, { type: "PLAY", card: "R1" }));
    expect(await send(DAN, view, { type: "CATCH" })).toMatchObject({ ok: false });
    ok(await send(CLEO, view, { type: "CATCH" }));
    expect(saved().hands[0]).toHaveLength(3);
  });

  it("comes back to the same hand after a long break", async () => {
    const view = await start();
    minutes(60 * 24 * 9);
    const back = await sync(ANA, view.tableId);
    expect(uno(back).hand).toEqual(uno(view).hand);
    expect(back).toMatchObject({ status: "ACTIVE", stateVersion: view.stateVersion });
  });

  it("no answer, realtime message, log line or saved move shows a hidden card", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const view = await start();
    lay();
    const seen: Record<string, unknown[]> = { [ANA]: [], [BEN]: [], [CLEO]: [], [DAN]: [] };
    const look = async () => {
      for (const id of [ANA, BEN, CLEO, DAN]) seen[id].push(await sync(id, view.tableId));
    };
    await look();
    let now = ok(await send(ANA, view, { type: "PLAY", card: "R1" }));
    await look();
    seen[BEN].push(await send(BEN, now, { type: "PLAY", card: "R2" })); // refused
    now = ok(await as(BEN, () => actions.syncTable({ tableId: view.tableId })));
    seen[BEN].push(await send(BEN, now, { type: "DRAW" }));
    await look();
    const text = (id: string) => JSON.stringify(seen[id]);
    expect(text(ANA)).not.toMatch(/BEN-|CLEO-|DECK-/);
    expect(text(CLEO)).not.toMatch(/BEN-|DECK-/);
    expect(text(CLEO)).toContain("CLEO-1");
    // Ben drew the top of the deck, and may know that card only.
    expect(text(BEN).replaceAll("DECK-7", "")).not.toMatch(/CLEO-|DECK-|"W4"/);
    expect(text(DAN)).not.toMatch(/BEN-|CLEO-|DECK-|"W4"|"R2"/);
    expect(uno(seen[DAN][0] as TableView).hand).toBeNull();
    for (const rows of [m.db.published, m.db.data.gameMove, m.db.data.notification, m.db.data.gameTable, said.mock.calls])
      expect(JSON.stringify(rows)).not.toMatch(/BEN-|CLEO-|DECK-|"W4"/);
    for (const message of m.db.published) expect(Object.keys(message)).toEqual(["tableId", "stateVersion"]);
    said.mockRestore();
  });

  it("the host may take a player out at any time, and the others play on", async () => {
    const view = await start({ timer: 30 });
    const ben = view.seats[1].id;
    const remove = (seatId: string) => as(ANA, () => actions.removeFromTable({ tableId: view.tableId, seatId }));
    expect(await as(CLEO, () => actions.removeFromTable({ tableId: view.tableId, seatId: ben }))).toMatchObject({ ok: false });
    const after = ok(await remove(ben));
    expect(uno(after).order).toEqual([0, 2]);
    expect(after.seats[1]).toMatchObject({ left: true });
    // Out means out: not even as a spectator.
    expect(await as(BEN, () => actions.syncTable({ tableId: view.tableId }))).toMatchObject({ ok: false, reason: "REMOVED" });
    expect(Object.values(saved().hands).flat().length + saved().draw.length + saved().discard.length).toBe(108);
    // The last opponent leaves nobody to beat, so nobody wins.
    expect(ok(await remove(view.seats[2].id))).toMatchObject({ status: "CANCELLED", result: null });
    expect(m.db.data.gameState).toEqual([]);
  });

  it("the host still wins against someone who stopped playing", async () => {
    const view = await start({ timer: 30 });
    ok(await as(ANA, () => actions.removeFromTable({ tableId: view.tableId, seatId: view.seats[1].id })));
    saved().missed[2] = 3;
    const after = ok(await as(ANA, () => actions.removeFromTable({ tableId: view.tableId, seatId: view.seats[2].id })));
    expect(after).toMatchObject({ status: "FINISHED", result: { winners: [0] } });
  });

  it("the host may skip a player who is away when no timer runs", async () => {
    const view = await start();
    lay();
    Object.assign(saved(), { turn: 1 });
    m.db.data.gameTable[0].turnSeats = [1];
    const skip = (id: string) => as(id, () => actions.skipAwayPlayer({ tableId: view.tableId }));
    expect(await skip(ANA)).toMatchObject({ ok: false, error: "Only a player who is away can be skipped." });
    minutes(2);
    expect(await skip(CLEO)).toMatchObject({ ok: false, error: "Only the host can change this table." });
    const after = ok(await skip(ANA));
    expect(after.turnSeats).toEqual([2]);
    expect(saved().missed[1]).toBe(1);
  });

  it("any player may skip a host who is away, but no spectator", async () => {
    const view = await start();
    lay();
    const skip = (id: string) => as(id, () => actions.skipAwayPlayer({ tableId: view.tableId }));
    expect(await skip(BEN)).toMatchObject({ ok: false, error: "Only a player who is away can be skipped." });
    minutes(2);
    expect(await skip(DAN)).toMatchObject({ ok: false, error: "Take a seat at this table first." });
    expect(ok(await skip(BEN)).turnSeats).toEqual([1]);
    expect(saved().missed[0]).toBe(1);
  });

  it("an unwatched table loses one turn, not many", async () => {
    const view = await start({ timer: 30 });
    minutes(60);
    const after = await sync(who(0), view.tableId);
    expect(after.stateVersion).toBe(view.stateVersion + 1);
    expect(Date.parse(after.deadlineAt!)).toBe(m.now.getTime() + 30_000);
  });

  it("someone who resigned can neither play nor see the cards left behind", async () => {
    const view = await start();
    lay();
    const after = ok(await as(BEN, () => actions.resignTable({ tableId: view.tableId })));
    expect(uno(after)).toMatchObject({ hand: null, order: [0, 2] });
    expect(await send(BEN, after, { type: "CATCH" })).toMatchObject({ ok: false });
  });
});
