import { describe, expect, it } from "vitest";
import {
  MAX_POINTS_PER_ANSWER,
  applyQuestionResult,
  isAnswerCorrect,
  personalStats,
  scoreAnswer,
  scoringRules,
  type ParticipantTotals,
} from "@/lib/games/scoring";
import { DEFAULT_GAME_SETTINGS, type GameSettings } from "@/lib/games/settings";

const rules = (patch: Partial<GameSettings> = {}) =>
  scoringRules({ ...DEFAULT_GAME_SETTINGS, ...patch });

const base = {
  isCorrect: true,
  questionPoints: 1000,
  timeLimitMs: 20_000,
  streakBefore: 0,
};

describe("scoreAnswer", () => {
  it("gives zero for incorrect answers", () => {
    expect(scoreAnswer({ ...base, isCorrect: false, responseMs: 0, rules: rules() }).points).toBe(0);
  });

  it("standard mode rewards speed, decreasing with remaining time", () => {
    const r = rules({ scoringMode: "STANDARD" });
    const instant = scoreAnswer({ ...base, responseMs: 0, rules: r });
    const half = scoreAnswer({ ...base, responseMs: 10_000, rules: r });
    const last = scoreAnswer({ ...base, responseMs: 20_000, rules: r });
    expect(instant.points).toBe(1500);
    expect(half.points).toBe(1250);
    expect(last.points).toBe(1000);
    expect(instant.speedBonus).toBeGreaterThan(half.speedBonus);
    expect(half.speedBonus).toBeGreaterThan(last.speedBonus);
  });

  it("clamps impossible timings instead of inflating scores", () => {
    const r = rules();
    expect(scoreAnswer({ ...base, responseMs: -50_000, rules: r }).points).toBe(1500);
    expect(scoreAnswer({ ...base, responseMs: 999_999, rules: r }).points).toBe(1000);
    expect(scoreAnswer({ ...base, responseMs: Number.NaN, rules: r }).points).toBe(1500);
    expect(scoreAnswer({ ...base, timeLimitMs: 0, responseMs: 0, rules: r }).points).toBe(1500);
    expect(scoreAnswer({ ...base, questionPoints: 1e9, responseMs: 0, rules: r }).points).toBe(3000);
  });

  it("classic and relaxed modes give fixed points", () => {
    for (const scoringMode of ["CLASSIC", "RELAXED"] as const) {
      const r = rules({ scoringMode });
      expect(scoreAnswer({ ...base, responseMs: 0, rules: r }).points).toBe(1000);
      expect(scoreAnswer({ ...base, responseMs: 19_000, rules: r }).points).toBe(1000);
    }
  });

  it("custom mode uses base, speed and streak settings", () => {
    const r = rules({
      scoringMode: "CUSTOM",
      customBasePoints: 500,
      customSpeedBonusPercent: 100,
      customStreakBonusPoints: 50,
      customStreakCap: 3,
    });
    expect(scoreAnswer({ ...base, responseMs: 0, streakBefore: 0, rules: r })).toEqual({
      points: 1000,
      basePoints: 500,
      speedBonus: 500,
      streakBonus: 0,
    });
    expect(scoreAnswer({ ...base, responseMs: 20_000, streakBefore: 2, rules: r }).streakBonus).toBe(100);
    // Capped streak bonus
    expect(scoreAnswer({ ...base, responseMs: 20_000, streakBefore: 50, rules: r }).streakBonus).toBe(150);
  });

  it("never exceeds the per-answer ceiling", () => {
    const r = { basePointsOverride: 1e9, speedBonusRatio: 50, streakBonusPoints: 1e9, streakCap: 1e9 };
    const result = scoreAnswer({ ...base, responseMs: 0, streakBefore: 1e9, rules: r });
    expect(result.points).toBeLessThanOrEqual(MAX_POINTS_PER_ANSWER);
  });
});

describe("isAnswerCorrect", () => {
  it("requires exactly one selection for single choice and true/false", () => {
    expect(isAnswerCorrect("SINGLE_CHOICE", ["a"], ["a"])).toBe(true);
    expect(isAnswerCorrect("SINGLE_CHOICE", ["b"], ["a"])).toBe(false);
    expect(isAnswerCorrect("SINGLE_CHOICE", ["a", "b"], ["a"])).toBe(false);
    expect(isAnswerCorrect("TRUE_FALSE", ["t"], ["t"])).toBe(true);
    expect(isAnswerCorrect("TRUE_FALSE", [], ["t"])).toBe(false);
  });

  it("requires the exact correct set for multiple select", () => {
    expect(isAnswerCorrect("MULTIPLE_SELECT", ["a", "c"], ["c", "a"])).toBe(true);
    expect(isAnswerCorrect("MULTIPLE_SELECT", ["a"], ["a", "c"])).toBe(false);
    expect(isAnswerCorrect("MULTIPLE_SELECT", ["a", "b", "c"], ["a", "c"])).toBe(false);
    expect(isAnswerCorrect("MULTIPLE_SELECT", ["a", "a"], ["a"])).toBe(false);
    expect(isAnswerCorrect("MULTIPLE_SELECT", [], [])).toBe(false);
  });
});

describe("streaks and totals", () => {
  const zero: ParticipantTotals = {
    score: 0,
    correctCount: 0,
    incorrectCount: 0,
    answeredCount: 0,
    streak: 0,
    maxStreak: 0,
    totalResponseMs: 0,
  };

  it("tracks current and best streaks; unanswered breaks the streak", () => {
    let t = zero;
    t = applyQuestionResult(t, { isCorrect: true, points: 1200, responseMs: 3000 });
    t = applyQuestionResult(t, { isCorrect: true, points: 1100, responseMs: 5000 });
    expect(t.streak).toBe(2);
    t = applyQuestionResult(t, null);
    expect(t.streak).toBe(0);
    expect(t.maxStreak).toBe(2);
    t = applyQuestionResult(t, { isCorrect: false, points: 0, responseMs: 1000 });
    t = applyQuestionResult(t, { isCorrect: true, points: 1000, responseMs: 1000 });
    expect(t).toEqual({
      score: 3300,
      correctCount: 3,
      incorrectCount: 1,
      answeredCount: 4,
      streak: 1,
      maxStreak: 2,
      totalResponseMs: 10_000,
    });
  });

  it("computes personal statistics", () => {
    const stats = personalStats(
      { ...zero, score: 3300, correctCount: 3, incorrectCount: 1, answeredCount: 4, maxStreak: 2, totalResponseMs: 10_000 },
      5,
    );
    expect(stats).toEqual({
      score: 3300,
      correct: 3,
      incorrect: 1,
      unanswered: 1,
      accuracy: 60,
      averageResponseMs: 2500,
      bestStreak: 2,
    });
    expect(personalStats(zero, 0).averageResponseMs).toBeNull();
  });
});

describe("map pin closeness", () => {
  const r = rules({ scoringMode: "STANDARD" });

  it("scales the base points and the speed bonus, and gives nothing outside the circle", () => {
    expect(scoreAnswer({ ...base, responseMs: 0, rules: r, closeness: 0.5 }).points).toBe(750);
    expect(scoreAnswer({ ...base, responseMs: 0, rules: r, closeness: 1 }).points).toBe(1500);
    expect(scoreAnswer({ ...base, isCorrect: false, responseMs: 0, rules: r, closeness: 0 }).points).toBe(0);
  });
});
