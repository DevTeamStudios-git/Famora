// Quiz-building limits and choices shared by the server, the web builder and
// the Android builder (copied to mobile/src/builder by
// scripts/shared-mobile.mjs). Keep this folder free of imports from outside
// it, so the copy builds on its own.

/** Marks an English label as a translation key (for the i18n scripts). */
export const tKey = <T extends string>(key: T): T => key;

export const QUESTION_TYPES = [
  "SINGLE_CHOICE",
  "TRUE_FALSE",
  "MULTIPLE_SELECT",
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  SINGLE_CHOICE: tKey("Single choice"),
  TRUE_FALSE: tKey("True or false"),
  MULTIPLE_SELECT: tKey("Multiple select"),
};

/** Built-in categories; families may add their own (QuizCategory rows). */
export const BUILT_IN_CATEGORIES = [
  { key: "FAMILY_KNOWLEDGE", label: tKey("Family Knowledge") },
  { key: "GENERAL_KNOWLEDGE", label: tKey("General Knowledge") },
  { key: "GEOGRAPHY", label: tKey("Geography") },
  { key: "SCIENCE", label: tKey("Science") },
  { key: "HISTORY", label: tKey("History") },
  { key: "ENTERTAINMENT", label: tKey("Entertainment") },
  { key: "SPORTS", label: tKey("Sports") },
  { key: "MUSIC", label: tKey("Music") },
  { key: "FOOD", label: tKey("Food") },
  { key: "FAMILY_MEMORIES", label: tKey("Family Memories") },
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

const CATEGORY_ACCENTS: Record<BuiltInCategoryKey, AccentColor> = {
  FAMILY_KNOWLEDGE: "coral",
  GENERAL_KNOWLEDGE: "amber",
  GEOGRAPHY: "teal",
  SCIENCE: "blue",
  HISTORY: "amber",
  ENTERTAINMENT: "violet",
  SPORTS: "green",
  MUSIC: "violet",
  FOOD: "coral",
  FAMILY_MEMORIES: "teal",
};

/** A stable number for a custom category's name, to pick its look. */
export function categoryHash(category: string): number {
  let h = 0;
  for (const ch of category) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/** A quiz's own accent colour, or its category's. */
export function quizAccent(category: string, accentColor?: string | null): AccentColor {
  if ((ACCENT_COLORS as readonly string[]).includes(accentColor ?? "")) return accentColor as AccentColor;
  return (
    (CATEGORY_ACCENTS as Partial<Record<string, AccentColor>>)[category] ??
    ACCENT_COLORS[categoryHash(category) % ACCENT_COLORS.length]
  );
}

export const TIMER_PRESETS = [5, 10, 15, 20, 30, 45, 60] as const;
export const MIN_TIME_LIMIT_SECONDS = 5;
export const MAX_TIME_LIMIT_SECONDS = 120;
export const DEFAULT_TIME_LIMIT_SECONDS = 20;

export const POINT_PRESETS = [0, 500, 1000, 2000] as const;
export const MIN_POINTS = 0;
export const MAX_POINTS = 2000;
export const DEFAULT_POINTS = 1000;

export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 6;
export const MAX_QUESTIONS = 100;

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

/** Text limits, matching the server's validation. */
export const TEXT_LIMITS = {
  title: 120,
  description: 600,
  category: 40,
  prompt: 500,
  explanation: 1000,
  answer: 200,
} as const;
