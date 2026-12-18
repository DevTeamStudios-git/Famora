import { describe, expect, it } from "vitest";
import {
  DEFAULT_GAME_SETTINGS,
  SETTING_LOCK_CLASSES,
  SETTINGS_SECTIONS,
  applySettingsPatch,
  effectiveTimeLimitSeconds,
  gameSettingsSchema,
  isSettingEditable,
  parseGameSettings,
  participantSettings,
  type GameSettingKey,
} from "@/lib/games/settings";

describe("game settings", () => {
  it("defaults are valid and every key has a lock class and a section", () => {
    expect(gameSettingsSchema.safeParse(DEFAULT_GAME_SETTINGS).success).toBe(true);
    const keys = Object.keys(DEFAULT_GAME_SETTINGS).filter((k) => k !== "version").sort();
    expect(Object.keys(SETTING_LOCK_CLASSES).sort()).toEqual(keys);
    expect(Object.values(SETTINGS_SECTIONS).flat().sort()).toEqual(keys);
  });

  it("accepts the suggested preview configuration", () => {
    const result = applySettingsPatch(
      DEFAULT_GAME_SETTINGS,
      {
        nameMode: "RANDOM",
        language: "fr",
        timerMode: "GLOBAL",
        timerSeconds: 20,
        scoringMode: "STANDARD",
        shuffleQuestions: true,
        shuffleAnswers: true,
        leaderboardFrequency: "EVERY",
      },
      "LOBBY",
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.settings.language).toBe("fr");
  });

  it("rejects invalid values and unknown keys", () => {
    expect(applySettingsPatch(DEFAULT_GAME_SETTINGS, { timerSeconds: 2 }, "LOBBY").ok).toBe(false);
    expect(applySettingsPatch(DEFAULT_GAME_SETTINGS, { language: "de" }, "LOBBY").ok).toBe(false);
    expect(applySettingsPatch(DEFAULT_GAME_SETTINGS, { score: 999 }, "LOBBY").ok).toBe(false);
    expect(applySettingsPatch(DEFAULT_GAME_SETTINGS, { version: 2 }, "LOBBY").ok).toBe(false);
    expect(applySettingsPatch(DEFAULT_GAME_SETTINGS, { minPlayers: 10, maxPlayers: 4 }, "LOBBY").ok).toBe(false);
  });

  it("locks gameplay-affecting settings once the game starts", () => {
    for (const key of ["nameMode", "language", "timerSeconds", "scoringMode", "shuffleQuestions", "shuffleAnswers", "maxPlayers"] as GameSettingKey[]) {
      expect(isSettingEditable(key, "LOBBY")).toBe(true);
      expect(isSettingEditable(key, "QUESTION_ACTIVE")).toBe(false);
      expect(isSettingEditable(key, "LEADERBOARD")).toBe(false);
    }
    const result = applySettingsPatch(DEFAULT_GAME_SETTINGS, { scoringMode: "CLASSIC" }, "ANSWER_REVEAL");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.lockedKeys).toEqual(["scoringMode"]);
  });

  it("allows safe settings between questions and presentation at any time", () => {
    expect(applySettingsPatch(DEFAULT_GAME_SETTINGS, { leaderboardFrequency: "END" }, "LEADERBOARD").ok).toBe(true);
    expect(applySettingsPatch(DEFAULT_GAME_SETTINGS, { leaderboardFrequency: "END" }, "QUESTION_ACTIVE").ok).toBe(false);
    expect(applySettingsPatch(DEFAULT_GAME_SETTINGS, { sound: false, displayMode: "PRESENTATION" }, "QUESTION_ACTIVE").ok).toBe(true);
    expect(applySettingsPatch(DEFAULT_GAME_SETTINGS, { sound: false }, "COMPLETED").ok).toBe(false);
  });

  it("ignores unchanged locked values so the whole form can be resubmitted", () => {
    const result = applySettingsPatch(
      DEFAULT_GAME_SETTINGS,
      { ...DEFAULT_GAME_SETTINGS, sound: false },
      "QUESTION_ACTIVE",
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.changed).toEqual(["sound"]);
  });

  it("repairs corrupt stored settings key by key", () => {
    expect(parseGameSettings(null)).toEqual(DEFAULT_GAME_SETTINGS);
    const repaired = parseGameSettings({ ...DEFAULT_GAME_SETTINGS, language: "fr", timerSeconds: "x", extra: 1 });
    expect(repaired.language).toBe("fr");
    expect(repaired.timerSeconds).toBe(DEFAULT_GAME_SETTINGS.timerSeconds);
  });

  it("gives participants only what they need", () => {
    const view = participantSettings(DEFAULT_GAME_SETTINGS) as Record<string, unknown>;
    for (const key of ["customBasePoints", "minPlayers", "allowReconnect", "autoAdvance", "displayMode"])
      expect(view).not.toHaveProperty(key);
  });

  it("resolves the effective time limit", () => {
    expect(effectiveTimeLimitSeconds(45, { timerMode: "PER_QUESTION", timerSeconds: 20 })).toBe(45);
    expect(effectiveTimeLimitSeconds(45, { timerMode: "GLOBAL", timerSeconds: 20 })).toBe(20);
    expect(effectiveTimeLimitSeconds(999, { timerMode: "PER_QUESTION", timerSeconds: 20 })).toBe(120);
  });
});
