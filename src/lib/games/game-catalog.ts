// The Playroom's games and their display names. Rename a game here only.
// Framework-free, so the server, the web client and tests can all use it.

export const GAME_KEYS = ["QUIZORA", "CHESS", "UNO"] as const;
export type GameKey = (typeof GAME_KEYS)[number];

export const GAME_NAMES: Record<GameKey, string> = {
  QUIZORA: "Quizora",
  CHESS: "Chess",
  UNO: "UNO",
};

/** Games people can play today; the hub marks the others as coming soon. */
export const PLAYABLE_GAMES: readonly GameKey[] = ["QUIZORA"];
