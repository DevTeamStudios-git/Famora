import React from 'react';
import Svg, { Path } from 'react-native-svg';
import { PIECE_COLORS, PIECE_PATHS, type Piece } from '../../chess';

/** Decorative: whatever holds it says which piece it is. */
export const ChessPiece = React.memo(function ChessPieceArt({ piece, size }: { piece: Piece; size: number }) {
  const { fill, line } = PIECE_COLORS[piece.side];
  const { body, detail } = PIECE_PATHS[piece.kind];
  const stroke = { stroke: line, strokeWidth: 2.5, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;
  return (
    <Svg viewBox="0 0 64 64" width={size} height={size} pointerEvents="none">
      {body.map(d => (
        <Path key={d} d={d} fill={fill} {...stroke} />
      ))}
      {detail.map(d => (
        <Path key={d} d={d} fill="none" {...stroke} />
      ))}
    </Svg>
  );
});
