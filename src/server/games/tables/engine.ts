import "server-only";

// The contract between the shared table core and each game. An engine is a
// set of pure functions: the core does access, locking, saving, versions and
// realtime; the engine only knows its rules.

import { SEAT_LIMITS, tKey, type TableGame } from "@/lib/games/table";
import { GameError } from "@/server/games/access";
import { chessEngine } from "@/server/games/chess/engine";
import { unoEngine } from "@/server/games/uno/engine";

export type EngineContext = {
  now: Date;
  /** Cryptographically secure and unbiased. Use it for every shuffle swap. */
  randomInt: (maxExclusive: number) => number;
};

/** One public line of the game's history. It must never name a hidden card. */
export type LogEntry = { type: string; seat: number | null; payload: Record<string, unknown> };

export type Step<S> = {
  state: S;
  log: LogEntry[];
  /** Seats that may act now. */
  turnSeats: number[];
  deadlineAt: Date | null;
  /** Points by seat number, when the game keeps score. */
  scores?: Record<number, number>;
  /** Set when the game is over; no winners means a draw. */
  result: { reason: string; winners: number[] } | null;
};

export type GameEngine<S = unknown, M = unknown> = {
  /** Fills in defaults and rejects anything invalid. */
  parseSettings: (raw: unknown) => Record<string, unknown>;
  start: (seats: number[], settings: Record<string, unknown>, ctx: EngineContext, hostSeat: number) => Step<S>;
  parseMove: (raw: unknown) => M;
  /** Things a player may do while someone else is to move, such as an answer. */
  outOfTurn?: (move: M) => boolean;
  /** Throws a GameError when the rules do not allow the move. */
  move: (state: S, seat: number, move: M, ctx: EngineContext) => Step<S>;
  /** Called once `deadlineAt` has passed. */
  timeout: (state: S, ctx: EngineContext) => Step<S>;
  /** Someone gives up or walks out. */
  leave: (state: S, seat: number, ctx: EngineContext) => Step<S>;
  /** Whether the host may take this seat out of a running game. */
  mayRemove?: (state: S, seat: number) => boolean;
  /**
   * Whether the host may end the turn of a player who is away when there is
   * no deadline; it counts as a timeout.
   */
  hostMaySkip?: (state: S) => boolean;
  /** Options for a rematch hosted from this seat; the same ones by default. */
  rematch?: (state: S, seat: number) => Record<string, unknown>;
  /**
   * What one viewer may see; `seat` is null for spectators. Build it field by
   * field: never copy the state and remove things from the copy.
   */
  view: (state: S, seat: number | null, now: Date) => unknown;
};

/**
 * Games people can play. Each engine only ever meets its own state and moves,
 * which is why the types can be dropped here.
 */
const ENGINES: Partial<Record<TableGame, GameEngine>> = {
  CHESS: chessEngine as unknown as GameEngine,
  UNO: unoEngine as unknown as GameEngine,
};

export function playableTableGames(): TableGame[] {
  return (Object.keys(SEAT_LIMITS) as TableGame[]).filter((game) => ENGINES[game]);
}

export function engineFor(game: TableGame): GameEngine {
  const engine = ENGINES[game];
  if (!engine) throw new GameError(tKey("This game isn't ready to play yet."));
  return engine;
}
