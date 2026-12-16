import React from 'react';
import { View, type ViewStyle } from 'react-native';

/**
 * Famora line icons for Android.
 *
 * Semantic names mirror the Lucide icons used on the web (see the mapping
 * below), drawn with plain Views at a consistent 2dp stroke so the app needs
 * no extra native dependency. If a vector library (react-native-svg +
 * lucide-react-native) is added later, only this file has to change.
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
  | 'dot';

const STROKE = 2;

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
