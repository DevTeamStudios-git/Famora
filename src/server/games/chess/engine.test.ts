import { Chess } from "chess.js";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { chessEngine, canStillMate, type ChessState } from "@/server/games/chess/engine";
import { kingSquare, lead, positionsOf, squareIndex, squareName, toPgn, type ChessMove, type ChessSettings, type ChessView } from "@/lib/games/chess";
import type { Step } from "@/server/games/tables/engine";

const WHITE = 0;
const BLACK = 1;
const T0 = Date.parse("2026-12-23T12:00:00.000Z");
const MIN = 60_000;

/** Plays a game on its own clock and remembers the last step. */
class Game {
  now = T0;
  last: Step<ChessState>;
  constructor(settings: Partial<ChessSettings> = {}) {
    this.last = chessEngine.start([0, 1], { color: "WHITE", ...settings }, this.ctx(), WHITE);
  }
  ctx() {
    return { now: new Date(this.now), randomInt: () => 0 };
  }
  get turn() {
    return this.last.turnSeats[0];
  }
  do(seat: number, move: ChessMove) {
    this.last = chessEngine.move(this.last.state, seat, move, this.ctx());
    return this;
  }
  play(moves: string) {
    for (const uci of moves.trim().split(/\s+/)) this.do(this.turn, { type: "MOVE", uci });
    return this;
  }
  view(seat: number | null = this.turn) {
    return chessEngine.view(this.last.state, seat, new Date(this.now)) as ChessView;
  }
}
const fails = (run: () => unknown, message: string) => expect(run).toThrow(message);
const NOT_ALLOWED = "That move isn't allowed.";

describe("special moves", () => {
  it("castles on both sides", () => {
    const game = new Game().play("e2e4 e7e5 g1f3 b8c6 f1c4 d7d6 e1g1 c8g4 a2a3 d8d7 b2b4");
    expect(game.view().san[6]).toBe("O-O");
    expect(game.view().legal).toContain("e8c8");
    game.play("e8c8");
    expect(game.view().san.at(-1)).toBe("O-O-O");
  });

  it("refuses castling after the king has moved, or through check", () => {
    const moved = new Game().play("e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 e1e2 a7a6 e2e1 a6a5");
    expect(moved.view().legal).not.toContain("e1g1");
    fails(() => moved.play("e1g1"), NOT_ALLOWED);
    // The bishop on a6 looks at f1.
    const through = new Game().play("e2e4 b7b6 g1f3 c8a6 f1a6 b8a6 d2d3 a6b4 a2a3 b4d3 c2d3 d8c8 h2h3 c8a6 b2b3 a6d3");
    fails(() => through.play("e1g1"), NOT_ALLOWED);
  });

  it("takes en passant, only straight away", () => {
    const now = new Game().play("e2e4 a7a6 e4e5 d7d5 e5d6");
    expect(now.view().san.at(-1)).toBe("exd6");
    const late = new Game().play("e2e4 a7a6 e4e5 d7d5 a2a3 a6a5");
    fails(() => late.play("e5d6"), NOT_ALLOWED);
  });

  it("promotes to the chosen piece, and insists on a choice", () => {
    const ready = "a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 h7h6";
    for (const [letter, name] of [["q", "Q"], ["r", "R"], ["b", "B"], ["n", "N"]])
      expect(new Game().play(`${ready} b7a8${letter}`).view().san.at(-1)).toBe(`bxa8=${name}`);
    fails(() => new Game().play(`${ready} b7a8`), NOT_ALLOWED);
    fails(() => new Game().play("e2e4q"), NOT_ALLOWED);
  });

  it("must answer check, and a pinned piece stays put", () => {
    const check = new Game().play("e2e4 f7f6 d2d4 g7g5 d1h5");
    expect(check.last.result).toEqual({ reason: "CHECKMATE", winners: [WHITE] });
    const answer = new Game().play("e2e4 e7e5 d2d4 f8b4");
    fails(() => answer.play("a2a3"), NOT_ALLOWED);
    answer.play("c2c3");
    const pinned = new Game().play("d2d4 e7e6 b1c3 f8b4 a2a3 a7a6");
    fails(() => pinned.play("c3e4"), NOT_ALLOWED);
  });
});

