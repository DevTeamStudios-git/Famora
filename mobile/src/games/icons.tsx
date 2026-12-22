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
  | 'alert'
  | 'more'
  | 'check'
  | 'close'
  | 'settings'
  | 'chevron';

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
    case 'more':
      body = (
        <>
          {[5, 12, 19].map(y => (
            <Circle key={y} cx={12} cy={y} r={1.8} fill={color} />
          ))}
        </>
      );
      break;
    case 'check':
      body = <Path d="M5 12.5l4.5 4.5L19 7.5" {...stroke} strokeWidth={2.6} />;
      break;
    case 'close':
      body = <Path d="M6 6l12 12M18 6L6 18" {...stroke} />;
      break;
    case 'settings':
      // A gear: eight blunt teeth around a ring.
      body = (
        <>
          <Path
            d="M12 1.8V5M12 19v3.2M1.8 12H5M19 12h3.2M4.8 4.8L7 7M17 17l2.2 2.2M19.2 4.8L17 7M7 17l-2.2 2.2"
            {...stroke}
            strokeWidth={4}
            strokeLinecap="butt"
          />
          <Circle cx={12} cy={12} r={6.8} {...stroke} />
          <Circle cx={12} cy={12} r={2.6} {...stroke} />
        </>
      );
      break;
    case 'chevron':
      body = <Path d="M6 9.5l6 6 6-6" {...stroke} />;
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
