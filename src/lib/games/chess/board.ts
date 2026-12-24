// Follows a list of moves the server has already accepted. It checks no rules.
import type { Side } from "./options";

export type PieceKind = "p" | "n" | "b" | "r" | "q" | "k";
export type Piece = { side: Side; kind: PieceKind };
/** 64 squares, a8 first and h1 last. */
export type Board = readonly (Piece | null)[];
export type Position = {
  board: Board;
  /** Pieces each side has taken, in order. */
  taken: Record<Side, PieceKind[]>;
};

/** Marks an English string for translation; the screen translates it. */
const tKey = <T extends string>(key: T): T => key;

export const PIECE_NAMES: Record<Side, Record<PieceKind, string>> = {
  w: { p: tKey("White pawn"), n: tKey("White knight"), b: tKey("White bishop"), r: tKey("White rook"), q: tKey("White queen"), k: tKey("White king") },
  b: { p: tKey("Black pawn"), n: tKey("Black knight"), b: tKey("Black bishop"), r: tKey("Black rook"), q: tKey("Black queen"), k: tKey("Black king") },
};
export const PROMOTIONS = ["q", "r", "b", "n"] as const satisfies readonly PieceKind[];

export const squareName = (index: number): string => `${"abcdefgh"[index % 8]}${8 - Math.floor(index / 8)}`;
export const squareIndex = (name: string): number => (8 - Number(name[1])) * 8 + "abcdefgh".indexOf(name[0]);
export const isDark = (index: number): boolean => (Math.floor(index / 8) + index) % 2 === 1;

const BACK_ROW: PieceKind[] = ["r", "n", "b", "q", "k", "b", "n", "r"];
const START: Position = {
  board: Array.from({ length: 64 }, (_, index) => {
    const row = Math.floor(index / 8);
    if (row === 0) return { side: "b", kind: BACK_ROW[index % 8] };
    if (row === 1) return { side: "b", kind: "p" };
    if (row === 6) return { side: "w", kind: "p" };
    return row === 7 ? { side: "w", kind: BACK_ROW[index % 8] } : null;
  }),
  taken: { w: [], b: [] },
};

export function applyMove(position: Position, uci: string): Position {
  const from = squareIndex(uci.slice(0, 2));
  const to = squareIndex(uci.slice(2, 4));
  const piece = position.board[from];
  if (!piece) return position;
  const board = [...position.board];
  let captured = board[to];
  board[from] = null;
  board[to] = uci[4] ? { ...piece, kind: uci[4] as PieceKind } : piece;
  if (piece.kind === "p" && from % 8 !== to % 8 && !captured) {
    // En passant: the pawn taken stands beside the start square.
    const beside = Math.floor(from / 8) * 8 + (to % 8);
    captured = board[beside];
    board[beside] = null;
  }
  if (piece.kind === "k" && Math.abs(to - from) === 2) {
    const [rook, next] = to > from ? [from + 3, from + 1] : [from - 4, from - 1];
    board[next] = board[rook];
    board[rook] = null;
  }
  const taken = captured ? { ...position.taken, [piece.side]: [...position.taken[piece.side], captured.kind] } : position.taken;
  return { board, taken };
}

/** The piece a move took and the square it stood on, or null. */
export type Capture = { square: string; piece: Piece };
export function captureOf(before: Position, uci: string): Capture | null {
  const [from, to] = [squareIndex(uci.slice(0, 2)), squareIndex(uci.slice(2, 4))];
  // En passant takes a pawn that stands beside the start square.
  const passed = before.board[from]?.kind === "p" && from % 8 !== to % 8 && !before.board[to];
  const at = passed ? Math.floor(from / 8) * 8 + (to % 8) : to;
  const piece = before.board[at];
  return piece ? { square: squareName(at), piece } : null;
}

/** The position before the first move and after each one. */
export function positionsOf(moves: readonly string[]): Position[] {
  const all = [START];
  for (const move of moves) all.push(applyMove(all[all.length - 1], move));
  return all;
}

export const kingSquare = (board: Board, side: Side): number =>
  board.findIndex((piece) => piece?.kind === "k" && piece.side === side);

const WORTH: Record<PieceKind, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
/** How far one side is ahead in pieces, counting promotions. */
export function lead(board: Board, side: Side): number {
  return board.reduce((sum, piece) => sum + (piece ? (piece.side === side ? 1 : -1) * WORTH[piece.kind] : 0), 0);
}

/** "9:05", "1:02:03", "0:07.4" near the end, or days and hours. */
export function clockText(ms: number): string {
  const left = Math.max(0, ms);
  if (left < 10_000) return `0:0${(Math.floor(left / 100) / 10).toFixed(1)}`;
  const total = Math.ceil(left / 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  const [hours, minutes, seconds] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

/** The game as a PGN file. Names are cleaned: they come from people. */
export function toPgn(game: { white: string; black: string; startedAt: string; san: readonly string[]; result: "1-0" | "0-1" | "1/2-1/2" | "*" }): string {
  const clean = (text: string) =>
    text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/["\\[\]{}]/g, "").trim().slice(0, 80) || "?";
  const tags: [string, string][] = [
    ["Event", "Famora"],
    ["Site", "?"],
    ["Date", game.startedAt.slice(0, 10).replace(/-/g, ".")],
    ["Round", "?"],
    ["White", clean(game.white)],
    ["Black", clean(game.black)],
    ["Result", game.result],
  ];
  const words = game.san.flatMap((move, index) => (index % 2 ? [move] : [`${index / 2 + 1}.`, move]));
  const lines = [""];
  for (const word of [...words, game.result]) {
    const last = lines[lines.length - 1];
    if (last && last.length + word.length + 1 > 79) lines.push(word);
    else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  }
  return `${tags.map(([name, value]) => `[${name} "${value}"]`).join("\n")}\n\n${lines.join("\n")}\n`;
}

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** The move in words, for screen readers: "White knight, g1 to f3, check". */
export function describeMove(before: Position, uci: string, san: string, t: Translate): string {
  const piece = before.board[squareIndex(uci.slice(0, 2))];
  if (!piece) return san;
  const parts = [
    san.startsWith("O-O")
      ? t("{piece}, castling", { piece: t(PIECE_NAMES[piece.side].k) })
      : t("{piece}, {from} to {to}", { piece: t(PIECE_NAMES[piece.side][piece.kind]), from: uci.slice(0, 2), to: uci.slice(2, 4) }),
  ];
  if (san.includes("x")) parts.push(t("takes a piece"));
  if (uci[4]) parts.push(t("promotion: {piece}", { piece: t(PIECE_NAMES[piece.side][uci[4] as PieceKind]) }));
  if (san.endsWith("#")) parts.push(t("checkmate"));
  else if (san.endsWith("+")) parts.push(t("check"));
  return parts.join(", ");
}

/** "2 d 4 h" for moves that may take days, else a clock. */
export function timeLeftText(ms: number, t: Translate): string {
  const hours = Math.floor(ms / 3_600_000);
  return hours >= 24 ? t("{days} d {hours} h", { days: Math.floor(hours / 24), hours: hours % 24 }) : clockText(ms);
}
