// Famora Play (Quizora) — shared constants. Framework-free: imported by the
// server, the web client, tests and (by value) mirrored in the native app.

// Quiz-building limits and choices live in ./builder (shared with the
// Android builder); re-exported here so existing imports keep working.
export {
  ACCENT_COLORS,
  BUILT_IN_CATEGORIES,
  BUILT_IN_CATEGORY_KEYS,
  DEFAULT_POINTS,
  DEFAULT_TIME_LIMIT_SECONDS,
  MAX_OPTIONS,
  MAX_POINTS,
  MAX_QUESTIONS,
  MAX_TIME_LIMIT_SECONDS,
  MIN_OPTIONS,
  MIN_POINTS,
  MIN_TIME_LIMIT_SECONDS,
  OPTION_LABELS,
  POINT_PRESETS,
  QUESTION_TYPES,
  QUIZ_LANGUAGES,
  QUIZ_LANGUAGE_CODES,
  TIMER_PRESETS,
  categoryLabel,
} from "./builder/limits";
export type { AccentColor, BuiltInCategoryKey, QuestionType, QuizLanguage } from "./builder/limits";

export const QUIZ_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export type QuizStatus = (typeof QUIZ_STATUSES)[number];

export const SESSION_STATES = [
  "LOBBY",
  "QUESTION_ACTIVE",
  "ANSWER_REVEAL",
  "LEADERBOARD",
  "COMPLETED",
  "CANCELLED",
] as const;
export type SessionState = (typeof SESSION_STATES)[number];

export const TERMINAL_STATES: readonly SessionState[] = ["COMPLETED", "CANCELLED"];

export const PARTICIPANT_STATUSES = ["ACTIVE", "DISCONNECTED", "LEFT"] as const;
export type ParticipantStatus = (typeof PARTICIPANT_STATUSES)[number];

export const MIN_PLAYERS_LIMIT = 1;
export const MAX_PLAYERS_LIMIT = 50;

/** Network tolerance after a question's deadline before answers are late. */
export const ANSWER_GRACE_MS = 1000;

/** Idle time after which participants may offer to take over hosting. */
export const HOST_IDLE_TAKEOVER_MS = 3 * 60 * 1000;

/** Rough per-question overhead (reveal, leaderboard, transitions). */
export const QUESTION_OVERHEAD_SECONDS = 10;

export function estimateQuizDurationSeconds(
  questions: readonly { timeLimitSeconds: number }[],
): number {
  return questions.reduce(
    (total, q) => total + q.timeLimitSeconds + QUESTION_OVERHEAD_SECONDS,
    0,
  );
}

/** A participant not seen for this long shows as disconnected (keeps score). */
export const DISCONNECTED_AFTER_MS = 45 * 1000;

/** Minimum gap between persisted heartbeat timestamps. */
export const HEARTBEAT_WRITE_INTERVAL_MS = 15 * 1000;
