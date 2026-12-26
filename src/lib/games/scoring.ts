// Server-side scoring. Never trust client scores or timestamps: callers pass
// the response time measured from server timestamps.
//
//   earnedPoints = basePoints + speedBonus + streakBonus   (correct answers)
//   earnedPoints = 0                                       (incorrect / unanswered)
//
// The speed bonus shrinks linearly as the remaining time shrinks. Every part
// is clamped so an unusual timing condition can never produce an outsized score.

import { MAX_POINTS, type SlideType } from "@/lib/games/constants";
import type { GameSettings } from "@/lib/games/settings";

/** Hard ceiling for a single answer, whatever the configuration. */
export const MAX_POINTS_PER_ANSWER = MAX_POINTS * 2 + 500 * 10;

export type ScoringRules = {
  /** null = use the question's own points value. */
  basePointsOverride: number | null;
  /** Bonus at an instant answer, as a fraction of base points (0–1). */
  speedBonusRatio: number;
  /** Extra points per consecutive previous correct answer. */
  streakBonusPoints: number;
  streakCap: number;
};

const STANDARD_SPEED_BONUS_RATIO = 0.5;

export function scoringRules(
  settings: Pick<
    GameSettings,
    | "scoringMode"
    | "customBasePoints"
    | "customSpeedBonusPercent"
    | "customStreakBonusPoints"
    | "customStreakCap"
  >,
): ScoringRules {
  switch (settings.scoringMode) {
    case "STANDARD":
      return {
        basePointsOverride: null,
        speedBonusRatio: STANDARD_SPEED_BONUS_RATIO,
        streakBonusPoints: 0,
        streakCap: 0,
      };
    case "CLASSIC":
    case "RELAXED":
      return { basePointsOverride: null, speedBonusRatio: 0, streakBonusPoints: 0, streakCap: 0 };
    case "CUSTOM":
      return {
        basePointsOverride: settings.customBasePoints,
        speedBonusRatio: settings.customSpeedBonusPercent / 100,
        streakBonusPoints: settings.customStreakBonusPoints,
        streakCap: settings.customStreakCap,
      };
  }
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

export type AnswerScoreInput = {
  isCorrect: boolean;
  questionPoints: number;
  responseMs: number;
  timeLimitMs: number;
  /** Participant's consecutive correct answers before this question. */
  streakBefore: number;
  rules: ScoringRules;
  /** False when this slide's author turned the speed bonus off. */
  speedBonus?: boolean;
  /** 0–1: how near a map pin landed; scales the base points. */
  closeness?: number;
};

export type AnswerScore = {
  points: number;
  basePoints: number;
  speedBonus: number;
  streakBonus: number;
};

export function scoreAnswer(input: AnswerScoreInput): AnswerScore {
  if (!input.isCorrect) return { points: 0, basePoints: 0, speedBonus: 0, streakBonus: 0 };
  const { rules } = input;
  const basePoints = Math.round(
    clamp(rules.basePointsOverride ?? input.questionPoints, 0, MAX_POINTS) * clamp(input.closeness ?? 1, 0, 1),
  );
  const limit = Math.max(1, input.timeLimitMs);
  const elapsed = clamp(input.responseMs, 0, limit);
  const remainingRatio = 1 - elapsed / limit;
  const speedBonus = Math.round(basePoints * (input.speedBonus === false ? 0 : clamp(rules.speedBonusRatio, 0, 1)) * remainingRatio);
  const streakBonus =
    rules.streakBonusPoints > 0
      ? Math.round(
          clamp(rules.streakBonusPoints, 0, 500) *
            Math.min(Math.max(0, Math.floor(input.streakBefore)), clamp(rules.streakCap, 0, 10)),
        )
      : 0;
  const points = Math.min(MAX_POINTS_PER_ANSWER, basePoints + speedBonus + streakBonus);
  return { points, basePoints, speedBonus, streakBonus };
}

/**
 * Correctness: the selected set must equal the correct set. Single-choice and
 * true/false accept exactly one selection.
 */
export function isAnswerCorrect(
  type: SlideType,
  selectedOptionIds: readonly string[],
  correctOptionIds: readonly string[],
): boolean {
  const selected = new Set(selectedOptionIds);
  if (selected.size !== selectedOptionIds.length) return false;
  if (type !== "MULTIPLE_SELECT" && selected.size !== 1) return false;
  const correct = new Set(correctOptionIds);
  if (selected.size !== correct.size || correct.size === 0) return false;
  for (const id of selected) if (!correct.has(id)) return false;
  return true;
}

/** A puzzle is right only when every item is in its place. */
export function isPuzzleCorrect(submittedOptionIds: readonly string[], correctOrder: readonly string[]): boolean {
  return correctOrder.length > 1 && submittedOptionIds.length === correctOrder.length && correctOrder.every((id, i) => submittedOptionIds[i] === id);
}

export type ParticipantTotals = {
  score: number;
  correctCount: number;
  incorrectCount: number;
  answeredCount: number;
  streak: number;
  maxStreak: number;
  totalResponseMs: number;
};

/**
 * Applies one revealed question to a participant's totals. `answer` is null
 * when the participant did not answer (counts as breaking the streak).
 */
export function applyQuestionResult(
  totals: ParticipantTotals,
  answer: { isCorrect: boolean; points: number; responseMs: number } | null,
): ParticipantTotals {
  if (!answer) return { ...totals, streak: 0 };
  const streak = answer.isCorrect ? totals.streak + 1 : 0;
  return {
    score: totals.score + Math.max(0, answer.points),
    correctCount: totals.correctCount + (answer.isCorrect ? 1 : 0),
    incorrectCount: totals.incorrectCount + (answer.isCorrect ? 0 : 1),
    answeredCount: totals.answeredCount + 1,
    streak,
    maxStreak: Math.max(totals.maxStreak, streak),
    totalResponseMs: totals.totalResponseMs + Math.max(0, Math.round(answer.responseMs)),
  };
}

/** Personal statistics for the results screen. */
export function personalStats(totals: ParticipantTotals, questionCount: number) {
  const unanswered = Math.max(0, questionCount - totals.answeredCount);
  return {
    score: totals.score,
    correct: totals.correctCount,
    incorrect: totals.incorrectCount,
    unanswered,
    accuracy: questionCount > 0 ? Math.round((totals.correctCount / questionCount) * 100) : 0,
    averageResponseMs:
      totals.answeredCount > 0 ? Math.round(totals.totalResponseMs / totals.answeredCount) : null,
    bestStreak: totals.maxStreak,
  };
}
