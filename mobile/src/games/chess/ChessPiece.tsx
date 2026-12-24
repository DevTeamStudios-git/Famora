import React from 'react';
import Svg, { Ellipse, Path } from 'react-native-svg';
import { PIECE_COLORS, PIECE_PATHS, PIECE_SHADOW, type Piece } from '../../chess';

/** Decorative: whatever holds it says which piece it is. */
export const ChessPiece = React.memo(function ChessPieceArt({ piece, size }: { piece: Piece; size: number }) {
  const colors = PIECE_COLORS[piece.side];
  const { body, details } = PIECE_PATHS[piece.kind];
  return (
    <Svg viewBox="0 0 64 64" width={size} height={size} pointerEvents="none">
      <Ellipse {...PIECE_SHADOW} />
      {body.map(d => (
        <Path key={`line-${d}`} d={d} fill={colors.line} stroke={colors.line} strokeWidth={3} strokeLinejoin="round" />
      ))}
      {body.map(d => (
        <Path key={d} d={d} fill={colors.base} />
      ))}
      {details.map(({ tone, d }, index) => (
        <Path key={index} d={d} fill={colors[tone]} />
      ))}
    </Svg>
  );
});
