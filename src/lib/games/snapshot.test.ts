import { describe, expect, it } from "vitest";
import { createSeededRandom } from "@/lib/games/random";
import { DEFAULT_GAME_SETTINGS } from "@/lib/games/settings";
import { buildSessionSnapshot, type SourceQuestion } from "@/lib/games/snapshot";

const question = (id: string, position: number, type: SourceQuestion["type"] = "SINGLE_CHOICE"): SourceQuestion => ({
  id,
  type,
  prompt: `Question ${id}`,
  explanation: null,
  imagePath: null,
  timeLimitSeconds: 30,
  points: 1000,
  position,
  options: ["a", "b", "c", "d"].slice(0, type === "TRUE_FALSE" ? 2 : 4).map((o, i) => ({
    id: `${id}-${o}`,
    text: o.toUpperCase(),
    isCorrect: i === 1,
    position: i,
  })),
});

const quiz = Array.from({ length: 8 }, (_, i) => question(`q${i}`, i));

describe("buildSessionSnapshot", () => {
  it("keeps the authored order without shuffling", () => {
    const snapshot = buildSessionSnapshot([...quiz].reverse(), DEFAULT_GAME_SETTINGS, createSeededRandom(1));
    expect(snapshot.map((q) => q.sourceQuestionId)).toEqual(quiz.map((q) => q.id));
    expect(snapshot.map((q) => q.position)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(snapshot[0].options.map((o) => o.sourceOptionId)).toEqual(["q0-a", "q0-b", "q0-c", "q0-d"]);
  });

  it("shuffles once, preserving source ids and correctness", () => {
    const settings = { ...DEFAULT_GAME_SETTINGS, shuffleQuestions: true, shuffleAnswers: true };
    const a = buildSessionSnapshot(quiz, settings, createSeededRandom(99));
    const b = buildSessionSnapshot(quiz, settings, createSeededRandom(99));
    expect(a).toEqual(b); // deterministic for a given seed
    expect(a.map((q) => q.sourceQuestionId)).not.toEqual(quiz.map((q) => q.id));
    expect([...a.map((q) => q.sourceQuestionId)].sort()).toEqual(quiz.map((q) => q.id).sort());
    for (const q of a) {
      const correct = q.options.filter((o) => o.isCorrect).map((o) => o.sourceOptionId);
      expect(correct).toEqual([`${q.sourceQuestionId}-b`]);
      expect(q.options.map((o) => o.position)).toEqual([0, 1, 2, 3]);
    }
  });

  it("never shuffles true/false answers and applies the global timer", () => {
    const settings = { ...DEFAULT_GAME_SETTINGS, shuffleAnswers: true, timerMode: "GLOBAL" as const, timerSeconds: 15 };
    const [tf] = buildSessionSnapshot([question("tf", 0, "TRUE_FALSE")], settings, createSeededRandom(5));
    expect(tf.options.map((o) => o.text)).toEqual(["A", "B"]);
    expect(tf.timeLimitSeconds).toBe(15);
  });
});
