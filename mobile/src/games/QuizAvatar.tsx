import React, { memo } from 'react';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';
import {
  AVATAR_VIEWBOX,
  avatarLayers,
  type AvatarConfig,
  type AvatarShape,
  type AvatarVariant,
  type AvatarView,
} from '../avatar';

function Shape({ shape }: { shape: AvatarShape }) {
  const paint = {
    fill: shape.fill ?? 'none',
    stroke: shape.stroke,
    strokeWidth: shape.strokeWidth,
    opacity: shape.opacity,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  switch (shape.kind) {
    case 'path':
      return <Path d={shape.d} {...paint} />;
    case 'circle':
      return <Circle cx={shape.cx} cy={shape.cy} r={shape.r} {...paint} />;
    case 'ellipse':
      return (
        <Ellipse
          cx={shape.cx}
          cy={shape.cy}
          rx={shape.rx}
          ry={shape.ry}
          {...paint}
        />
      );
    case 'rect':
      return (
        <Rect
          x={shape.x}
          y={shape.y}
          width={shape.width}
          height={shape.height}
          rx={shape.rx}
          {...paint}
        />
      );
  }
}

/**
 * A Quizora character, drawn from the same layers as on the web
 * (src/avatar is generated from src/lib/games/avatar). `bust` is head and
 * shoulders for chips and lists; `full` is the whole character.
 */
export const QuizAvatar = memo(function QuizAvatar({
  avatar,
  variant = 'bust',
  view = 'front',
  size,
  label,
}: {
  avatar: AvatarConfig;
  variant?: AvatarVariant;
  view?: AvatarView;
  /** Width; the height follows the variant's proportions. */
  size: number;
  /** Accessible name; hidden from screen readers when omitted. */
  label?: string;
}) {
  const [, , w, h] = AVATAR_VIEWBOX[variant].split(' ').map(Number);
  return (
    <Svg
      viewBox={AVATAR_VIEWBOX[variant]}
      width={size}
      height={(size * h) / w}
      accessible={!!label}
      accessibilityLabel={label}
      importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
    >
      {avatarLayers(avatar, variant, view).map((shape, i) => (
        <Shape key={i} shape={shape} />
      ))}
    </Svg>
  );
});
