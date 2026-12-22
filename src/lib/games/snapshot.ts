// Freezes a quiz into the per-session question snapshot when a game starts.
// Shuffling happens here, once, on the server — never on participants'
// devices — and the original question/option IDs are kept as source IDs so
// validation and scoring remain correct.

import { isChoice, isScored, readContent, type SlideType } from "@/lib/games/builder/slides";
import { shuffle, type RandomSource } from "@/lib/games/random";
import { effectiveTimeLimitSeconds, type GameSettings } from "@/lib/games/settings";

type SourceOption = {
  id: string;
  text: string;
  isCorrect: boolean;
  position: number;
  description?: string | null;
  imagePath?: string | null;
};
export type SourceQuestion = {
  id: string;
  type: SlideType;
  prompt: string;
  description?: string | null;
  explanation: string | null;
  imagePath: string | null;
  timeLimitSeconds: number;
  points: number;
  content?: unknown;
  position: number;
  options: SourceOption[];
};

export type SnapshotQuestion = {
  sourceQuestionId: string;
  position: number;
  type: SlideType;
  prompt: string;
  description: string | null;
  explanation: string | null;
  imagePath: string | null;
  timeLimitSeconds: number;
  points: number;
  content: Record<string, unknown>;
  options: {
    sourceOptionId: string;
    text: string;
    isCorrect: boolean;
    description: string | null;
    imagePath: string | null;
    position: number;
    /** A puzzle piece's right place; null for everything else. */
    correctPosition: number | null;
  }[];
};

/** Mixes neighbouring questions only; every other slide keeps its place. */
function shuffleSlides(slides: readonly SourceQuestion[], random: RandomSource): SourceQuestion[] {
  const result: SourceQuestion[] = [];
  let run: SourceQuestion[] = [];
  const flush = () => {
    result.push(...shuffle(run, random));
    run = [];
  };
  for (const slide of slides) {
    if (isScored(slide.type)) run.push(slide);
    else {
      flush();
      result.push(slide);
    }
  }
  flush();
  return result;
}

/** Puzzle pieces in any order but the right one. */
function scramble(options: readonly SourceOption[], random: RandomSource): SourceOption[] {
  const mixed = shuffle(options, random);
  // Still solved after shuffling: move the first piece to the end.
  return options.length > 1 && mixed.every((o, i) => o.id === options[i].id) ? [...mixed.slice(1), mixed[0]] : mixed;
}

export function buildSessionSnapshot(
  questions: readonly SourceQuestion[],
  settings: Pick<GameSettings, "shuffleQuestions" | "shuffleAnswers" | "timerMode" | "timerSeconds">,
  random: RandomSource,
): SnapshotQuestion[] {
  const ordered = [...questions].sort((a, b) => a.position - b.position);
  const sequence = settings.shuffleQuestions ? shuffleSlides(ordered, random) : ordered;
  return sequence.map((question, position) => {
    const { type } = question;
    const options = [...question.options].sort((a, b) => a.position - b.position);
    // True/false keeps its natural order; shuffling it only confuses players.
    // Poll choices keep the author's order too.
    const mixAnswers =
      settings.shuffleAnswers && isChoice(type) && type !== "TRUE_FALSE" && !readContent(type, question.content).keepOrder;
    const optionOrder = type === "PUZZLE" ? scramble(options, random) : mixAnswers ? shuffle(options, random) : options;
    return {
      sourceQuestionId: question.id,
      position,
      type,
      prompt: question.prompt,
      description: question.description ?? null,
      explanation: question.explanation,
      imagePath: question.imagePath,
      timeLimitSeconds: isScored(type)
        ? effectiveTimeLimitSeconds(question.timeLimitSeconds, settings)
        : question.timeLimitSeconds,
      points: isScored(type) ? question.points : 0,
      content: { ...readContent(type, question.content) },
      options: optionOrder.map((option, optionPosition) => ({
        sourceOptionId: option.id,
        text: option.text,
        isCorrect: isChoice(type) && option.isCorrect,
        description: option.description ?? null,
        imagePath: option.imagePath ?? null,
        position: optionPosition,
        correctPosition: type === "PUZZLE" ? options.indexOf(option) : null,
      })),
    };
  });
}
