// What every table game shares: seats, timing and quick reactions.

/** Marks an English string for translation; the screen translates it. */
export const tKey = <T extends string>(key: T): T => key;

export const TABLE_GAMES = ["CHESS", "UNO"] as const;
export type TableGame = (typeof TABLE_GAMES)[number];

export const SEAT_LIMITS: Record<TableGame, { min: number; max: number }> = {
  CHESS: { min: 2, max: 2 },
  UNO: { min: 2, max: 10 },
};

/** Length of a name a player picks for one game. */
export const PLAYER_NAME_MIN = 2;
export const PLAYER_NAME_MAX = 20;

/** Not heard from for this long: shown as away. */
export const AWAY_AFTER_MS = 45_000;
/** How often an open screen checks in, and the server writes it down. */
export const HEARTBEAT_MS = 15_000;
/** A host missing from the lobby this long hands it to the next player. */
export const HOST_GONE_AFTER_MS = 3 * 60_000;

/** The only in-game chat: no free text. */
export const REACTIONS = [
  { key: "CLAP", symbol: "👏", label: tKey("Well played") },
  { key: "LAUGH", symbol: "😂", label: tKey("Haha") },
  { key: "WOW", symbol: "😮", label: tKey("Wow") },
  { key: "THINK", symbol: "🤔", label: tKey("Hmm…") },
  { key: "HEART", symbol: "❤️", label: tKey("Love it") },
  { key: "LUCK", symbol: "🍀", label: tKey("Good luck") },
] as const;
export type ReactionKey = (typeof REACTIONS)[number]["key"];
export const REACTION_SHOWN_MS = 6_000;
export const REACTION_PAUSE_MS = 2_000;

export function reactionOf(key: string | null | undefined) {
  return REACTIONS.find((reaction) => reaction.key === key) ?? null;
}
