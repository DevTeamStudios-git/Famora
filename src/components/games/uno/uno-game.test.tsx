import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ skipAwayPlayer: vi.fn(), removeFromTable: vi.fn(), reactAtTable: vi.fn() }));
vi.mock("@/server/actions/game-tables", () => actions);

import type { TableControls } from "@/components/games/table/use-table";
import { UnoGame } from "@/components/games/uno/uno-game";
import type { TableSeat, TableView } from "@/lib/games/table";
import { UNO_DEFAULTS, type UnoView } from "@/lib/games/uno";

const seat = (n: number, extra: Partial<TableSeat> = {}): TableSeat => ({
  id: `seat${n}`, seat: n, name: ["Ada", "Ben", "Cleo"][n], avatar: null, imageUrl: null, isYou: n === 0, isHost: n === 0,
  ready: true, connected: true, left: false, score: 0, outcome: null, reaction: null, ...extra,
});
const uno = (extra: Partial<UnoView> = {}): UnoView => ({
  settings: UNO_DEFAULTS, phase: "PLAY", round: 1, order: [0, 1, 2], direction: 1, turn: 0, top: "R5", color: "R", pending: 0, drawPile: 80,
  counts: { 0: 3, 1: 7, 2: 1 }, hand: ["R1", "B2", "W"], playable: ["R1", "W"], drawn: null, uno: null, fourBy: null, reveal: null,
  lastRound: null, removable: [], events: [{ n: 1, seat: null, type: "ROUND", round: 1 }], ...extra,
});
const play = vi.fn();
const act = vi.fn(async (run: () => Promise<unknown>) => run());
function show(board: UnoView, view: Partial<TableView> = {}) {
  play.mockClear();
  const full = {
    tableId: "t", game: "UNO", status: "ACTIVE", stateVersion: 3, serverNow: new Date().toISOString(), role: "PLAYER", seat: 0, isHost: true,
    seats: [seat(0), seat(1), seat(2)], turnSeats: [board.turn], deadlineAt: null, result: null, board, ...view,
  } as unknown as TableView;
  render(<UnoGame table={{ view: full, play, act, busy: false, clock: { now: Date.now } } as unknown as TableControls} />);
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("the UNO table", () => {
  it("plays a card that fits and ignores one that does not", () => {
    show(uno());
    click("Blue 2");
    expect(play).not.toHaveBeenCalled();
    click("Red 1, can be played");
    expect(play).toHaveBeenCalledWith({ type: "PLAY", card: "R1", uno: false });
  });
  it("asks for a color before playing a Wild", () => {
    show(uno());
    click("Wild, can be played");
    expect(play).not.toHaveBeenCalled();
    click("Green");
    expect(play).toHaveBeenCalledWith({ type: "PLAY", card: "W", color: "G", uno: false });
  });
  it("calls UNO together with the second-to-last card", () => {
    show(uno({ hand: ["R1", "B2"], playable: ["R1"], counts: { 0: 2, 1: 7, 2: 7 } }));
    click("UNO!");
    click("Red 1, can be played");
    expect(play).toHaveBeenCalledWith({ type: "PLAY", card: "R1", uno: true });
  });
  it("asks whose hand a seven takes", () => {
    show(uno({ settings: { ...UNO_DEFAULTS, sevenZero: true }, hand: ["R7", "B2"], playable: ["R7"] }));
    click("Red 7, can be played");
    click(/Cleo/);
    expect(play).toHaveBeenCalledWith({ type: "PLAY", card: "R7", swap: 2, uno: false });
  });
  it("offers the answers to a Wild Draw Four", () => {
    show(uno({ phase: "DRAW_FOUR", fourBy: 2, playable: [] }));
    click("Challenge");
    expect(play).toHaveBeenCalledWith({ type: "CHALLENGE" });
  });
  it("lets you catch a forgotten call, even out of turn", () => {
    show(uno({ turn: 1, playable: [], uno: { seat: 2, called: false } }));
    click(/Cleo forgot/);
    expect(play).toHaveBeenCalledWith({ type: "CATCH" });
  });
  it("lets the host skip someone who is away", () => {
    show(uno({ turn: 1, playable: [] }), { seats: [seat(0), seat(1, { connected: false }), seat(2)] });
    click(/Ben is away/);
    expect(actions.skipAwayPlayer).toHaveBeenCalledWith({ tableId: "t" });
  });
  it("shows a spectator no hand and nothing to press but the sound", () => {
    show(uno({ hand: null, playable: [] }), { role: "SPECTATOR", seat: null, isHost: false });
    expect(screen.queryByRole("list", { name: "Your cards" })).toBeNull();
    expect(screen.getAllByRole("button").filter((button) => !(button as HTMLButtonElement).disabled)).toHaveLength(1);
  });
});
