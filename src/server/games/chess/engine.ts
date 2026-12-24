import "server-only";

// Chess for the shared table core. chess.js knows the rules; this file adds
// the clock, draw offers and takebacks. Every move is kept and played again
// from the start, because repetition cannot be read off a single position.

import { Chess, type Color } from "chess.js";
import { z } from "zod";

import { readChessSettings, timeControl, type ChessMove, type ChessSettings, type ChessView, type OfferKind, type Side } from "@/lib/games/chess";
import { tKey } from "@/lib/games/table";
import { GameError } from "@/server/games/access";
import type { GameEngine, LogEntry, Step } from "@/server/games/tables/engine";

export type ChessState = {
  settings: ChessSettings;
  white: number;
  black: number;
  moves: string[];
  /** Milliseconds each side had left when this turn began. */
  clock: { w: number; b: number } | null;
  /** When this turn began. */
  since: number;
  startedAt: number;
  offer: { kind: OfferKind; seat: number } | null;
  /** The move count when each side last asked, so nobody can keep asking. */
  asked: Partial<Record<`${Side}-${OfferKind}`, number>>;
  over: boolean;
};

const moveSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("MOVE"), uci: z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/) }),
  z.object({ type: z.literal("OFFER"), kind: z.enum(["DRAW", "TAKEBACK"]) }),
  z.object({ type: z.literal("ANSWER"), accept: z.boolean() }),
]);

const toMove = (state: ChessState): Side => (state.moves.length % 2 ? "b" : "w");
const other = (side: Side): Side => (side === "w" ? "b" : "w");
const seatOf = (state: ChessState, side: Side) => (side === "w" ? state.white : state.black);
const sideOf = (state: ChessState, seat: number): Side => (seat === state.white ? "w" : "b");
const split = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

function replay(moves: readonly string[]): { chess: Chess; san: string[] } {
  const chess = new Chess();
  return { chess, san: moves.map((uci) => chess.move(split(uci)).san) };
}

function deadline(state: ChessState): Date | null {
  if (state.over) return null;
  const { perMove } = timeControl(state.settings.time);
  const left = state.clock ? state.clock[toMove(state)] : perMove;
  return left === null ? null : new Date(state.since + left);
}

function step(state: ChessState, log: LogEntry[], result: Step<ChessState>["result"] = null): Step<ChessState> {
  const next = result ? { ...state, over: true, offer: null } : state;
  return { state: next, log, turnSeats: [seatOf(next, toMove(next))], deadlineAt: deadline(next), result };
}

/** Takes the time used this turn off the side to move. */
function charged(state: ChessState, now: Date): ChessState["clock"] {
  if (!state.clock) return null;
  const side = toMove(state);
  return { ...state.clock, [side]: Math.max(0, state.clock[side] - Math.max(0, now.getTime() - state.since)) };
}

/**
 * Whether a side could still win on time: false when no series of moves,
 * however helpful, lets its pieces give checkmate.
 */
export function canStillMate(chess: Chess, color: Color): boolean {
  const pieces = chess.board().flat().filter((piece) => piece !== null);
  const mine = pieces.filter((piece) => piece.color === color && piece.type !== "k");
  const theirs = pieces.filter((piece) => piece.color !== color && piece.type !== "k");
  if (!mine.length) return false;
  // A lone knight needs one of the other side's own pieces in the way.
  if (mine.length === 1 && mine[0].type === "n") return theirs.some((piece) => piece.type !== "q");
  if (mine.every((piece) => piece.type === "b")) {
    const bishops = [...mine, ...theirs.filter((piece) => piece.type === "b")];
    const shades = new Set(bishops.map((piece) => chess.squareColor(piece.square)));
    return shades.size > 1 || theirs.some((piece) => piece.type === "p" || piece.type === "n");
  }
  return true;
}

function ending(chess: Chess, state: ChessState, mover: number): Step<ChessState>["result"] {
  if (chess.isCheckmate()) return { reason: "CHECKMATE", winners: [mover] };
  const reason = chess.isStalemate()
    ? "STALEMATE"
    : chess.isInsufficientMaterial()
      ? "MATERIAL"
      : chess.isThreefoldRepetition()
        ? "REPETITION"
        : chess.isDrawByFiftyMoves()
          ? "FIFTY_MOVES"
          : null;
  return reason ? { reason, winners: [] } : null;
}

/** Plays the move and returns its name, or null when it is not legal. */
function tryMove(chess: Chess, uci: string): string | null {
  try {
    const move = chess.move(split(uci));
    // chess.js overlooks a promotion letter on a move that promotes nothing.
    return move.promotion === split(uci).promotion ? move.san : null;
  } catch {
    return null;
  }
}

function playMove(state: ChessState, seat: number, uci: string, now: Date): Step<ChessState> {
  const side = sideOf(state, seat);
  if (side !== toMove(state)) throw new GameError(tKey("It isn't your turn."));
  const { chess } = replay(state.moves);
  const san = tryMove(chess, uci);
  if (!san) throw new GameError(tKey("That move isn't allowed."));
  const result = ending(chess, state, seat);
  const clock = charged(state, now);
  if (clock && !result) clock[side] += timeControl(state.settings.time).increment;
  // Playing on answers "no" to whatever the other player asked, and takes
  // back your own takeback request; your own draw offer stays open.
  const keep = state.offer?.seat === seat && state.offer.kind === "DRAW";
  return step(
    { ...state, moves: [...state.moves, uci], clock, since: now.getTime(), offer: keep ? state.offer : null },
    [{ type: "MOVE", seat, payload: { uci, san } }],
    result,
  );
}

