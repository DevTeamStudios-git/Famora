import { PIECE_COLORS, PIECE_PATHS, PIECE_SHADOW, type Piece } from "@/lib/games/chess";

/** Decorative: whatever holds it says which piece it is. */
export function ChessPiece({ piece, className }: { piece: Piece; className?: string }) {
  const colors = PIECE_COLORS[piece.side];
  const { body, details } = PIECE_PATHS[piece.kind];
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <ellipse {...PIECE_SHADOW} />
      <g fill={colors.line} stroke={colors.line} strokeWidth={3} strokeLinejoin="round">
        {body.map((d) => <path key={d} d={d} />)}
      </g>
      {body.map((d) => <path key={d} d={d} fill={colors.base} />)}
      {details.map(({ tone, d }, index) => <path key={index} d={d} fill={colors[tone]} />)}
    </svg>
  );
}
