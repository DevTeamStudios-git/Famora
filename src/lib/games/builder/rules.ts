// Publish rules for a quiz: what must be fixed before it can be published.
// The server enforces them; both builders show them as you edit.

import { MAX_OPTIONS, MIN_OPTIONS, tKey } from "./limits";
import { SLIDE_FACTS, hasOptions, isChoice, readContent, type SlideType } from "./slides";

export type PublishIssue = {
  /** The slide's place in the quiz; null for quiz-level issues. */
  questionIndex: number | null;
  field: "title" | "questions" | "prompt" | "options" | "correct" | "media" | "order" | "target";
  /** English text, already interpolated (used by tests and server fallbacks). */
  message: string;
  /** Translation template with `{placeholders}` for the current locale. */
  messageKey?: string;
  vars?: Record<string, string | number>;
};

type RuleQuestion = {
  type: SlideType;
  prompt: string;
  imagePath?: string | null;
  content?: unknown;
  options: readonly { text: string; isCorrect: boolean; imagePath?: string | null }[];
};

function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

/** Shows an issue in the reader's language, given a translator. */
export function translateIssue(
  issue: PublishIssue,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  if (!issue.messageKey) return t(issue.message);
  const label =
    issue.questionIndex === null
      ? t("This question")
      : t("Slide {number}", { number: issue.questionIndex + 1 });
  return t(issue.messageKey, { ...issue.vars, label });
}

export function optionCountRange(type: SlideType): { min: number; max: number } {
  if (!hasOptions(type)) return { min: 0, max: 0 };
  return type === "TRUE_FALSE" ? { min: 2, max: 2 } : { min: MIN_OPTIONS, max: MAX_OPTIONS };
}

/** Problems that must be fixed before a quiz can be published. */
export function questionIssues(
  question: RuleQuestion,
  questionIndex: number | null = null,
  options: { allowMultipleSelect?: boolean } = {},
): PublishIssue[] {
  const issues: PublishIssue[] = [];
  const label = questionIndex === null ? "This question" : `Slide ${questionIndex + 1}`;
  const add = (
    field: PublishIssue["field"],
    messageKey: string,
    vars?: Record<string, string | number>,
  ) =>
    issues.push({
      questionIndex,
      field,
      message: fill(messageKey, { label, ...vars }),
      messageKey,
      vars,
    });

  // Presentation slides: only what the slide can't be shown without.
  if (question.type === "TITLE" && !question.prompt.trim()) add("prompt", tKey("{label} needs a title."));
  if (question.type === "IMAGE" && !question.imagePath) add("media", tKey("{label} needs an image."));
  if (question.type === "VIDEO" && !readContent("VIDEO", question.content).source)
    add("media", tKey("{label} needs a video."));
  if (!SLIDE_FACTS[question.type].answers) return issues;

  if (!question.prompt.trim()) add("prompt", tKey("{label} needs question text."));
  if (question.type === "MAP_PIN") {
    if (!question.imagePath) add("media", tKey("{label} needs a map or picture."));
    else if (!readContent("MAP_PIN", question.content).target)
      add("target", tKey("{label} needs the right spot marked on the picture."));
    return issues;
  }
  if (question.type === "MULTIPLE_SELECT" && options.allowMultipleSelect === false)
    add("options", tKey("{label}: multiple-select questions are turned off for your family."));

  const { min, max } = optionCountRange(question.type);
  const count = question.options.length;
  if (question.type === "TRUE_FALSE" && count !== 2)
    add("options", tKey("{label} must have exactly two answers."));
  else if (count < min) add("options", tKey("{label} needs at least {min} answers."), { min });
  else if (count > max) add("options", tKey("{label} can have at most {max} answers."), { max });

  // A puzzle piece may be a picture instead of words.
  const puzzle = question.type === "PUZZLE";
  if (question.options.some((option) => !option.text.trim() && !(puzzle && option.imagePath)))
    add("options", puzzle ? tKey("{label} has an empty item.") : tKey("{label} has an empty answer."));
  const texts = question.options
    .map((option) => option.text.trim().toLowerCase())
    .filter(Boolean);
  if (new Set(texts).size !== texts.length)
    add("options", tKey("{label} has two identical answers."));

  if (!isChoice(question.type)) return issues;
  const correct = question.options.filter((option) => option.isCorrect).length;
  if (question.type === "MULTIPLE_SELECT") {
    if (correct < 1) add("correct", tKey("{label} needs at least one correct answer."));
  } else if (correct !== 1) {
    add("correct", tKey("{label} needs exactly one correct answer."));
  }
  return issues;
}

export function publishIssues(
  quiz: { title: string; questions: readonly RuleQuestion[] },
  options: { allowMultipleSelect?: boolean } = {},
): PublishIssue[] {
  const issues: PublishIssue[] = [];
  if (!quiz.title.trim())
    issues.push({ questionIndex: null, field: "title", message: tKey("Give the quiz a title.") });
  if (quiz.questions.length === 0)
    issues.push({
      questionIndex: null,
      field: "questions",
      message: tKey("Add at least one question."),
    });
  else if (!quiz.questions.some((q) => SLIDE_FACTS[q.type].answers))
    issues.push({ questionIndex: null, field: "questions", message: tKey("Add at least one question or poll.") });
  const boards = quiz.questions.flatMap((q, i) => (q.type === "LEADERBOARD" ? [i] : []));
  if (boards.length > 1)
    issues.push({ questionIndex: boards[1], field: "order", message: tKey("A quiz has only one final leaderboard.") });
  else if (boards.length && boards[0] !== quiz.questions.length - 1)
    issues.push({ questionIndex: boards[0], field: "order", message: tKey("The final leaderboard must be the last slide.") });
  quiz.questions.forEach((question, index) =>
    issues.push(...questionIssues(question, index, options)),
  );
  return issues;
}
