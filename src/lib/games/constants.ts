// Famora Play (Quizora) — shared constants. Framework-free: imported by the
// server, the web client, tests and (by value) mirrored in the native app.

export const QUESTION_TYPES = [
  "SINGLE_CHOICE",
  "TRUE_FALSE",
  "MULTIPLE_SELECT",
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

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

/** Built-in categories; families may add their own (QuizCategory rows). */
export const BUILT_IN_CATEGORIES = [
  { key: "FAMILY_KNOWLEDGE", label: "Family Knowledge" },
  { key: "GENERAL_KNOWLEDGE", label: "General Knowledge" },
  { key: "GEOGRAPHY", label: "Geography" },
  { key: "SCIENCE", label: "Science" },
  { key: "HISTORY", label: "History" },
  { key: "ENTERTAINMENT", label: "Entertainment" },
  { key: "SPORTS", label: "Sports" },
  { key: "MUSIC", label: "Music" },
  { key: "FOOD", label: "Food" },
  { key: "FAMILY_MEMORIES", label: "Family Memories" },
] as const;
export type BuiltInCategoryKey = (typeof BUILT_IN_CATEGORIES)[number]["key"];
export const BUILT_IN_CATEGORY_KEYS: readonly string[] = BUILT_IN_CATEGORIES.map(
  (c) => c.key,
);

export function categoryLabel(category: string): string {
  return BUILT_IN_CATEGORIES.find((c) => c.key === category)?.label ?? category;
}

/**
 * Quiz content languages. Quiz content is never translated; this only labels
 * the language the questions are written in. Add entries to support more.
 */
export const QUIZ_LANGUAGES = [
  { code: "en", label: "English", nativeLabel: "English" },
  { code: "fr", label: "French", nativeLabel: "Français" },
  { code: "es", label: "Spanish", nativeLabel: "Español" },
] as const;
export type QuizLanguage = (typeof QUIZ_LANGUAGES)[number]["code"];
export const QUIZ_LANGUAGE_CODES = QUIZ_LANGUAGES.map((l) => l.code) as [
  QuizLanguage,
  ...QuizLanguage[],
];

export const ACCENT_COLORS = ["coral", "teal", "amber", "blue", "violet", "green"] as const;
export type AccentColor = (typeof ACCENT_COLORS)[number];

export const TIMER_PRESETS = [5, 10, 15, 20, 30, 45, 60] as const;
export const MIN_TIME_LIMIT_SECONDS = 5;
export const MAX_TIME_LIMIT_SECONDS = 120;
export const DEFAULT_TIME_LIMIT_SECONDS = 20;

export const MIN_POINTS = 0;
export const MAX_POINTS = 2000;
export const DEFAULT_POINTS = 1000;

export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 6;
export const MAX_QUESTIONS = 100;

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

/** Answer labels are letters (A–F); colour is never the only signal. */
export const OPTION_LABELS = ["A", "B", "C", "D", "E", "F"] as const;

/** A participant not seen for this long shows as disconnected (keeps score). */
export const DISCONNECTED_AFTER_MS = 45 * 1000;

/** Minimum gap between persisted heartbeat timestamps. */
export const HEARTBEAT_WRITE_INTERVAL_MS = 15 * 1000;
