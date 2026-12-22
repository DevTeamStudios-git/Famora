// The quiz builder's editing model, shared by the web and Android builders.
// Questions and answers carry stable local keys (for lists and reordering);
// toDraft() turns the model into what the server's save action accepts.

import {
  DEFAULT_POINTS,
  DEFAULT_TIME_LIMIT_SECONDS,
  MIN_OPTIONS,
  type AccentColor,
  type QuizLanguage,
} from "./limits";
import { SLIDE_FACTS, defaultContent, isChoice, readContent, type SlideContent, type SlideType } from "./slides";

export type EditorOption = {
  key: string;
  text: string;
  isCorrect: boolean;
  /** Puzzle pieces only. */
  description?: string;
  imagePath?: string | null;
  imageUrl?: string | null;
};

export type EditorQuestion = {
  key: string;
  id?: string;
  type: SlideType;
  prompt: string;
  description: string;
  explanation: string;
  imagePath: string | null;
  imageUrl: string | null;
  /** A short-lived link to an uploaded video, for previews only. */
  videoUrl?: string | null;
  timeLimitSeconds: number;
  points: number;
  /** The type's own options (see slides.ts). */
  content: SlideContent;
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

/** What the server's save action accepts (see quizDraftSchema). */
export type DraftQuiz = {
  title: string;
  description: string | null;
  category: string;
  language: QuizLanguage;
  coverImagePath: string | null;
  accentColor: AccentColor | null;
  questions: {
    id?: string;
    type: SlideType;
    prompt: string;
    description: string | null;
    explanation: string | null;
    imagePath: string | null;
    timeLimitSeconds: number;
    points: number;
    content: SlideContent;
    options: { text: string; isCorrect: boolean; description: string | null; imagePath: string | null }[];
  }[];
};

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

/** The empty answers, poll choices or puzzle pieces a new slide starts with. */
function startingOptions(type: SlideType, language: QuizLanguage): EditorOption[] {
  if (!SLIDE_FACTS[type].answers) return [];
  if (type === "TRUE_FALSE") return trueFalseOptions(language);
  return Array.from({ length: 4 }, (_, i) => ({
    key: newKey(),
    text: "",
    isCorrect: type === "SINGLE_CHOICE" && i === 0,
  }));
}

export function newQuestion(
  type: SlideType,
  language: QuizLanguage,
  defaults?: { timeLimitSeconds?: number },
): EditorQuestion {
  return {
    key: newKey(),
    type,
    prompt: "",
    description: "",
    explanation: "",
    imagePath: null,
    imageUrl: null,
    timeLimitSeconds: defaults?.timeLimitSeconds ?? DEFAULT_TIME_LIMIT_SECONDS,
    points: SLIDE_FACTS[type].scored ? DEFAULT_POINTS : 0,
    content: defaultContent(type),
    options: startingOptions(type, language),
  };
}

export function blankQuiz(category = "FAMILY_KNOWLEDGE", language: QuizLanguage = "en"): EditorQuiz {
  return {
    meta: {
      title: "",
      description: "",
      category,
      language,
      accentColor: null,
      coverImagePath: null,
      coverImageUrl: null,
    },
    questions: [newQuestion("SINGLE_CHOICE", language)],
  };
}

/** Changes a question's type while keeping as much of it as makes sense. */
export function changeType(question: EditorQuestion, type: SlideType, language: QuizLanguage): EditorQuestion {
  if (type === question.type) return question;
  const from = question;
  // Options both types know (such as the speed bonus) carry over.
  question = {
    ...from,
    content: readContent(type, from.content),
    points: !SLIDE_FACTS[type].scored ? 0 : SLIDE_FACTS[from.type].scored ? from.points : DEFAULT_POINTS,
  };
  if (!SLIDE_FACTS[type].answers) return { ...question, type, options: [] };
  if (!SLIDE_FACTS[from.type].answers) return { ...question, type, options: startingOptions(type, language) };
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
  if (!isChoice(type)) options = options.map((o) => ({ ...o, isCorrect: false }));
  return { ...question, type, options };
}

/** Marks an answer correct: the only one for single choice and true/false, toggled for multiple select. */
export function markCorrect(question: EditorQuestion, optionKey: string): EditorQuestion {
  return {
    ...question,
    options: question.options.map((o) =>
      question.type === "MULTIPLE_SELECT"
        ? o.key === optionKey
          ? { ...o, isCorrect: !o.isCorrect }
          : o
        : { ...o, isCorrect: o.key === optionKey },
    ),
  };
}

/** Removes an answer; a single-choice question keeps one correct answer. */
export function removeOption(question: EditorQuestion, optionKey: string): EditorQuestion {
  let options = question.options.filter((o) => o.key !== optionKey);
  if (question.type === "SINGLE_CHOICE" && options.length && !options.some((o) => o.isCorrect))
    options = options.map((o, i) => ({ ...o, isCorrect: i === 0 }));
  return { ...question, options };
}

export function addOption(question: EditorQuestion): EditorQuestion {
  return { ...question, options: [...question.options, { key: newKey(), text: "", isCorrect: false }] };
}

export function duplicateQuestion(question: EditorQuestion): EditorQuestion {
  return {
    ...question,
    key: newKey(),
    id: undefined,
    options: question.options.map((o) => ({ ...o, key: newKey() })),
  };
}

/** Moves the item at `from` to `to` (both clamped into the list). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length) return next;
  const target = Math.max(0, Math.min(next.length - 1, to));
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item);
  return next;
}

/**
 * Leaves out answers nobody filled in, for builders that offer them as
 * optional. Two answers always stay, and so does a blank one marked correct:
 * the publish rules then report it instead of losing the author's choice.
 */
export function dropBlankOptions(question: EditorQuestion): EditorQuestion {
  if (question.type === "TRUE_FALSE") return question;
  const filled = (o: EditorOption) => o.isCorrect || o.text.trim() !== "" || !!o.imagePath;
  let spare = MIN_OPTIONS - question.options.filter(filled).length;
  const options = question.options.filter((o) => filled(o) || spare-- > 0);
  return options.length === question.options.length ? question : { ...question, options };
}

/** The final leaderboard, if there is one, always closes the quiz. */
export function leaderboardLast<T extends { type: SlideType }>(slides: readonly T[]): T[] {
  return [...slides.filter((s) => s.type !== "LEADERBOARD"), ...slides.filter((s) => s.type === "LEADERBOARD")];
}

export function toDraft(quiz: EditorQuiz): DraftQuiz {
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
      description: q.description.trim() || null,
      explanation: q.explanation.trim() || null,
      imagePath: q.imagePath,
      timeLimitSeconds: q.timeLimitSeconds,
      points: q.points,
      content: q.content,
      options: q.options.map((o) => ({
        text: o.text.trim(),
        isCorrect: o.isCorrect,
        description: o.description?.trim() || null,
        imagePath: o.imagePath ?? null,
      })),
    })),
  };
}
