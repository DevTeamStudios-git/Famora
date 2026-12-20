// Game settings: one versioned, flat, Zod-validated object persisted in
// QuizSession.settings. Each key has a lock class that the server enforces
// independently of any interface:
//
//   LOBBY_ONLY         editable only before the game starts
//   BETWEEN_QUESTIONS  editable whenever no question is running; applies from
//                      the next phase and never touches completed questions
//   ANYTIME            presentation preferences that never affect gameplay

import { z } from "zod";

import {
  MAX_PLAYERS_LIMIT,
  MAX_POINTS,
  MAX_TIME_LIMIT_SECONDS,
  MIN_PLAYERS_LIMIT,
  MIN_TIME_LIMIT_SECONDS,
  QUIZ_LANGUAGE_CODES,
  type SessionState,
} from "@/lib/games/constants";

export const GAME_SETTINGS_VERSION = 1;

export const NAME_MODES = ["FAMILY", "RANDOM"] as const;
export const TIMER_MODES = ["PER_QUESTION", "GLOBAL"] as const;
export const SCORING_MODES = ["STANDARD", "CLASSIC", "RELAXED", "CUSTOM"] as const;
export const REVEAL_MODES = ["AUTO", "MANUAL"] as const;
export const LEADERBOARD_FREQUENCIES = ["EVERY", "EVERY_TWO", "END"] as const;
export const DISPLAY_MODES = ["STANDARD", "PRESENTATION"] as const;

export type NameMode = (typeof NAME_MODES)[number];
export type TimerMode = (typeof TIMER_MODES)[number];
export type ScoringMode = (typeof SCORING_MODES)[number];
export type RevealMode = (typeof REVEAL_MODES)[number];
export type LeaderboardFrequency = (typeof LEADERBOARD_FREQUENCIES)[number];
export type DisplayMode = (typeof DISPLAY_MODES)[number];

const int = (min: number, max: number) => z.number().int().min(min).max(max);

const settingsShape = {
  version: z.literal(GAME_SETTINGS_VERSION),
  // Player identity
  nameMode: z.enum(NAME_MODES),
  // Custom avatars: players design a character before joining. Saved
  // avatars are never used in random-name games (they'd give people away).
  avatarsEnabled: z.boolean(),
  useSavedAvatars: z.boolean(),
  // Language
  language: z.enum(QUIZ_LANGUAGE_CODES),
  // Gameplay
  timerMode: z.enum(TIMER_MODES),
  timerSeconds: int(MIN_TIME_LIMIT_SECONDS, MAX_TIME_LIMIT_SECONDS),
  shuffleQuestions: z.boolean(),
  shuffleAnswers: z.boolean(),
  revealMode: z.enum(REVEAL_MODES),
  showExplanations: z.boolean(),
  leaderboardFrequency: z.enum(LEADERBOARD_FREQUENCIES),
  // Scoring
  scoringMode: z.enum(SCORING_MODES),
  customBasePoints: int(0, MAX_POINTS),
  customSpeedBonusPercent: int(0, 100),
  customStreakBonusPoints: int(0, 500),
  customStreakCap: int(1, 10),
  // Participation
  minPlayers: int(MIN_PLAYERS_LIMIT, MAX_PLAYERS_LIMIT),
  maxPlayers: int(MIN_PLAYERS_LIMIT, MAX_PLAYERS_LIMIT),
  allowReconnect: z.boolean(),
  // Closes the lobby to new players as the game starts.
  autoLockOnStart: z.boolean(),
  autoAdvance: z.boolean(),
  autoAdvanceSeconds: int(3, 30),
  allowPause: z.boolean(),
  // Presentation
  sound: z.boolean(),
  transitionSounds: z.boolean(),
  countdownSound: z.boolean(),
  animations: z.boolean(),
  displayMode: z.enum(DISPLAY_MODES),
};

const playerBounds = (s: { minPlayers: number; maxPlayers: number }, ctx: z.RefinementCtx) => {
  if (s.maxPlayers < s.minPlayers)
    ctx.addIssue({
      code: "custom",
      path: ["maxPlayers"],
      message: "Maximum players must be at least the minimum.",
    });
};

export const gameSettingsSchema = z.object(settingsShape).strict().superRefine(playerBounds);

