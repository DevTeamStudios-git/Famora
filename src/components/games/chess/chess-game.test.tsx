import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const cues = vi.hoisted(() => ({ playCue: vi.fn(), unlockAudio: vi.fn() }));
vi.mock("@/components/games/live/sounds", () => cues);
vi.mock("@/server/actions/game-tables", () => ({ reactAtTable: vi.fn() }));

import { ChessGame } from "@/components/games/chess/chess-game";
import type { TableControls } from "@/components/games/table/use-table";
import { captureOf, positionsOf } from "@/lib/games/chess";

// White's knight takes the queen on the last move.
const MOVES = ["e2e4", "d7d5", "e4d5", "d8d5", "b1c3", "a7a6", "c3d5"];
const SAN = ["e4", "d5", "exd5", "Qxd5", "Nc3", "a6", "Nxd5"];
const seat = (n: number, me: number) => ({
  id: `s${n}`, seat: n, name: ["Ada", "Ben"][n], avatar: null, imageUrl: null, isYou: n === me, isHost: n === 0,
  ready: true, connected: true, left: false, score: 0, outcome: null, reaction: null,
});
const at = (count: number, me = 0) => {
  const board = {
    settings: { time: "NONE", takebacks: true }, white: 0, black: 1, moves: MOVES.slice(0, count), san: SAN.slice(0, count),
    legal: [], clock: null, offer: null, can: { draw: false, takeback: false }, startedAt: "2026-01-01T00:00:00.000Z",
  };
  const view = { status: "ACTIVE", role: "PLAYER", seat: me, seats: [seat(0, me), seat(1, me)], deadlineAt: null, result: null, board };
  return <ChessGame table={{ view, play: vi.fn(), busy: false, clock: { now: Date.now } } as unknown as TableControls} />;
};
const effects = (name: string) => document.querySelectorAll(`[data-effect="${name}"]`).length;

describe("chess captures", () => {
  it("strikes lightning for the player who takes the queen, once per queen", () => {
    const { rerender } = render(at(6));
    expect(effects("capture") + effects("strike")).toBe(0);
    rerender(at(7));
    expect(effects("capture")).toBe(1);
    expect(effects("strike")).toBe(1);
    expect(cues.playCue).toHaveBeenLastCalledWith("strike", expect.anything());
  });
  it("shows the other player the capture without the lightning", () => {
    const { rerender } = render(at(6, 1));
    rerender(at(7, 1));
    expect(effects("capture")).toBe(1);
    expect(effects("strike")).toBe(0);
    expect(cues.playCue).toHaveBeenLastCalledWith("take", expect.anything());
  });
  it("does not replay the effects when a game is opened", () => {
    render(at(7));
    expect(effects("capture") + effects("strike")).toBe(0);
  });
  it("finds the pawn taken en passant beside the start square", () => {
    const before = positionsOf(["e2e4", "a7a6", "e4e5", "d7d5"])[4];
    expect(captureOf(before, "e5d6")).toEqual({ square: "d5", piece: { side: "b", kind: "p" } });
    expect(captureOf(before, "g1f3")).toBeNull();
  });
});
