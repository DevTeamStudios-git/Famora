import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

/**
 * Line icons for the Quizora library and builder, drawn on a 24×24 grid with
 * a 2-unit stroke like the rest of Famora's icons.
 */
export type QuizIconName =
  | 'plus'
  | 'up'
  | 'down'
  | 'copy'
  | 'trash'
  | 'image'
  | 'grip'
  | 'eye'
  | 'share'
  | 'pencil'
  | 'play'
  | 'clock'
  | 'star'
  | 'alert';

export function QuizIcon({
  name,
  color,
  size = 20,
}: {
  name: QuizIconName;
  color: string;
  size?: number;
}) {
  const stroke = {
    stroke: color,
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  let body: React.ReactNode;
  switch (name) {
    case 'plus':
      body = <Path d="M12 5v14M5 12h14" {...stroke} />;
      break;
    case 'up':
      body = <Path d="M12 19V5M6 11l6-6 6 6" {...stroke} />;
      break;
    case 'down':
      body = <Path d="M12 5v14M6 13l6 6 6-6" {...stroke} />;
      break;
    case 'copy':
      body = (
        <>
          <Rect x={8} y={8} width={12} height={12} rx={2} {...stroke} />
          <Path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" {...stroke} />
        </>
      );
      break;
    case 'trash':
      body = (
        <Path
          d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"
          {...stroke}
        />
      );
      break;
    case 'image':
      body = (
        <>
          <Rect x={3} y={4} width={18} height={16} rx={2} {...stroke} />
          <Circle cx={9} cy={10} r={2} {...stroke} />
          <Path d="M21 16l-5-5-9 9" {...stroke} />
        </>
      );
      break;
    case 'grip':
      body = (
        <>
          {[6, 12, 18].map(y => (
            <React.Fragment key={y}>
              <Circle cx={9} cy={y} r={1.4} fill={color} />
              <Circle cx={15} cy={y} r={1.4} fill={color} />
            </React.Fragment>
          ))}
        </>
      );
      break;
    case 'eye':
      body = (
        <>
          <Path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" {...stroke} />
          <Circle cx={12} cy={12} r={3} {...stroke} />
        </>
      );
      break;
    case 'share':
      body = (
        <>
          <Circle cx={18} cy={5} r={2.5} {...stroke} />
          <Circle cx={6} cy={12} r={2.5} {...stroke} />
          <Circle cx={18} cy={19} r={2.5} {...stroke} />
          <Path d="M8.2 10.8l7.6-4.5M8.2 13.2l7.6 4.5" {...stroke} />
        </>
      );
      break;
    case 'pencil':
      body = <Path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" {...stroke} />;
      break;
    case 'play':
      body = <Path d="M7 4.5v15l12-7.5-12-7.5z" {...stroke} />;
      break;
    case 'clock':
      body = (
        <>
          <Circle cx={12} cy={12} r={9} {...stroke} />
          <Path d="M12 7v5l3 2" {...stroke} />
        </>
      );
      break;
    case 'star':
      body = (
        <Path
          d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5z"
          {...stroke}
        />
      );
      break;
    case 'alert':
      body = (
        <>
          <Circle cx={12} cy={12} r={9} {...stroke} />
          <Path d="M12 7.5v5.5M12 16.5v.01" {...stroke} />
        </>
      );
      break;
  }
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {body}
    </Svg>
  );
}
