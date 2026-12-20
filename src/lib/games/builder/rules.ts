// Publish rules for a quiz: what must be fixed before it can be published.
// The server enforces them; both builders show them as you edit.

import { MAX_OPTIONS, MIN_OPTIONS, tKey, type QuestionType } from "./limits";

export type PublishIssue = {
  /** null for quiz-level issues. */
  questionIndex: number | null;
  field: "title" | "questions" | "prompt" | "options" | "correct";
  /** English text, already interpolated (used by tests and server fallbacks). */
  message: string;
  /** Translation template with `{placeholders}` for the current locale. */
  messageKey?: string;
  vars?: Record<string, string | number>;
};

type RuleQuestion = {
  type: QuestionType;
  prompt: string;
  options: readonly { text: string; isCorrect: boolean }[];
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
      : t("Question {number}", { number: issue.questionIndex + 1 });
  return t(issue.messageKey, { ...issue.vars, label });
}

export function optionCountRange(type: QuestionType): { min: number; max: number } {
  return type === "TRUE_FALSE" ? { min: 2, max: 2 } : { min: MIN_OPTIONS, max: MAX_OPTIONS };
}

/** Problems that must be fixed before a quiz can be published. */
export function questionIssues(
  question: RuleQuestion,
  questionIndex: number | null = null,
  options: { allowMultipleSelect?: boolean } = {},
): PublishIssue[] {
  const issues: PublishIssue[] = [];
  const label = questionIndex === null ? "This question" : `Question ${questionIndex + 1}`;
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

  if (!question.prompt.trim()) add("prompt", tKey("{label} needs question text."));
  if (question.type === "MULTIPLE_SELECT" && options.allowMultipleSelect === false)
    add("options", tKey("{label}: multiple-select questions are turned off for your family."));

  const { min, max } = optionCountRange(question.type);
  const count = question.options.length;
  if (question.type === "TRUE_FALSE" && count !== 2)
    add("options", tKey("{label} must have exactly two answers."));
  else if (count < min) add("options", tKey("{label} needs at least {min} answers."), { min });
  else if (count > max) add("options", tKey("{label} can have at most {max} answers."), { max });

  if (question.options.some((option) => !option.text.trim()))
    add("options", tKey("{label} has an empty answer."));
  const texts = question.options
    .map((option) => option.text.trim().toLowerCase())
    .filter(Boolean);
  if (new Set(texts).size !== texts.length)
    add("options", tKey("{label} has two identical answers."));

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
  quiz.questions.forEach((question, index) =>
    issues.push(...questionIssues(question, index, options)),
  );
  return issues;
}
