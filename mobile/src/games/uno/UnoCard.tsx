import React from 'react';
import { View } from 'react-native';
import Svg, { Path, Rect, Text as SvgText } from 'react-native-svg';
import { AppText } from '../../components';
import { t } from '../../i18n';
import { radius, space } from '../../theme';
import {
  CARD_COLORS,
  CARD_EDGE,
  CARD_HEIGHT,
  CARD_WIDTH,
  COLOR_NAMES,
  COLOR_SHAPES,
  cardArt,
  cardBack,
  type Card,
  type CardColor,
} from '../../uno';

/** Decorative: whatever holds it says which card it is. No card is a back. */
export const UnoCard = React.memo(function UnoCardArt({ card, width }: { card?: Card; width: number }) {
  const art = card ? cardArt(card) : cardBack();
  return (
    <Svg
      viewBox={`0 0 ${CARD_WIDTH} ${CARD_HEIGHT}`}
      width={width}
      height={(width * CARD_HEIGHT) / CARD_WIDTH}
      pointerEvents="none"
    >
      <Rect
        x={0.75}
        y={0.75}
        width={CARD_WIDTH - 1.5}
        height={CARD_HEIGHT - 1.5}
        rx={12.25}
        fill={CARD_EDGE}
        stroke="#1f2b3d"
        strokeOpacity={0.3}
        strokeWidth={1.5}
      />
      <Rect x={6} y={6} width={CARD_WIDTH - 12} height={CARD_HEIGHT - 12} rx={8} fill={art.fill} />
      {art.marks.map((mark, index) => (
        <Path
          key={index}
          d={mark.d}
          transform={`translate(${mark.x} ${mark.y}) scale(${mark.scale})`}
          fill={mark.fill ?? 'none'}
          stroke={mark.stroke}
          strokeWidth={mark.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {art.labels.map((label, index) => (
        <SvgText key={index} x={label.x} y={label.y} fontSize={label.size} fontWeight="700" textAnchor="middle" fill={art.ink}>
          {label.text}
        </SvgText>
      ))}
    </Svg>
  );
});

export function ColorShape({ color, size = 18 }: { color: CardColor; size?: number }) {
  return (
    <Svg viewBox="-1.3 -1.3 2.6 2.6" width={size} height={size} pointerEvents="none">
      <Path d={COLOR_SHAPES[color]} fill={CARD_COLORS[color].ink} />
    </Svg>
  );
}

/** A color by fill, shape and name. */
export function ColorChip({ color }: { color: CardColor }) {
  const { fill, ink } = CARD_COLORS[color];
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.xs,
        minHeight: 32,
        paddingHorizontal: space.md,
        borderRadius: radius.full,
        backgroundColor: fill,
      }}
    >
      <ColorShape color={color} size={14} />
      <AppText role="secondary" style={{ color: ink, fontWeight: '600' }}>
        {t(COLOR_NAMES[color])}
      </AppText>
    </View>
  );
}
