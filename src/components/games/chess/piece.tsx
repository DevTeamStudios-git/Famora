import { PIECE_COLORS, PIECE_PATHS, type Piece } from "@/lib/games/chess";

/** Decorative: whatever holds it says which piece it is. */
export function ChessPiece({ piece, className }: { piece: Piece; className?: string }) {
  const { fill, line } = PIECE_COLORS[piece.side];
  const { body, detail } = PIECE_PATHS[piece.kind];
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden stroke={line} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round">
      {body.map((d) => <path key={d} d={d} fill={fill} />)}
      {detail.map((d) => <path key={d} d={d} fill="none" />)}
    </svg>
  );
}