export type GameSettings = z.infer<typeof gameSettingsSchema>;
export type GameSettingKey = Exclude<keyof GameSettings, "version">;

/**
 * A partial change submitted by the host. `version` may be echoed back (so a
 * whole form can be resubmitted) but must equal the current version.
 */
export const gameSettingsPatchSchema = z.object(settingsShape).partial().strict();
export type GameSettingsPatch = z.infer<typeof gameSettingsPatchSchema>;

export const DEFAULT_GAME_SETTINGS: GameSettings = Object.freeze({
  version: GAME_SETTINGS_VERSION,
  nameMode: "FAMILY",
  avatarsEnabled: true,
  useSavedAvatars: true,
  language: "en",
  timerMode: "PER_QUESTION",
  timerSeconds: 20,
  shuffleQuestions: false,
  shuffleAnswers: false,
  revealMode: "AUTO",
  showExplanations: true,
  leaderboardFrequency: "EVERY",
  scoringMode: "STANDARD",
  customBasePoints: 1000,
  customSpeedBonusPercent: 50,
  customStreakBonusPoints: 100,
  customStreakCap: 5,
  minPlayers: 1,
  maxPlayers: 20,
  allowReconnect: true,
  autoLockOnStart: true,
  autoAdvance: false,
  autoAdvanceSeconds: 8,
  allowPause: true,
  sound: true,
  transitionSounds: true,
  countdownSound: false,
  animations: true,
  displayMode: "STANDARD",
}) as GameSettings;

export const SETTING_LOCK_CLASSES = {
  nameMode: "LOBBY_ONLY",
  avatarsEnabled: "LOBBY_ONLY",
  useSavedAvatars: "LOBBY_ONLY",
  autoLockOnStart: "LOBBY_ONLY",
  language: "LOBBY_ONLY",
  timerMode: "LOBBY_ONLY",
  timerSeconds: "LOBBY_ONLY",
  shuffleQuestions: "LOBBY_ONLY",
  shuffleAnswers: "LOBBY_ONLY",
  scoringMode: "LOBBY_ONLY",
  customBasePoints: "LOBBY_ONLY",
  customSpeedBonusPercent: "LOBBY_ONLY",
  customStreakBonusPoints: "LOBBY_ONLY",
  customStreakCap: "LOBBY_ONLY",
  minPlayers: "LOBBY_ONLY",
  maxPlayers: "LOBBY_ONLY",
  allowReconnect: "LOBBY_ONLY",
  revealMode: "BETWEEN_QUESTIONS",
  showExplanations: "BETWEEN_QUESTIONS",
  leaderboardFrequency: "BETWEEN_QUESTIONS",
  autoAdvance: "BETWEEN_QUESTIONS",
  autoAdvanceSeconds: "BETWEEN_QUESTIONS",
  allowPause: "BETWEEN_QUESTIONS",
  sound: "ANYTIME",
  transitionSounds: "ANYTIME",
  countdownSound: "ANYTIME",
  animations: "ANYTIME",
  displayMode: "ANYTIME",
} as const satisfies Record<GameSettingKey, "LOBBY_ONLY" | "BETWEEN_QUESTIONS" | "ANYTIME">;

export type SettingLockClass = (typeof SETTING_LOCK_CLASSES)[GameSettingKey];

export const LOCK_EXPLANATIONS: Record<SettingLockClass, string> = {
  LOBBY_ONLY:
    "Locked once the game starts so scoring, order, timing, language and player names stay fair.",
  BETWEEN_QUESTIONS: "Can only be changed between questions.",
  ANYTIME: "Can be changed at any time.",
};

/** Settings sections, in display order, for the settings panel. */
export const SETTINGS_SECTIONS = {
  identity: ["nameMode", "avatarsEnabled", "useSavedAvatars"],
  language: ["language"],
  gameplay: [
    "timerMode",
    "timerSeconds",
    "shuffleQuestions",
    "shuffleAnswers",
    "revealMode",
    "showExplanations",
    "leaderboardFrequency",
  ],
  scoring: [
    "scoringMode",
    "customBasePoints",
    "customSpeedBonusPercent",
    "customStreakBonusPoints",
    "customStreakCap",
  ],
  participation: [
    "minPlayers",
    "maxPlayers",
    "allowReconnect",
    "autoLockOnStart",
    "autoAdvance",
    "autoAdvanceSeconds",
    "allowPause",
  ],
  presentation: ["sound", "transitionSounds", "countdownSound", "animations", "displayMode"],
} as const satisfies Record<string, readonly GameSettingKey[]>;