describe("how games end", () => {
  it("fool's mate: Black wins", () => {
    const game = new Game().play("f2f3 e7e5 g2g4 d8h4");
    expect(game.last.result).toEqual({ reason: "CHECKMATE", winners: [BLACK] });
    expect(game.last.deadlineAt).toBeNull();
    expect(game.view().legal).toEqual([]);
  });

  it("stalemate", () => {
    const game = new Game().play(
      "e2e3 a7a5 d1h5 a8a6 h5a5 h7h5 h2h4 a6h6 a5c7 f7f6 c7d7 e8f7 d7b7 d8d3 b7b8 d3h7 b8c8 f7g6 c8e6",
    );
    expect(game.last.result).toEqual({ reason: "STALEMATE", winners: [] });
  });

  it("the third time a position comes up, not the second", () => {
    const loop = "g1f3 g8f6 f3g1 f6g8";
    const game = new Game().play(loop);
    expect(game.last.result).toBeNull();
    game.play("g1f3 g8f6 f3g1");
    expect(game.last.result).toBeNull();
    expect(game.play("f6g8").last.result).toEqual({ reason: "REPETITION", winners: [] });
  });

  it("does not count positions with different castling rights as the same", () => {
    // The rook's trip gives up castling, so the start position never returns.
    const game = new Game().play("h2h4 h7h5 h1h2 h8h7 h2h1 h7h8 h1h2 h8h7 h2h1 h7h8");
    expect(game.last.result).toBeNull();
    expect(game.play("h1h2 h8h7").last.result).toEqual({ reason: "REPETITION", winners: [] });
  });

  it("fifty moves each without a capture or a pawn move", () => {
    // Pieces wander in the open without repeating a position three times.
    const opening = "e2e4 e7e5 d2d4 d7d5 a2a4 a7a5 h2h4 h7h5";
    const game = new Game().play(opening);
    const chess = new Chess();
    for (const move of opening.split(" ")) chess.move({ from: move.slice(0, 2), to: move.slice(2) });
    let quiet = 0;
    let seed = 7;
    while (!game.last.result && quiet < 101) {
      const choices = chess.moves({ verbose: true }).filter((move) => !move.captured && move.piece !== "p");
      let move;
      do {
        seed = (seed * 16807) % 2147483647;
        [move] = choices.splice(seed % choices.length, 1);
        chess.move(move);
        if (!chess.isThreefoldRepetition() && !chess.isStalemate() && !chess.isCheckmate()) break;
        chess.undo();
      } while (choices.length);
      game.play(move.from + move.to);
      quiet++;
      if (quiet < 100) expect(game.last.result).toBeNull();
    }
    expect(quiet).toBe(100);
    expect(game.last.result).toEqual({ reason: "FIFTY_MOVES", winners: [] });
  }, 30_000);

  it("resigning gives the other side the win", () => {
    const game = new Game({ time: "5+0" }).play("e2e4");
    const step = chessEngine.leave(game.last.state, WHITE, game.ctx());
    expect(step.result).toEqual({ reason: "RESIGN", winners: [BLACK] });
    expect(step.deadlineAt).toBeNull();
  });
});

describe("who could still give mate when a flag falls", () => {
  const can = (fen: string) => canStillMate(new Chess(fen), "w");
  it.each([
    ["a lone king", "4k3/8/8/8/8/8/q7/4K3 w - - 0 1", false],
    ["a knight against a queen", "4k3/8/8/8/8/8/q7/3NK3 w - - 0 1", false],
    ["a knight against a pawn", "4k3/p7/8/8/8/8/8/3NK3 w - - 0 1", true],
    ["a bishop against a rook", "4k3/r7/8/8/8/8/8/2B1K3 w - - 0 1", false],
    ["a bishop against a knight", "4k3/n7/8/8/8/8/8/2B1K3 w - - 0 1", true],
    ["bishops on both shades", "4k3/8/8/8/8/8/8/2B1KB2 w - - 0 1", true],
    ["two knights", "4k3/8/8/8/8/8/8/1N2K1N1 w - - 0 1", true],
    ["a pawn", "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", true],
  ])("%s", (_name, fen, expected) => expect(can(fen)).toBe(expected));
});

