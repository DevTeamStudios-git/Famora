// The Playroom's games and their display names. Rename a game here only.
// Framework-free, so the server, the web client and tests can all use it.

export const GAME_KEYS = ["QUIZORA", "CHESS", "UNO"] as const;
export type GameKey = (typeof GAME_KEYS)[number];

export const GAME_NAMES: Record<GameKey, string> = {
  QUIZORA: "Quizora",
  CHESS: "Chess",
  UNO: "UNO",
};

export const GAME_PATHS: Record<GameKey, string> = {
  QUIZORA: "/games/quizora",
  CHESS: "/games/chess",
  UNO: "/games/uno",
};
