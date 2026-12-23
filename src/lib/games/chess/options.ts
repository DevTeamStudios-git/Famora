// Chess options and what the server sends each viewer. The server decides
// which moves are legal, so neither app needs a chess library.

/** Marks an English string for translation; the screen translates it. */
const tKey = <T extends string>(key: T): T => key;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export type TimeControl = {
  key: string;
  /** Thinking time for the whole game, and what each move adds. */
  base: number | null;
  increment: number;
  /** Or: time for each single move. */
  perMove: number | null;
};
export const TIME_CONTROLS = [
  { key: "NONE", base: null, increment: 0, perMove: null },
  { key: "DAYS_3", base: null, increment: 0, perMove: 3 * DAY },
  { key: "DAYS_1", base: null, increment: 0, perMove: DAY },
  { key: "15+10", base: 15 * MINUTE, increment: 10_000, perMove: null },
  { key: "10+5", base: 10 * MINUTE, increment: 5_000, perMove: null },
  { key: "10+0", base: 10 * MINUTE, increment: 0, perMove: null },
  { key: "5+0", base: 5 * MINUTE, increment: 0, perMove: null },
] as const satisfies readonly TimeControl[];
export type TimeKey = (typeof TIME_CONTROLS)[number]["key"];

export const COLORS = ["RANDOM", "WHITE", "BLACK"] as const;
export type ColorChoice = (typeof COLORS)[number];

export type ChessSettings = {
  /** The host's colour. */
  color: ColorChoice;
  time: TimeKey;
  takebacks: boolean;
};
export const CHESS_DEFAULTS: ChessSettings = { color: "RANDOM", time: "NONE", takebacks: true };

/** Fills in defaults; anything unknown falls back to them too. */
export function readChessSettings(raw: unknown): ChessSettings {
  const given = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    color: COLORS.find((color) => color === given.color) ?? CHESS_DEFAULTS.color,
    time: TIME_CONTROLS.find(({ key }) => key === given.time)?.key ?? CHESS_DEFAULTS.time,
    takebacks: typeof given.takebacks === "boolean" ? given.takebacks : CHESS_DEFAULTS.takebacks,
  };
}

export const timeControl = (key: TimeKey): TimeControl => TIME_CONTROLS.find((time) => time.key === key)!;

type Translate = (key: string, values?: Record<string, string | number>) => string;

export function timeLabel(key: TimeKey, t: Translate): string {
  const { base, increment, perMove } = timeControl(key);
  if (perMove) return perMove === DAY ? t("1 day per move") : t("{count} days per move", { count: perMove / DAY });
  if (!base) return t("No time limit");
  const minutes = base / MINUTE;
  return increment
    ? t("{minutes} min + {seconds} s per move", { minutes, seconds: increment / 1000 })
    : t("{minutes} min each", { minutes });
}

export type Side = "w" | "b";

export type ChessView = {
  settings: ChessSettings;
  /** Seat numbers. */
  white: number;
  black: number;
  /** Every move so far as "e2e4" or "e7e8q", and as "Nf3". */
  moves: string[];
  san: string[];
  /** Only for the player who is to move. */
  legal: string[];
  /** Time left at the start of this turn; the running side ends at `deadlineAt`. */
  clock: { w: number; b: number } | null;
  offer: { kind: OfferKind; seat: number } | null;
  can: { draw: boolean; takeback: boolean };
  startedAt: string;
};

export type OfferKind = "DRAW" | "TAKEBACK";
export type ChessMove = { type: "MOVE"; uci: string } | { type: "OFFER"; kind: OfferKind } | { type: "ANSWER"; accept: boolean };

export const END_REASONS: Record<string, string> = {
  CHECKMATE: tKey("Checkmate"),
  TIMEOUT: tKey("Time ran out"),
  RESIGN: tKey("Resignation"),
  STALEMATE: tKey("Stalemate: no legal move"),
  REPETITION: tKey("The same position came up three times"),
  FIFTY_MOVES: tKey("Fifty moves without a capture or pawn move"),
  MATERIAL: tKey("Not enough pieces left to checkmate"),
  TIMEOUT_DRAW: tKey("Time ran out, but the other side can't checkmate"),
  AGREEMENT: tKey("Both players agreed to a draw"),
};
