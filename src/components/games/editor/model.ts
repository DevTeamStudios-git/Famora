// Client-side model for the quiz builder. Mirrors QuizDraft (the Zod schema
// the server validates) plus stable local keys and preview image URLs.

import {
  ACCENT_COLORS,
  DEFAULT_POINTS,
  DEFAULT_TIME_LIMIT_SECONDS,
  type AccentColor,
  type QuestionType,
  type QuizLanguage,
} from "@/lib/games/constants";
import type { QuizDraft } from "@/lib/validation/games";

export type EditorOption = { key: string; text: string; isCorrect: boolean };

export type EditorQuestion = {
  key: string;
  id?: string;
  type: QuestionType;
  prompt: string;
  explanation: string;
  imagePath: string | null;
  imageUrl: string | null;
  timeLimitSeconds: number;
  points: number;
  options: EditorOption[];
};

export type EditorMeta = {
  title: string;
  description: string;
  category: string;
  language: QuizLanguage;
  accentColor: AccentColor | null;
  coverImagePath: string | null;
  coverImageUrl: string | null;
};

export type EditorQuiz = { meta: EditorMeta; questions: EditorQuestion[] };

/** Answer accents in letter order: A coral, B teal, C amber, D blue, E violet, F green. */
export const OPTION_ACCENTS: readonly AccentColor[] = ACCENT_COLORS;

let counter = 0;
export const newKey = () => `k${Date.now().toString(36)}${(counter++).toString(36)}`;

const TRUE_FALSE: Record<QuizLanguage, [string, string]> = {
  en: ["True", "False"],
  fr: ["Vrai", "Faux"],
  es: ["Verdadero", "Falso"],
};

export function trueFalseOptions(language: QuizLanguage, correctIndex = 0): EditorOption[] {
  return TRUE_FALSE[language].map((text, i) => ({ key: newKey(), text, isCorrect: i === correctIndex }));
}

export function newQuestion(type: QuestionType, language: QuizLanguage, defaults?: { timeLimitSeconds?: number }): EditorQuestion {
  return {
    key: newKey(),
    type,
    prompt: "",
    explanation: "",
    imagePath: null,
    imageUrl: null,
    timeLimitSeconds: defaults?.timeLimitSeconds ?? DEFAULT_TIME_LIMIT_SECONDS,
    points: DEFAULT_POINTS,
    options:
      type === "TRUE_FALSE"
        ? trueFalseOptions(language)
        : Array.from({ length: 4 }, (_, i) => ({ key: newKey(), text: "", isCorrect: type === "SINGLE_CHOICE" && i === 0 })),
  };
}

/** Changes a question's type while keeping as much of it as makes sense. */
export function changeType(question: EditorQuestion, type: QuestionType, language: QuizLanguage): EditorQuestion {
  if (type === question.type) return question;
  if (type === "TRUE_FALSE") {
    const correct = question.options.findIndex((o) => o.isCorrect);
    return { ...question, type, options: trueFalseOptions(language, correct === 1 ? 1 : 0) };
  }
  let options = question.options;
  if (question.type === "TRUE_FALSE")
    options = [...options, { key: newKey(), text: "", isCorrect: false }, { key: newKey(), text: "", isCorrect: false }];
  if (type === "SINGLE_CHOICE") {
    const first = options.findIndex((o) => o.isCorrect);
    options = options.map((o, i) => ({ ...o, isCorrect: i === (first < 0 ? 0 : first) }));
  }
  return { ...question, type, options };
}

export function duplicateQuestion(question: EditorQuestion): EditorQuestion {
  return {
    ...question,
    key: newKey(),
    id: undefined,
    options: question.options.map((o) => ({ ...o, key: newKey() })),
  };
}

export function toDraft(quiz: EditorQuiz): QuizDraft {
  return {
    title: quiz.meta.title.trim(),
    description: quiz.meta.description.trim() || null,
    category: quiz.meta.category,
    language: quiz.meta.language,
    coverImagePath: quiz.meta.coverImagePath,
    accentColor: quiz.meta.accentColor,
    questions: quiz.questions.map((q) => ({
      ...(q.id ? { id: q.id } : {}),
      type: q.type,
      prompt: q.prompt.trim(),
      explanation: q.explanation.trim() || null,
      imagePath: q.imagePath,
      timeLimitSeconds: q.timeLimitSeconds,
      points: q.points,
      options: q.options.map((o) => ({ text: o.text.trim(), isCorrect: o.isCorrect })),
    })),
  };
}
