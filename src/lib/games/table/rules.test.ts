import { describe, expect, it } from "vitest";

import { AWAY_AFTER_MS, HOST_GONE_AFTER_MS, freeSeat, hostIsGone, isNewerView, newMoveId, nextHost, sortForHub, startBlock } from "./index";

const now = new Date("2026-12-23T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const seat = (memberId: string, number: number, ready = false, seen = 0) => ({ memberId, seat: number, ready, lastSeenAt: ago(seen) });

describe("lobby rules", () => {
  it("starts only with enough players who are all ready", () => {
    expect(startBlock("CHESS", [seat("a", 0)], "a")).toBe("NEED_PLAYERS");
    expect(startBlock("CHESS", [seat("a", 0), seat("b", 1)], "a")).toBe("NOT_READY");
    expect(startBlock("CHESS", [seat("a", 0), seat("b", 1, true)], "a")).toBeNull();
  });

  it("gives out the lowest free seat", () => {
    expect(freeSeat([{ seat: 0 }, { seat: 2 }], 4)).toBe(1);
    expect(freeSeat([{ seat: 0 }, { seat: 1 }], 2)).toBeNull();
  });

  it("hands hosting to someone who is there", () => {
    const seats = [seat("a", 0), seat("b", 1, false, AWAY_AFTER_MS + 1), seat("c", 2)];
    expect(nextHost(seats, "a", now)).toBe("c");
    expect(nextHost(seats.slice(0, 2), "a", now)).toBe("b");
    expect(nextHost(seats.slice(0, 1), "a", now)).toBeNull();
  });

  it("only replaces a host who has been gone for a while", () => {
    expect(hostIsGone([seat("a", 0, false, HOST_GONE_AFTER_MS)], "a", now)).toBe(false);
    expect(hostIsGone([seat("a", 0, false, HOST_GONE_AFTER_MS + 1)], "a", now)).toBe(true);
    expect(hostIsGone([seat("b", 0)], "a", now)).toBe(true);
  });
});

describe("keeping screens in order", () => {
  const view = (stateVersion: number, seconds: number) => ({ stateVersion, serverNow: new Date(seconds * 1000).toISOString() });
  it("never goes back to an older view", () => {
    expect(isNewerView(view(1, 1), null)).toBe(true);
    expect(isNewerView(view(2, 1), view(1, 5))).toBe(true);
    expect(isNewerView(view(1, 9), view(2, 5))).toBe(false);
    expect(isNewerView(view(2, 4), view(2, 5))).toBe(false);
    expect(isNewerView(view(2, 5), view(2, 5))).toBe(true);
  });
  it("puts your turn first", () => {
    const list = [
      { id: 1, yourTurn: false, status: "LOBBY" },
      { id: 2, yourTurn: false, status: "ACTIVE" },
      { id: 3, yourTurn: true, status: "ACTIVE" },
    ];
    expect(sortForHub(list).map((x) => x.id)).toEqual([3, 2, 1]);
  });
});

it("makes a valid, different ID for every move", () => {
  const ids = Array.from({ length: 200 }, newMoveId);
  expect(new Set(ids).size).toBe(200);
  for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