/**
 * Reads stored settings. Unknown/corrupt values fall back to defaults key by
 * key so an old or damaged row never breaks a live game.
 */
export function parseGameSettings(value: unknown): GameSettings {
  const parsed = gameSettingsSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const source = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...DEFAULT_GAME_SETTINGS };
  for (const key of Object.keys(SETTING_LOCK_CLASSES) as GameSettingKey[]) {
    const field = settingsShape[key] as z.ZodType;
    if (field.safeParse(source[key]).success) merged[key] = source[key];
  }
  const repaired = gameSettingsSchema.safeParse(merged);
  return repaired.success ? repaired.data : { ...DEFAULT_GAME_SETTINGS };
}

export function isLockClassEditable(
  lock: SettingLockClass,
  state: SessionState,
): boolean {
  if (state === "COMPLETED" || state === "CANCELLED") return false;
  if (lock === "ANYTIME") return true;
  if (lock === "LOBBY_ONLY") return state === "LOBBY";
  return state !== "QUESTION_ACTIVE";
}

export function isSettingEditable(key: GameSettingKey, state: SessionState): boolean {
  return isLockClassEditable(SETTING_LOCK_CLASSES[key], state);
}

export function changedSettingKeys(
  current: GameSettings,
  patch: GameSettingsPatch,
): GameSettingKey[] {
  return (Object.keys(patch) as (keyof GameSettingsPatch)[]).filter(
    (key): key is GameSettingKey =>
      key !== "version" && patch[key] !== undefined && patch[key] !== current[key],
  );
}

export type SettingsChangeResult =
  | { ok: true; settings: GameSettings; changed: GameSettingKey[] }
  | { ok: false; error: string; lockedKeys: GameSettingKey[] };

/**
 * Validates and applies a host's settings patch for the given session state.
 * Unchanged values in the patch are ignored, so a client may send the whole
 * form even when some fields are locked.
 */
export function applySettingsPatch(
  current: GameSettings,
  rawPatch: unknown,
  state: SessionState,
): SettingsChangeResult {
  const patch = gameSettingsPatchSchema.safeParse(rawPatch);
  if (!patch.success)
    return {
      ok: false,
      error: patch.error.issues[0]?.message ?? "Invalid settings.",
      lockedKeys: [],
    };
  const changed = changedSettingKeys(current, patch.data);
  const lockedKeys = changed.filter((key) => !isSettingEditable(key, state));
  if (lockedKeys.length)
    return {
      ok: false,
      error: LOCK_EXPLANATIONS[SETTING_LOCK_CLASSES[lockedKeys[0]]],
      lockedKeys,
    };
  const next = gameSettingsSchema.safeParse({ ...current, ...patch.data });
  if (!next.success)
    return {
      ok: false,
      error: next.error.issues[0]?.message ?? "Invalid settings.",
      lockedKeys: [],
    };
  return { ok: true, settings: next.data, changed };
}

/** Settings participants need for their own experience — nothing internal. */
export function participantSettings(settings: GameSettings) {
  return {
    nameMode: settings.nameMode,
    language: settings.language,
    scoringMode: settings.scoringMode,
    revealMode: settings.revealMode,
    showExplanations: settings.showExplanations,
    leaderboardFrequency: settings.leaderboardFrequency,
    maxPlayers: settings.maxPlayers,
    sound: settings.sound,
    transitionSounds: settings.transitionSounds,
    countdownSound: settings.countdownSound,
    animations: settings.animations,
  };
}
export type ParticipantSettings = ReturnType<typeof participantSettings>;

/** The time limit actually used for a question in this session. */
export function effectiveTimeLimitSeconds(
  questionSeconds: number,
  settings: Pick<GameSettings, "timerMode" | "timerSeconds">,
): number {
  const seconds = settings.timerMode === "GLOBAL" ? settings.timerSeconds : questionSeconds;
  return Math.min(MAX_TIME_LIMIT_SECONDS, Math.max(MIN_TIME_LIMIT_SECONDS, Math.round(seconds)));
}
