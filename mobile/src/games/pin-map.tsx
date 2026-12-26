import React, { useEffect, useState } from 'react';
import { Image, Pressable, View, type AccessibilityActionEvent, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import type { MapPoint } from '../builder';
import { t } from '../i18n';
import { usePlay } from './theme';

// A picture with pins on it, for map pin slides (the web's PinMap). Places are
// fractions of the picture's width and height, so every screen size agrees.

const STEP = 0.02;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

export type MapMarker = MapPoint & { kind: 'target' | 'mine' | 'other'; inside?: boolean };

export function PinMap({
  uri,
  label,
  maxHeight,
  markers = [],
  circle,
  onPick,
  onSize,
  testID,
}: {
  uri: string;
  /** What the picture is, for screen readers. */
  label: string;
  maxHeight: number;
  markers?: MapMarker[];
  /** The area a pin must land in. */
  circle?: { target: MapPoint; radius: number };
  /** Makes the picture tappable. */
  onPick?: (point: MapPoint) => void;
  /** The picture's width / height, once known. */
  onSize?: (aspect: number) => void;
  testID?: string;
}) {
  const play = usePlay();
  const [aspect, setAspect] = useState(0);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    let live = true;
    setAspect(0);
    Image.getSize(
      uri,
      (w, h) => {
        if (!live || !h) return;
        setAspect(w / h);
        onSize?.(w / h);
      },
      () => live && setAspect(4 / 3),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);
  // The box has the picture's own shape, so fractions of it are picture places.
  const width = aspect ? Math.min(room, maxHeight * aspect) : 0;
  const height = aspect ? width / aspect : 0;
  const current = markers.find(m => m.kind !== 'other');
  const press = (event: GestureResponderEvent) => {
    const { locationX, locationY } = event.nativeEvent;
    if (width && height) onPick?.({ x: clamp(locationX / width), y: clamp(locationY / height) });
  };
  // Screen reader users move the pin in steps.
  const nudge = ({ nativeEvent }: AccessibilityActionEvent) => {
    const move: Record<string, [number, number]> = { left: [-STEP, 0], right: [STEP, 0], up: [0, -STEP], down: [0, STEP] };
    const [dx, dy] = move[nativeEvent.actionName] ?? [0, 0];
    const from = current ?? { x: 0.5, y: 0.5 };
    onPick?.({ x: clamp(from.x + dx), y: clamp(from.y + dy) });
  };
  const diameter = circle ? circle.radius * 2 * width : 0;
  return (
    <View style={{ alignSelf: 'stretch', alignItems: 'center' }} onLayout={e => setRoom(e.nativeEvent.layout.width)}>
      <View style={{ width, height }}>
        <Pressable
          testID={testID}
          disabled={!onPick}
          onPress={press}
          accessible
          accessibilityRole={onPick ? 'button' : 'image'}
          accessibilityLabel={onPick ? t('{picture}: tap to place the pin', { picture: label }) : label}
          accessibilityActions={
            onPick
              ? [
                  { name: 'activate' },
                  { name: 'left', label: t('Move left') },
                  { name: 'right', label: t('Move right') },
                  { name: 'up', label: t('Move up') },
                  { name: 'down', label: t('Move down') },
                ]
              : undefined
          }
          onAccessibilityAction={nudge}
          style={{ width, height, borderRadius: 14, overflow: 'hidden' }}
        >
          <View pointerEvents="none">
            <Image source={{ uri }} accessibilityIgnoresInvertColors resizeMode="cover" style={{ width, height }} />
          </View>
        </Pressable>
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, width, height }}>
          {circle ? (
            <View
              testID="pin-circle"
              style={{
                position: 'absolute',
                width: diameter,
                height: diameter,
                left: circle.target.x * width - diameter / 2,
                top: circle.target.y * height - diameter / 2,
                borderRadius: diameter / 2,
                borderWidth: 2,
                borderColor: play.green,
              }}
            >
              <View style={{ flex: 1, borderRadius: diameter / 2, backgroundColor: play.green, opacity: 0.22 }} />
            </View>
          ) : null}
          {markers.map((marker, i) =>
            marker.kind === 'other' ? (
              <View
                key={i}
                testID="pin-other"
                style={{
                  position: 'absolute',
                  left: marker.x * width - 6,
                  top: marker.y * height - 6,
                  width: 12,
                  height: 12,
                  borderRadius: 6,
                  borderWidth: 2,
                  borderColor: '#fff',
                  backgroundColor: marker.inside ? play.green : play.coral,
                }}
              />
            ) : (
              // The pin's point sits exactly on its place.
              <View key={i} testID={`pin-${marker.kind}`} style={{ position: 'absolute', left: marker.x * width - 12, top: marker.y * height - 31 }}>
                <Svg width={24} height={32} viewBox="0 0 24 32">
                  <Path d="M12 31C12 31 2 18.5 2 11.5a10 10 0 0 1 20 0C22 18.5 12 31 12 31Z" fill={marker.kind === 'target' ? play.green : play.blue} stroke="#fff" strokeWidth={2} />
                  {marker.kind === 'target' ? (
                    <Path d="m7.5 11.5 3 3 6-6" fill="none" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
                  ) : (
                    <Circle cx={12} cy={11.5} r={3.5} fill="#fff" />
                  )}
                </Svg>
              </View>
            ),
          )}
        </View>
      </View>
    </View>
  );
}
