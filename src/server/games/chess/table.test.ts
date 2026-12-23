import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Real chess through the real actions, on the in-memory database.

const m = vi.hoisted(() => ({
  now: new Date("2026-12-23T12:00:00.000Z"),
  memberId: "",
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: null as any,
}));
const FAMILY = "00000000-0000-4000-8000-000000000001";
const [ANA, BEN, CLEO] = [1, 2, 3].map((n) => `00000000-0000-4000-8000-0000000000a${n}`);

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getT: async () => (key: string) => key }));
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
import type { ChessView } from "@/lib/games/chess";
import type { TableView } from "@/lib/games/table";
import { createTestDb } from "@/server/games/tables/testing";
import { playableTableGames } from "@/server/games/tables/engine";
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
const chess = (view: TableView) => view.board as ChessView;
const send = (who: string, view: TableView, move: unknown, moveId = randomUUID()) =>
  as(who, () => actions.makeMove({ tableId: view.tableId, expectedVersion: view.stateVersion, moveId, move }));
const uci = (move: string) => ({ type: "MOVE", uci: move });

async function start(settings: Record<string, unknown> = {}) {
  const { tableId } = ok(await as(ANA, () => actions.createTable({ game: "CHESS", settings: { color: "WHITE", ...settings } })));
  ok(await as(BEN, () => actions.joinTable({ tableId })));
  ok(await as(BEN, () => actions.setReady({ tableId, ready: true })));
  return ok(await as(ANA, () => actions.startTable({ tableId })));
}

beforeEach(() => {
  m.now = new Date("2026-12-23T12:00:00.000Z");
  m.db = createTestDb({ now: () => m.now });
  for (const [id, name] of [[ANA, "Ana"], [BEN, "Ben"], [CLEO, "Cleo"]])
    m.db.data.familyMember.push({
      id, userId: `user-${id}`, familyId: FAMILY, status: "ACTIVE", internalRole: "MEMBER", grants: [],
      user: { displayName: name, avatarUrl: null }, playerAvatar: null,
    });
});

describe("chess at a table", () => {
  it("can be played, unlike UNO", async () => {
    expect(playableTableGames()).toEqual(["CHESS"]);
    expect(await as(ANA, () => actions.createTable({ game: "UNO" }))).toMatchObject({ ok: false });
  });

  it("plays a whole game to checkmate and records the result", async () => {
    let view = await start();
    for (const [who, move] of [[ANA, "f2f3"], [BEN, "e7e5"], [ANA, "g2g4"], [BEN, "d8h4"]]) view = ok(await send(who, view, uci(move)));
    expect(view).toMatchObject({ status: "FINISHED", result: { reason: "CHECKMATE", winners: [1] }, turnSeats: [] });
    expect(view.seats.map((seat) => seat.outcome)).toEqual(["LOSS", "WIN"]);
    expect(chess(view).san).toEqual(["f3", "e5", "g4", "Qh4#"]);
    // It stays there to be replayed.
    expect(chess(await sync(ANA, view.tableId)).moves).toHaveLength(4);
  });

  it("refuses illegal and out-of-turn moves without changing anything", async () => {
    const view = await start();
    expect(await send(ANA, view, uci("e2e5"))).toMatchObject({ ok: false, error: "That move isn't allowed." });
    expect(await send(BEN, view, uci("e7e5"))).toMatchObject({ ok: false, error: "It isn't your turn." });
    expect(await send(CLEO, view, uci("e2e4"))).toMatchObject({ ok: false });
    expect((await sync(ANA, view.tableId)).stateVersion).toBe(view.stateVersion);
  });

  it("applies one of two simultaneous moves, and a repeated one once", async () => {
    const view = await start();
    m.memberId = ANA;
    const results = await Promise.all([send(ANA, view, uci("e2e4")), send(ANA, view, uci("d2d4"))]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toMatchObject({ reason: "STALE" });
    const after = await sync(BEN, view.tableId);
    expect(chess(after).moves).toHaveLength(1);
    const id = randomUUID();
    ok(await send(BEN, after, uci("e7e5"), id));
    expect(chess(ok(await send(BEN, after, uci("e7e5"), id))).moves).toHaveLength(2);
  });

  it("comes back to the same game after a long break", async () => {
    let view = await start();
    view = ok(await send(ANA, view, uci("e2e4")));
    m.now = new Date(m.now.getTime() + 40 * 24 * 3_600_000);
    const back = await sync(BEN, view.tableId);
    expect(back).toMatchObject({ status: "ACTIVE", turnSeats: [1], stateVersion: view.stateVersion });
    expect(chess(back).legal).toContain("e7e5");
  });

  it("a move sent after the flag fell loses on time", async () => {
    let view = await start({ time: "5+0" });
    view = ok(await send(ANA, view, uci("e2e4")));
    m.now = new Date(m.now.getTime() + 5 * 60_000);
    expect(await send(BEN, view, uci("e7e5"))).toMatchObject({ ok: false, reason: "STALE" });
    const over = await sync(ANA, view.tableId);
    expect(over).toMatchObject({ status: "FINISHED", result: { reason: "TIMEOUT", winners: [0] } });
    expect(chess(over).moves).toHaveLength(1);
  });

  it("lets a player answer an offer out of turn, but not a spectator", async () => {
    let view = await start();
    for (const [who, move] of [[ANA, "e2e4"], [BEN, "e7e5"]]) view = ok(await send(who, view, uci(move)));
    view = ok(await send(ANA, view, { type: "OFFER", kind: "DRAW" }));
    expect(view.turnSeats).toEqual([0]);
    expect(await send(CLEO, view, { type: "ANSWER", accept: true })).toMatchObject({ ok: false });
    const seen = await sync(CLEO, view.tableId);
    expect(seen.role).toBe("SPECTATOR");
    expect(chess(seen).legal).toEqual([]);
    view = ok(await send(BEN, view, { type: "ANSWER", accept: true }));
    expect(view.seats.map((seat) => seat.outcome)).toEqual(["DRAW", "DRAW"]);
  });

  it("offers a rematch with the colours swapped", async () => {
    const view = await start({ time: "10+5" });
    ok(await as(ANA, () => actions.resignTable({ tableId: view.tableId })));
    const { tableId } = ok(await as(BEN, () => actions.rematchTable({ tableId: view.tableId })));
    expect((await sync(BEN, tableId)).settings).toEqual({ color: "WHITE", time: "10+5", takebacks: true });
  });
});