/** How many half-moves a takeback undoes: back to the asker's own turn. */
function undoCount(state: ChessState, side: Side): number {
  const count = toMove(state) === side ? 2 : 1;
  return state.moves.length >= count ? count : 0;
}

function mayAsk(state: ChessState, seat: number, kind: OfferKind): boolean {
  if (state.over || state.offer) return false;
  const side = sideOf(state, seat);
  const count = state.moves.length;
  const last = state.asked[`${side}-${kind}`];
  // Once per round of moves; after a takeback the count has gone down.
  if (last !== undefined && count >= last && count < last + 2) return false;
  return kind === "DRAW" ? count >= 2 : state.settings.takebacks && undoCount(state, side) > 0;
}

function answer(state: ChessState, seat: number, accept: boolean, now: Date): Step<ChessState> {
  const { offer } = state;
  if (!offer || offer.seat === seat) throw new GameError(tKey("There is nothing to answer."));
  const log: LogEntry[] = [{ type: accept ? "ACCEPT" : "DECLINE", seat, payload: { kind: offer.kind } }];
  if (!accept) return step({ ...state, offer: null }, log);
  const clock = charged(state, now);
  if (offer.kind === "DRAW") return step({ ...state, clock }, log, { reason: "AGREEMENT", winners: [] });
  const count = undoCount(state, sideOf(state, offer.seat));
  if (!count) throw new GameError(tKey("There is no move to take back."));
  return step({ ...state, moves: state.moves.slice(0, -count), clock, since: now.getTime(), offer: null }, log);
}

export const chessEngine: GameEngine<ChessState, ChessMove> = {
  parseSettings: (raw) => ({ ...readChessSettings(raw) }),

  start: (seats, raw, { now, randomInt }, hostSeat) => {
    const settings = readChessSettings(raw);
    const guest = seats.find((seat) => seat !== hostSeat)!;
    const hostIsWhite = settings.color === "RANDOM" ? randomInt(2) === 0 : settings.color === "WHITE";
    const { base } = timeControl(settings.time);
    return step(
      {
        settings,
        white: hostIsWhite ? hostSeat : guest,
        black: hostIsWhite ? guest : hostSeat,
        moves: [],
        clock: base === null ? null : { w: base, b: base },
        since: now.getTime(),
        startedAt: now.getTime(),
        offer: null,
        asked: {},
        over: false,
      },
      [{ type: "START", seat: null, payload: {} }],
    );
  },

  parseMove: (raw) => {
    const parsed = moveSchema.safeParse(raw);
    if (!parsed.success) throw new GameError(tKey("That move isn't allowed."));
    return parsed.data;
  },

  // Offers and answers do not wait for your turn; playMove checks the rest.
  outOfTurn: (move) => move.type !== "MOVE",

  move: (state, seat, move, { now }) => {
    if (move.type === "MOVE") return playMove(state, seat, move.uci, now);
    if (move.type === "ANSWER") return answer(state, seat, move.accept, now);
    // Both players asked for the same thing: that is an agreement.
    if (move.kind === "DRAW" && state.offer?.kind === "DRAW" && state.offer.seat !== seat) return answer(state, seat, true, now);
    if (!mayAsk(state, seat, move.kind)) throw new GameError(tKey("You can't ask that right now."));
    return step(
      {
        ...state,
        offer: { kind: move.kind, seat },
        asked: { ...state.asked, [`${sideOf(state, seat)}-${move.kind}`]: state.moves.length },
      },
      [{ type: "OFFER", seat, payload: { kind: move.kind } }],
    );
  },

  timeout: (state, { now }) => {
    const late = toMove(state);
    const winner = other(late);
    const log: LogEntry[] = [{ type: "TIMEOUT", seat: seatOf(state, late), payload: {} }];
    const wins = canStillMate(replay(state.moves).chess, winner);
    return step(
      { ...state, clock: charged(state, now) },
      log,
      wins ? { reason: "TIMEOUT", winners: [seatOf(state, winner)] } : { reason: "TIMEOUT_DRAW", winners: [] },
    );
  },

  leave: (state, seat, { now }) =>
    step({ ...state, clock: charged(state, now) }, [{ type: "RESIGN", seat, payload: {} }], {
      reason: "RESIGN",
      winners: [seatOf(state, other(sideOf(state, seat)))],
    }),

  /** Whoever asks for the rematch hosts it and gets the other colour. */
  rematch: (state, seat) => ({ ...state.settings, color: sideOf(state, seat) === "w" ? "BLACK" : "WHITE" }),

  view: (state, seat): ChessView => {
    const { chess, san } = replay(state.moves);
    const plays = seat === state.white || seat === state.black;
    return {
      settings: state.settings,
      white: state.white,
      black: state.black,
      moves: state.moves,
      san,
      legal:
        !state.over && seat === seatOf(state, toMove(state))
          ? chess.moves({ verbose: true }).map((move) => move.from + move.to + (move.promotion ?? ""))
          : [],
      clock: state.clock,
      offer: state.offer,
      can: {
        draw: plays && mayAsk(state, seat!, "DRAW"),
        takeback: plays && mayAsk(state, seat!, "TAKEBACK"),
      },
      startedAt: new Date(state.startedAt).toISOString(),
    };
  },
};