describe("clock", () => {
  it("runs only for the side to move and adds the increment", () => {
    const game = new Game({ time: "10+5" });
    expect(game.last.deadlineAt?.getTime()).toBe(T0 + 10 * MIN);
    game.now += 20_000;
    game.play("e2e4");
    expect(game.last.state.clock).toEqual({ w: 10 * MIN - 15_000, b: 10 * MIN });
    expect(game.last.deadlineAt?.getTime()).toBe(game.now + 10 * MIN);
    game.now += 60_000;
    game.play("e7e5");
    expect(game.last.state.clock).toEqual({ w: 10 * MIN - 15_000, b: 9 * MIN + 5_000 });
  });

  it("a fallen flag loses", () => {
    const game = new Game({ time: "5+0" }).play("e2e4");
    game.now += 5 * MIN;
    const step = chessEngine.timeout(game.last.state, game.ctx());
    expect(step.result).toEqual({ reason: "TIMEOUT", winners: [WHITE] });
    expect(step.state.clock).toEqual({ w: 5 * MIN, b: 0 });
  });

  it("gives days for each move, or no limit at all", () => {
    const days = new Game({ time: "DAYS_3" });
    days.now += 2 * 24 * 60 * MIN;
    days.play("e2e4");
    expect(days.last.deadlineAt?.getTime()).toBe(days.now + 3 * 24 * 60 * MIN);
    expect(new Game().play("e2e4").last.deadlineAt).toBeNull();
  });

  it("an offer or a refusal does not touch the clock", () => {
    const game = new Game({ time: "5+0" }).play("e2e4 e7e5");
    const before = game.last.deadlineAt;
    game.now += 9_000;
    game.do(BLACK, { type: "OFFER", kind: "DRAW" });
    game.now += 9_000;
    game.do(WHITE, { type: "ANSWER", accept: false });
    expect(game.last.deadlineAt).toEqual(before);
  });
});

describe("draw offers and takebacks", () => {
  it("agrees a draw, even while the other side is thinking", () => {
    const game = new Game().play("e2e4 e7e5").do(WHITE, { type: "OFFER", kind: "DRAW" }).play("g1f3");
    expect(game.view(BLACK).offer).toEqual({ kind: "DRAW", seat: WHITE });
    game.do(BLACK, { type: "ANSWER", accept: true });
    expect(game.last.result).toEqual({ reason: "AGREEMENT", winners: [] });
  });

  it("two offers are an agreement; playing on is a refusal", () => {
    const both = new Game().play("e2e4 e7e5").do(WHITE, { type: "OFFER", kind: "DRAW" }).do(BLACK, { type: "OFFER", kind: "DRAW" });
    expect(both.last.result?.reason).toBe("AGREEMENT");
    const on = new Game().play("e2e4 e7e5").do(BLACK, { type: "OFFER", kind: "DRAW" }).play("g1f3");
    expect(on.view().offer).toBeNull();
  });

  it("nobody answers their own offer or keeps asking", () => {
    const game = new Game().play("e2e4 e7e5").do(WHITE, { type: "OFFER", kind: "DRAW" });
    fails(() => game.do(WHITE, { type: "ANSWER", accept: true }), "There is nothing to answer.");
    game.do(BLACK, { type: "ANSWER", accept: false });
    expect(game.view(WHITE).can.draw).toBe(false);
    fails(() => game.do(WHITE, { type: "OFFER", kind: "DRAW" }), "You can't ask that right now.");
    expect(game.play("g1f3 b8c6").view(WHITE).can.draw).toBe(true);
  });

  it("takes back one move, or both when the other side has replied", () => {
    const one = new Game().play("e2e4 e7e5 g1f3").do(WHITE, { type: "OFFER", kind: "TAKEBACK" }).do(BLACK, { type: "ANSWER", accept: true });
    expect(one.view().moves).toEqual(["e2e4", "e7e5"]);
    expect(one.turn).toBe(WHITE);
    const two = new Game().play("e2e4 e7e5 g1f3 b8c6").do(WHITE, { type: "OFFER", kind: "TAKEBACK" }).do(BLACK, { type: "ANSWER", accept: true });
    expect(two.view().moves).toEqual(["e2e4", "e7e5"]);
  });

  it("a takeback gives no time back", () => {
    const game = new Game({ time: "5+0" });
    game.now += 30_000;
    game.play("e2e4");
    game.now += 10_000;
    game.do(WHITE, { type: "OFFER", kind: "TAKEBACK" }).do(BLACK, { type: "ANSWER", accept: true });
    expect(game.last.state.clock).toEqual({ w: 5 * MIN - 30_000, b: 5 * MIN - 10_000 });
    expect(game.last.deadlineAt?.getTime()).toBe(game.now + 5 * MIN - 30_000);
  });

  it("refuses takebacks when the table does not allow them, or with nothing to undo", () => {
    fails(() => new Game({ takebacks: false }).play("e2e4").do(WHITE, { type: "OFFER", kind: "TAKEBACK" }), "You can't ask that right now.");
    fails(() => new Game().play("e2e4").do(BLACK, { type: "OFFER", kind: "TAKEBACK" }), "You can't ask that right now.");
  });
});

