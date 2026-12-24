import { describe, expect, it } from "vitest";

import { clockText, describeMove, positionsOf, timeLeftText, toPgn } from "@/lib/games/chess";

const t = (key: string, values: Record<string, string | number> = {}) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));

/** The last move of a game, in words. */
const said = (moves: string, san: string) => {
  const list = moves.split(" ");
  return describeMove(positionsOf(list)[list.length - 1], list[list.length - 1], san, t);
};

describe("moves in words", () => {
  it("names the piece and both squares", () => {
    expect(said("g1f3", "Nf3")).toBe("White knight, g1 to f3");
  });
  it("says captures, castling, promotion, check and mate", () => {
    expect(said("e2e4 d7d5 e4d5", "exd5")).toBe("White pawn, e4 to d5, takes a piece");
    expect(said("g1f3 g8f6 g2g3 g7g6 f1g2 f8g7 e1g1", "O-O")).toBe("White king, castling");
    expect(said("a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 h7h6 b7a8n", "bxa8=N")).toBe(
      "White pawn, b7 to a8, takes a piece, promotion: White knight",
    );
    expect(said("e2e4 e7e5 d1h5 b8c6 h5f7", "Qxf7+")).toMatch(/, check$/);
    expect(said("f2f3 e7e5 g2g4 d8h4", "Qh4#")).toBe("Black queen, d8 to h4, checkmate");
  });
});

it("shows a clock, or days and hours for slow games", () => {
  expect(clockText(65_000)).toBe("1:05");
  expect(timeLeftText(65_000, t)).toBe("1:05");
  expect(timeLeftText(52 * 3_600_000, t)).toBe("2 d 4 h");
});

it("writes a PGN other chess programs can read", async () => {
  const { Chess } = await import("chess.js");
  const chess = new Chess();
  chess.loadPgn(toPgn({ white: 'Ada "A"', black: "Ben", startedAt: "2026-12-23T10:00:00.000Z", san: ["f3", "e5", "g4", "Qh4#"], result: "0-1" }));
  expect(chess.isCheckmate()).toBe(true);
  expect(chess.history()).toEqual(["f3", "e5", "g4", "Qh4#"]);
});
