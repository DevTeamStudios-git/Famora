import { describe, expect, it } from "vitest";
import { rankParticipants, winners } from "@/lib/games/leaderboard";

const p = (id: string, score: number, correctCount: number, totalResponseMs: number, previousRank?: number) => ({
  id,
  score,
  correctCount,
  totalResponseMs,
  previousRank,
});

describe("rankParticipants", () => {
  it("orders by points, then correct answers, then lower response time", () => {
    const ranked = rankParticipants([
      p("a", 3000, 3, 9000),
      p("b", 3000, 4, 9000),
      p("c", 3000, 4, 7000),
      p("d", 4000, 1, 99_000),
    ]);
    expect(ranked.map((r) => [r.id, r.rank])).toEqual([
      ["d", 1],
      ["c", 2],
      ["b", 3],
      ["a", 4],
    ]);
  });

  it("shares ranks for full ties and skips the next rank", () => {
    const ranked = rankParticipants([
      p("a", 2000, 2, 5000),
      p("b", 2000, 2, 5000),
      p("c", 1000, 1, 1000),
    ]);
    expect(ranked.map((r) => r.rank)).toEqual([1, 1, 3]);
    expect(ranked.map((r) => r.tied)).toEqual([true, true, false]);
    expect(winners(ranked).map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("reports position changes", () => {
    const ranked = rankParticipants([p("a", 100, 1, 1, 3), p("b", 50, 1, 1, 1), p("c", 10, 0, 0)]);
    expect(ranked.find((r) => r.id === "a")?.change).toBe(2);
    expect(ranked.find((r) => r.id === "b")?.change).toBe(-1);
    expect(ranked.find((r) => r.id === "c")?.change).toBeNull();
  });

  it("is stable for identical rows", () => {
    const rows = [p("z", 0, 0, 0), p("m", 0, 0, 0), p("a", 0, 0, 0)];
    expect(rankParticipants(rows).map((r) => r.id)).toEqual(["a", "m", "z"]);
    expect(rankParticipants([])).toEqual([]);
  });
});
