// Freezes a quiz into the per-session question snapshot when a game starts.
// Shuffling happens here, once, on the server — never on participants'
// devices — and the original question/option IDs are kept as source IDs so
// validation and scoring remain correct.

import type { QuestionType } from "@/lib/games/constants";
import { shuffle, type RandomSource } from "@/lib/games/random";
import { effectiveTimeLimitSeconds, type GameSettings } from "@/lib/games/settings";

export type SourceQuestion = {
  id: string;
  type: QuestionType;
  prompt: string;
  explanation: string | null;
  imagePath: string | null;
  timeLimitSeconds: number;
  points: number;
  position: number;
  options: { id: string; text: string; isCorrect: boolean; position: number }[];
};

export type SnapshotQuestion = {
  sourceQuestionId: string;
  position: number;
  type: QuestionType;
  prompt: string;
  explanation: string | null;
  imagePath: string | null;
  timeLimitSeconds: number;
  points: number;
  options: { sourceOptionId: string; text: string; isCorrect: boolean; position: number }[];
};

export function buildSessionSnapshot(
  questions: readonly SourceQuestion[],
  settings: Pick<GameSettings, "shuffleQuestions" | "shuffleAnswers" | "timerMode" | "timerSeconds">,
  random: RandomSource,
): SnapshotQuestion[] {
  const ordered = [...questions].sort((a, b) => a.position - b.position);
  const sequence = settings.shuffleQuestions ? shuffle(ordered, random) : ordered;
  return sequence.map((question, position) => {
    const options = [...question.options].sort((a, b) => a.position - b.position);
    // True/false keeps its natural order; shuffling it only confuses players.
    const optionOrder =
      settings.shuffleAnswers && question.type !== "TRUE_FALSE" ? shuffle(options, random) : options;
    return {
      sourceQuestionId: question.id,
      position,
      type: question.type,
      prompt: question.prompt,
      explanation: question.explanation,
      imagePath: question.imagePath,
      timeLimitSeconds: effectiveTimeLimitSeconds(question.timeLimitSeconds, settings),
      points: question.points,
      options: optionOrder.map((option, optionPosition) => ({
        sourceOptionId: option.id,
        text: option.text,
        isCorrect: option.isCorrect,
        position: optionPosition,
      })),
    };
  });
}
