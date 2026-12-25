import React from 'react';
import { View, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/**
 * Famora line icons for Android.
 *
 * Semantic names mirror the Lucide icons used on the web (see the mapping
 * below), at a consistent 2dp stroke. The first set is drawn with plain Views;
 * newer ones are react-native-svg paths.
 *
 *   home → Home · calendar → CalendarDays · chat → MessagesSquare
 *   tasks → ListChecks · notebook → BookOpen · contacts → ContactRound
 *   recipes → ChefHat · announcements → Megaphone · files → Folder
 *   memories → Images · polls → Vote · search → Search · more → Ellipsis
 */
export type IconName =
  | 'home'
  | 'calendar'
  | 'chat'
  | 'more'
  | 'grid'
  | 'search'
  | 'check'
  | 'close'
  | 'chevron-down'
  | 'chevron-right'
  | 'chevron-left'
  | 'chevron-first'
  | 'chevron-last'
  | 'chevron-up'
  | 'clock'
  | 'place'
  | 'video'
  | 'repeat'
  | 'tasks'
  | 'notebook'
  | 'contacts'
  | 'recipes'
  | 'announcements'
  | 'files'
  | 'memories'
  | 'polls'
  | 'mic'
  | 'stop'
  | 'play'
  | 'pause'
  | 'dot'
  | 'back'
  | 'plus'
  | 'more-vertical'
  | 'gamepad'
  | 'mail'
  | 'people'
  | 'bell'
  | 'bell-off'
  | 'sliders'
  | 'shield'
  | 'lock'
  | 'attach'
  | 'send'
  | 'filter'
  | 'reply'
  | 'bookmark'
  | 'pin'
  | 'pencil'
  | 'trash'
  | 'download'
  | 'file'
  | 'phone'
  | 'link'
  | 'code'
  | 'shared'
  | 'alarm'
  | 'hourglass'
  | 'stopwatch'
  | 'globe'
  | 'sun'
  | 'moon'
  | 'flag'
  | 'reset';

/** The icon of each family tool, by its server key. */
export const toolIcons: Record<string, IconName | undefined> = {
  tasks: 'tasks',
  notebook: 'notebook',
  personal: 'lock',
  contacts: 'contacts',
  recipes: 'recipes',
  announcements: 'announcements',
  files: 'files',
  memories: 'memories',
  polls: 'polls',
};

const STROKE = 2;

/** Newer icons are vector paths on the same 20×20 grid. */
const PATHS: Partial<Record<IconName, string>> = {
  pause: 'M7 5v10M13 5v10',
  back: 'M16.5 10h-13M9 4.5 3.5 10 9 15.5',
  plus: 'M10 4v12M4 10h12',
  'chevron-left': 'M12.5 4.5 7 10l5.5 5.5',
  'chevron-first': 'M15 4.5 9.5 10l5.5 5.5M5.5 4.5v11',
  'chevron-last': 'M5 4.5 10.5 10 5 15.5M14.5 4.5v11',
  'chevron-up': 'M4.5 12.5 10 7l5.5 5.5',
  clock: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM10 6v4.2l2.8 1.6',
  place: 'M10 17.5s5.5-4.9 5.5-9a5.5 5.5 0 0 0-11 0c0 4.1 5.5 9 5.5 9ZM10 10.3a1.9 1.9 0 1 0 0-3.8 1.9 1.9 0 0 0 0 3.8Z',
  video: 'M2.5 5.5h10v9h-10zM12.5 9l5-2.8v7.6l-5-2.8',
  repeat: 'M4 9V8a2.5 2.5 0 0 1 2.5-2.5H16M13.5 3 16 5.5 13.5 8M16 11v1a2.5 2.5 0 0 1-2.5 2.5H4M6.5 17 4 14.5 6.5 12',
  'more-vertical': 'M10 4.5v.01M10 10v.01M10 15.5v.01',
  gamepad:
    'M6 5.5h8a4 4 0 0 1 3.9 4.6l-.5 3a2 2 0 0 1-3.5 1L12.5 12h-5l-1.4 2.1a2 2 0 0 1-3.5-1l-.5-3A4 4 0 0 1 6 5.5ZM6.8 7.6v2.4M5.6 8.8H8M13.2 8.8v.01',
  mail: 'M2.5 4.5h15v11h-15zM3 5l7 6 7-6',
  people:
    'M7.5 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 16.5c0-2.9 2.4-4.6 5.5-4.6s5.5 1.7 5.5 4.6M13 3.8a3 3 0 0 1 0 5.4M15.2 12.2c1.8.7 2.8 2.2 2.8 4.3',
  bell: 'M5 8.5a5 5 0 0 1 10 0c0 3.8 1.7 5 1.7 5H3.3S5 12.3 5 8.5ZM8.2 16.6a2 2 0 0 0 3.6 0',
  'bell-off':
    'M7 4.5a5 5 0 0 1 8 4c0 1.6.3 2.7.7 3.5M13.5 13.5H3.3S5 12.3 5 8.5c0-.5.1-1 .2-1.4M8.2 16.6a2 2 0 0 0 3.6 0M3 3l14 14',
  sliders: 'M3 6h6M13.5 6H17M3 14h3.5M11 14h6M11.2 3.8v4.4M8.8 11.8v4.4',
  shield: 'M10 2.5 16 5v4.6c0 3.8-2.5 6.5-6 7.9-3.5-1.4-6-4.1-6-7.9V5ZM7.4 9.9l1.9 1.9 3.3-3.7',
  lock: 'M4.5 9h11v8h-11zM7 9V6.3a3 3 0 0 1 6 0V9',
  attach:
    'M16.5 9.3 10 15.8a3.6 3.6 0 0 1-5.1-5.1l6.8-6.8a2.4 2.4 0 0 1 3.4 3.4l-6.7 6.7a1.2 1.2 0 0 1-1.7-1.7l5.9-5.9',
  send: 'M17 3 9 11M17 3l-5 14-3-6-6-3z',
  filter: 'M3 5h14M6 10h8M8.5 15h3',
  reply: 'M8 5 3.5 9.5 8 14M3.5 9.5h8a5 5 0 0 1 5 5V16',
  bookmark: 'M5.5 3h9v14L10 13.5 5.5 17z',
  pin: 'M10 12.5V17M6.5 3h7M7.5 3v5L5 12.5h10L12.5 8V3',
  pencil: 'm3.5 16.5.8-3.7 9.2-9.2a1.6 1.6 0 0 1 2.3 0l.6.6a1.6 1.6 0 0 1 0 2.3l-9.2 9.2z',
  trash: 'M3.5 5.5h13M8 5.5v-2h4v2M5.5 5.5l.7 11h7.6l.7-11M8.5 8.8v4.6M11.5 8.8v4.6',
  download: 'M10 3v9M6 8.5l4 4 4-4M3.5 16.5h13',
  file: 'M5 2.5h6.5L15 6v11.5H5zM11 3v3.5h3.5',
  phone:
    'M4 3h3l1.5 4-2 1.4a10 10 0 0 0 5.1 5.1l1.4-2 4 1.5v3a1.3 1.3 0 0 1-1.4 1.3A13.2 13.2 0 0 1 2.7 4.4 1.3 1.3 0 0 1 4 3Z',
  code: 'M7 5.5 2.5 10 7 14.5M13 5.5l4.5 4.5-4.5 4.5',
  alarm: 'M10 17a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM10 8v3.2l2 1.3M2.8 6 5.5 3.4M17.2 6l-2.7-2.6',
  hourglass: 'M5 3h10M5 17h10M6 3v2.2c0 2 4 3.3 4 4.8s-4 2.8-4 4.8V17M14 3v2.2c0 2-4 3.3-4 4.8s4 2.8 4 4.8V17',
  stopwatch: 'M10 17.2a6.2 6.2 0 1 0 0-12.4 6.2 6.2 0 0 0 0 12.4ZM8 2.5h4M10 2.5v2.3M10 11l2.4-2.4',
  globe: 'M10 17.2a7.2 7.2 0 1 0 0-14.4 7.2 7.2 0 0 0 0 14.4ZM2.8 10h14.4M10 2.8c2.2 2 3.2 4.5 3.2 7.2s-1 5.2-3.2 7.2c-2.2-2-3.2-4.5-3.2-7.2s1-5.2 3.2-7.2Z',
  sun: 'M10 13.3a3.3 3.3 0 1 0 0-6.6 3.3 3.3 0 0 0 0 6.6ZM10 2v1.5M10 16.5V18M2 10h1.5M16.5 10H18M4.3 4.3l1.1 1.1M14.6 14.6l1.1 1.1M4.3 15.7l1.1-1.1M14.6 5.4l1.1-1.1',
  moon: 'M16.5 11.8A7 7 0 0 1 8.2 3.5a7 7 0 1 0 8.3 8.3Z',
  flag: 'M5 17.5V3.5M5 4h9.5l-2 3.3 2 3.3H5',
  reset: 'M4 4v4h4M4.3 8A6.5 6.5 0 1 1 3.5 11',
  shared: 'M2.5 15.5v-11h5l2 2h8v9zM8 11h5M11 9l2 2-2 2',
  link: 'M8.3 11.7a3 3 0 0 0 4.3 0l3-3a3 3 0 0 0-4.3-4.3l-1 1M11.7 8.3a3 3 0 0 0-4.3 0l-3 3a3 3 0 0 0 4.3 4.3l1-1',
};

export function Icon({
  name,
  color,
  size = 20,
  style,
}: {
  name: IconName;
  color: string;
  size?: number;
  style?: ViewStyle;
}) {
  const s = size / 20; // design grid is 20×20
  const box: ViewStyle = {
    width: size,
    height: size,
    alignItems: 'center',
    justifyContent: 'center',
  };
  const line = STROKE * Math.max(0.9, s);
  const abs = (v: ViewStyle): ViewStyle => ({ position: 'absolute', ...v });
  const outline = (v: ViewStyle): ViewStyle =>
    abs({ borderColor: color, borderWidth: line, ...v });
  const bar = (v: ViewStyle): ViewStyle =>
    abs({ backgroundColor: color, borderRadius: line / 2, ...v });

  const path = PATHS[name];
  if (path)
    return (
      <Svg width={size} height={size} viewBox="0 0 20 20" style={style}>
        <Path
          d={path}
          stroke={color}
          strokeWidth={name === 'more-vertical' ? 3 : STROKE}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </Svg>
    );

  let parts: React.ReactNode = null;
  switch (name) {
    case 'home':
      parts = (
        <>
          <View
            style={outline({
              width: 11 * s,
              height: 11 * s,
              top: 3.2 * s,
              borderRightWidth: 0,
              borderBottomWidth: 0,
              transform: [{ rotate: '45deg' }],
            })}
          />
          <View
            style={outline({
              width: 12 * s,
              height: 8 * s,
              bottom: 2.5 * s,
              borderTopWidth: 0,
              borderBottomLeftRadius: 2 * s,
              borderBottomRightRadius: 2 * s,
            })}
          />
        </>
      );
      break;
    case 'calendar':
      parts = (
        <>
          <View
            style={outline({
              width: 15 * s,
              height: 13 * s,
              bottom: 2.5 * s,
              borderRadius: 2.5 * s,
            })}
          />
          <View style={bar({ width: 15 * s, height: line, top: 8.5 * s })} />
          <View
            style={bar({ width: line, height: 4 * s, top: 2 * s, left: 6.5 * s })}
          />
          <View
            style={bar({ width: line, height: 4 * s, top: 2 * s, right: 6.5 * s })}
          />
        </>
      );
      break;
    case 'chat':
      parts = (
        <>
          <View
            style={outline({
              width: 15 * s,
              height: 11 * s,
              top: 3 * s,
              borderRadius: 3 * s,
            })}
          />
          <View
            style={bar({
              width: line,
              height: 5 * s,
              bottom: 2 * s,
              left: 6 * s,
              transform: [{ rotate: '35deg' }],
            })}
          />
        </>
      );
      break;
    case 'more':
      parts = (
        <View style={{ flexDirection: 'row', gap: 3 * s }}>
          {[0, 1, 2].map(i => (
            <View
              key={i}
              style={{
                width: 3 * s,
                height: 3 * s,
                borderRadius: 2 * s,
                backgroundColor: color,
              }}
            />
          ))}
        </View>
      );
      break;
    case 'grid':
      parts = (
        <View
          style={{ width: 15 * s, flexDirection: 'row', flexWrap: 'wrap', gap: 3 * s }}
        >
          {[0, 1, 2, 3].map(i => (
            <View
              key={i}
              style={{
                width: 6 * s,
                height: 6 * s,
                borderRadius: 1.5 * s,
                borderWidth: line,
                borderColor: color,
              }}
            />
          ))}
        </View>
      );
      break;
    case 'search':
      parts = (
        <>
          <View
            style={outline({
              width: 11 * s,
              height: 11 * s,
              top: 3 * s,
              left: 3 * s,
              borderRadius: 6 * s,
            })}
          />
          <View
            style={bar({
              width: line,
              height: 5.5 * s,
              bottom: 2.2 * s,
              right: 4 * s,
              transform: [{ rotate: '-45deg' }],
            })}
          />
        </>
      );
      break;
    case 'check':
      parts = (
        <View
          style={outline({
            width: 6 * s,
            height: 11 * s,
            top: 3 * s,
            borderTopWidth: 0,
            borderLeftWidth: 0,
            transform: [{ rotate: '45deg' }],
          })}
        />
      );
      break;
    case 'close':
      parts = (
        <>
          <View
            style={bar({
              width: line,
              height: 14 * s,
              transform: [{ rotate: '45deg' }],
            })}
          />
          <View
            style={bar({
              width: line,
              height: 14 * s,
              transform: [{ rotate: '-45deg' }],
            })}
          />
        </>
      );
      break;
    case 'chevron-down':
    case 'chevron-right':
      parts = (
        <View
          style={outline({
            width: 7 * s,
            height: 7 * s,
            borderTopWidth: 0,
            borderLeftWidth: 0,
            ...(name === 'chevron-down'
              ? { top: 5.5 * s, transform: [{ rotate: '45deg' }] }
              : { left: 5.5 * s, transform: [{ rotate: '-45deg' }] }),
          })}
        />
      );
      break;
    case 'tasks':
      parts = (
        <>
          <View
            style={outline({
              width: 4 * s,
              height: 7 * s,
              top: 2.5 * s,
              left: 3.5 * s,
              borderTopWidth: 0,
              borderLeftWidth: 0,
              transform: [{ rotate: '45deg' }],
            })}
          />
          <View style={bar({ width: 6 * s, height: line, top: 6 * s, right: 2.5 * s })} />
          <View style={bar({ width: 14 * s, height: line, top: 11 * s, right: 2.5 * s })} />
          <View style={bar({ width: 14 * s, height: line, top: 15.5 * s, right: 2.5 * s })} />
        </>
      );
      break;
    case 'notebook':
      parts = (
        <>
          <View
            style={outline({
              width: 14 * s,
              height: 16 * s,
              borderRadius: 2.5 * s,
            })}
          />
          <View style={bar({ width: 7 * s, height: line, top: 7 * s })} />
          <View style={bar({ width: 7 * s, height: line, top: 11 * s })} />
        </>
      );
      break;
    case 'contacts':
      parts = (
        <>
          <View
            style={outline({
              width: 7 * s,
              height: 7 * s,
              top: 2.5 * s,
              borderRadius: 4 * s,
            })}
          />
          <View
            style={outline({
              width: 14 * s,
              height: 8 * s,
              bottom: 1 * s,
              borderBottomWidth: 0,
              borderTopLeftRadius: 7 * s,
              borderTopRightRadius: 7 * s,
            })}
          />
        </>
      );
      break;
    case 'recipes':
      parts = (
        <>
          <View
            style={outline({
              width: 15 * s,
              height: 8 * s,
              bottom: 3 * s,
              borderTopWidth: 0,
              borderBottomLeftRadius: 7 * s,
              borderBottomRightRadius: 7 * s,
            })}
          />
          <View style={bar({ width: 17 * s, height: line, top: 8.5 * s })} />
          <View style={bar({ width: line, height: 4 * s, top: 2.5 * s, left: 7.5 * s })} />
          <View style={bar({ width: line, height: 4 * s, top: 2.5 * s, right: 7.5 * s })} />
        </>
      );
      break;
    case 'announcements':
      parts = (
        <>
          <View style={bar({ width: line, height: 16 * s, left: 4 * s })} />
          <View
            style={outline({
              width: 11 * s,
              height: 8 * s,
              top: 2.5 * s,
              left: 4 * s,
              borderLeftWidth: 0,
              borderTopRightRadius: 2 * s,
              borderBottomRightRadius: 2 * s,
            })}
          />
        </>
      );
      break;
    case 'files':
      parts = (
        <>
          <View
            style={outline({
              width: 16 * s,
              height: 12 * s,
              bottom: 3 * s,
              borderRadius: 2.5 * s,
            })}
          />
          <View
            style={bar({ width: 6 * s, height: line, top: 4 * s, left: 2 * s })}
          />
        </>
      );
      break;
    case 'memories':
      parts = (
        <>
          <View
            style={outline({
              width: 16 * s,
              height: 13 * s,
              borderRadius: 2.5 * s,
            })}
          />
          <View
            style={abs({
              width: 3.5 * s,
              height: 3.5 * s,
              top: 6 * s,
              left: 5 * s,
              borderRadius: 2 * s,
              backgroundColor: color,
            })}
          />
          <View
            style={bar({
              width: 9 * s,
              height: line,
              bottom: 7 * s,
              right: 3.5 * s,
              transform: [{ rotate: '-35deg' }],
            })}
          />
        </>
      );
      break;
    case 'polls':
      parts = (
        <View
          style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3 * s, height: 14 * s }}
        >
          {[8, 14, 11].map((h, i) => (
            <View
              key={i}
              style={{
                width: line,
                height: h * s,
                borderRadius: line / 2,
                backgroundColor: color,
              }}
            />
          ))}
        </View>
      );
      break;
    case 'mic':
      parts = (
        <>
          <View
            style={outline({
              width: 7 * s,
              height: 11 * s,
              top: 1.5 * s,
              borderRadius: 4 * s,
            })}
          />
          <View
            style={outline({
              width: 12 * s,
              height: 6 * s,
              top: 8 * s,
              borderTopWidth: 0,
              borderBottomLeftRadius: 6 * s,
              borderBottomRightRadius: 6 * s,
            })}
          />
          <View style={bar({ width: line, height: 3.5 * s, bottom: 1 * s })} />
        </>
      );
      break;
    case 'stop':
      parts = (
        <View
          style={{
            width: 11 * s,
            height: 11 * s,
            borderRadius: 2 * s,
            backgroundColor: color,
          }}
        />
      );
      break;
    case 'play':
      parts = (
        <View
          style={{
            marginLeft: 3 * s,
            width: 0,
            height: 0,
            borderTopWidth: 6.5 * s,
            borderBottomWidth: 6.5 * s,
            borderLeftWidth: 11 * s,
            borderTopColor: 'transparent',
            borderBottomColor: 'transparent',
            borderLeftColor: color,
          }}
        />
      );
      break;
    case 'dot':
      parts = (
        <View
          style={{
            width: 7 * s,
            height: 7 * s,
            borderRadius: 4 * s,
            backgroundColor: color,
          }}
        />
      );
      break;
  }
  return (
    <View
      style={[box, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {parts}
    </View>
  );
}