describe("options and views", () => {
  it("gives the host the colour they chose, and swaps for a rematch", () => {
    const start = (color: string, host: number, coin = 0) =>
      chessEngine.start([0, 1], { color }, { now: new Date(T0), randomInt: () => coin }, host).state;
    expect(start("WHITE", 1)).toMatchObject({ white: 1, black: 0 });
    expect(start("BLACK", 0)).toMatchObject({ white: 1, black: 0 });
    expect(start("RANDOM", 0, 1)).toMatchObject({ white: 1, black: 0 });
    expect(chessEngine.rematch!(start("WHITE", 0), 0)).toMatchObject({ color: "BLACK" });
    expect(chessEngine.rematch!(start("WHITE", 0), 1)).toMatchObject({ color: "WHITE" });
  });

  it("replaces invalid options with the usual ones", () => {
    expect(chessEngine.parseSettings({ color: "PINK", time: "1+0", takebacks: "yes", extra: 1 })).toEqual({
      color: "RANDOM",
      time: "NONE",
      takebacks: true,
    });
  });

  it("sends legal moves only to the player who is to move", () => {
    const game = new Game();
    expect(game.view(WHITE).legal).toHaveLength(20);
    expect(game.view(BLACK).legal).toEqual([]);
    expect(game.view(null).legal).toEqual([]);
    expect(game.view(null).can).toEqual({ draw: false, takeback: false });
  });

  it.each([null, {}, { type: "MOVE" }, { type: "MOVE", uci: "e2e9" }, { type: "MOVE", uci: "O-O" }, { type: "OFFER", kind: "WIN" }])(
    "refuses a malformed move: %j",
    (raw) => fails(() => chessEngine.parseMove(raw), NOT_ALLOWED),
  );
});

describe("the app's own board", () => {
  it("follows random games exactly as the rules library does", () => {
    let seed = 42;
    const next = (max: number) => ((seed = (seed * 16807) % 2147483647), seed % max);
    const seen = new Set<string>();
    for (let round = 0; round < 10; round++) {
      const chess = new Chess();
      const moves: string[] = [];
      while (!chess.isGameOver() && moves.length < 120) {
        const legal = chess.moves({ verbose: true });
        const special = legal.filter((move) => move.isEnPassant() || move.isKingsideCastle() || move.isQueensideCastle() || move.promotion);
        const move = special.length ? special[next(special.length)] : legal[next(legal.length)];
        for (const flag of move.flags) seen.add(flag);
        chess.move(move);
        moves.push(move.from + move.to + (move.promotion ?? ""));
      }
      const board = positionsOf(moves).at(-1)!.board;
      const text = board.map((piece) => (piece ? (piece.side === "w" ? piece.kind.toUpperCase() : piece.kind) : ".")).join("");
      const expected = chess.board().flat().map((piece) => (piece ? (piece.color === "w" ? piece.type.toUpperCase() : piece.type) : ".")).join("");
      expect(text).toBe(expected);
    }
    expect([...seen].sort().join("")).toBe("bceknpq");
  }, 30_000);

  it("names squares, finds kings and lists captures", () => {
    expect([squareName(0), squareName(63), squareIndex("e4")]).toEqual(["a8", "h1", 36]);
    const last = positionsOf(["e2e4", "d7d5", "e4d5", "d8d5"]).at(-1)!;
    expect(last.taken).toEqual({ w: ["p"], b: ["p"] });
    expect(squareName(kingSquare(last.board, "b"))).toBe("e8");
    expect(lead(positionsOf(["e2e4", "d7d5", "e4d5"]).at(-1)!.board, "w")).toBe(1);
  });

  it("writes a PGN other programs can read, whatever the names", () => {
    const view = new Game().play("e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7").view();
    const pgn = toPgn({ white: 'Eve"]\n[Result "0-1', black: "Zoë", startedAt: view.startedAt, san: view.san, result: "*" });
    const chess = new Chess();
    chess.loadPgn(pgn);
    expect(chess.history()).toEqual(view.san);
    expect(chess.getHeaders()).toMatchObject({ Result: "*", Date: "2026.12.23", Black: "Zoë" });
    expect(pgn.split("\n").every((line) => line.length < 80)).toBe(true);
  });
});
