import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ChessBoard } from "@/components/games/chess/chess-board";
import { kingSquare, positionsOf, squareName } from "@/lib/games/chess";

const base = { bottom: "w" as const, legal: [], onMove: () => {} };

describe("ChessBoard king effects", () => {
  it("trembles a king that is in check", () => {
    const moves = ["e2e4", "e7e5", "d1h5", "b8c6", "h5f7"];
    const position = positionsOf(moves)[moves.length];
    const checked = squareName(kingSquare(position.board, "b"));
    const { container } = render(
      <ChessBoard
        {...base}
        board={position.board}
        lastMove={moves[moves.length - 1]}
        checked={checked}
        checkmated={null}
      />,
    );
    expect(container.querySelectorAll(".chess-king-tremble")).toHaveLength(1);
    expect(container.querySelectorAll(".chess-king-burst")).toHaveLength(0);
    expect(container.querySelectorAll(".chess-shard")).toHaveLength(0);
  });

  it("bursts a checkmated king into chips", () => {
    const moves = ["f2f3", "e7e5", "g2g4", "d8h4"];
    const position = positionsOf(moves)[moves.length];
    const mated = squareName(kingSquare(position.board, "w"));
    const { container } = render(
      <ChessBoard
        {...base}
        board={position.board}
        lastMove={moves[moves.length - 1]}
        checked={mated}
        checkmated={mated}
      />,
    );
    expect(container.querySelectorAll(".chess-king-burst")).toHaveLength(1);
    expect(container.querySelectorAll(".chess-king-tremble")).toHaveLength(0);
    expect(container.querySelectorAll(".chess-shard").length).toBeGreaterThanOrEqual(12);
  });
});
