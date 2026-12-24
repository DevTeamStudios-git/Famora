import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Polygon } from 'react-native-svg';
import { BOLT, BOLT_SPARKS, CAPTURE_CHIPS, PIECE_COLORS, type Side } from '../../chess';

const hidden = {
  pointerEvents: 'none',
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

/** Runs from 0 to 1 once, then says it is over. */
function useOnce(duration: number) {
  const progress = useRef(new Animated.Value(0)).current;
  const [done, setDone] = useState(false);
  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) setDone(true);
    });
    return () => animation.stop();
  }, [duration, progress]);
  const at = <T extends number | string>(inputRange: number[], outputRange: T[]) =>
    progress.interpolate({ inputRange, outputRange: outputRange as number[], extrapolate: 'clamp' });
  /** Fast, then slowing. The native driver takes no easing here, so it is a few steps. */
  const out = (from: number, to: number, start: number, end: number) =>
    at(
      [0, 0.2, 0.45, 0.7, 1].map(step => from + (to - from) * step),
      [0, 0.49, 0.83, 0.97, 1].map(step => start + (end - start) * step),
    );
  return { at, out, done };
}

/** The taker lands on the square with a small bounce. */
export function Landing({ children }: { children: React.ReactNode }) {
  const { at } = useOnce(320);
  return (
    <Animated.View
      style={{
        transform: [{ scaleX: at([0, 0.45, 0.7, 1], [1.18, 1.1, 0.96, 1]) }, { scaleY: at([0, 0.45, 0.7, 1], [1.18, 0.88, 1.05, 1]) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

/** A ring and a few chips in the colour of the piece just taken. */
export function CaptureBurst({ side, cell, left, top }: { side: Side; cell: number; left: number; top: number }) {
  const { at, out, done } = useOnce(500);
  if (done) return null;
  const colors = PIECE_COLORS[side];
  return (
    <View testID="capture-burst" {...hidden} style={{ position: 'absolute', left, top, width: cell, height: cell }}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: cell,
            borderWidth: 3,
            borderColor: colors.shade,
            opacity: at([0, 0.8], [0.9, 0]),
            transform: [{ scale: out(0, 0.8, 0.35, 1.35) }],
          },
        ]}
      />
      {CAPTURE_CHIPS.map((chip, index) => {
        const size = chip.size * cell;
        return (
          <Animated.View
            key={index}
            style={{
              position: 'absolute',
              left: (cell - size) / 2,
              top: (cell - size) / 2,
              width: size,
              height: size,
              borderRadius: size * 0.28,
              backgroundColor: chip.light ? colors.base : colors.shade,
              opacity: at([0, 0.6, 1], [1, 1, 0]),
              transform: [
                { translateX: out(0, 1, 0, chip.x * cell) },
                { translateY: out(0, 1, 0, chip.y * cell) },
                { rotate: at([0, 1], ['0deg', `${chip.turn}deg`]) },
                { scale: at([0, 0.3, 1], [0.5, 1, 0.5]) },
              ],
            }}
          />
        );
      })}
    </View>
  );
}

/**
 * Lightning down the whole screen, through the square where a queen was taken.
 * `x` and `y` are the middle of that square inside the parent, which must sit
 * above its neighbours. It reaches past the parent on every side.
 */
export function QueenStrike({ x, y, cell }: { x: number; y: number; cell: number }) {
  const { at, out, done } = useOnce(1100);
  const { width, height } = useWindowDimensions();
  if (done) return null;
  const wide = cell * 3.2;
  const fade = at([0, 0.6, 1], [1, 1, 0]);
  return (
    <View testID="queen-strike" {...hidden} style={{ position: 'absolute', left: x, top: y, width: 0, height: 0 }}>
      <Animated.View
        style={{
          position: 'absolute',
          left: -width,
          top: -height,
          width: width * 2,
          height: height * 2,
          backgroundColor: '#fff6cf',
          opacity: at([0.1, 0.2, 0.56], [0, 0.5, 0]),
        }}
      />
      {/* Each half slides into view behind the edge it comes from. */}
      <View style={{ position: 'absolute', left: -wide / 2, top: -height * 0.7, width: wide, height: height * 0.7, overflow: 'hidden' }}>
        <Animated.View style={{ opacity: fade, transform: [{ translateY: at([0, 0.11], [-height * 0.7, 0]) }] }}>
          <Svg viewBox="0 0 100 100" preserveAspectRatio="none" width={wide} height={height * 0.7}>
            <Polygon points={BOLT.above} fill={BOLT.color} />
          </Svg>
        </Animated.View>
      </View>
      <View style={{ position: 'absolute', left: -wide / 2, top: -1, width: wide, height: height * 0.7, overflow: 'hidden' }}>
        <Animated.View style={{ opacity: fade, transform: [{ translateY: at([0.11, 0.2], [-height * 0.7, 0]) }] }}>
          <Svg viewBox="0 0 100 100" preserveAspectRatio="none" width={wide} height={height * 0.7}>
            <Polygon points={BOLT.below} fill={BOLT.color} />
          </Svg>
        </Animated.View>
      </View>
      {BOLT_SPARKS.map((spark, index) => {
        const size = spark.size * cell;
              return (
          <Animated.View
            key={index}
            style={{
              position: 'absolute',
              left: -size / 2,
              top: -size / 2,
              opacity: at([0.13, 0.22, 0.6, 0.82], [0, 1, 1, 0]),
              transform: [
                { translateX: out(0.13, 0.82, 0, spark.x * cell) },
                { translateY: out(0.13, 0.82, 0, spark.y * cell) },
                { rotate: `${spark.turn}deg` },
                { scale: at([0.13, 0.5], [0.3, 1]) },
              ],
            }}
          >
            <Svg viewBox="-4 -4 108 108" width={size} height={size}>
              <Polygon points={BOLT.spark} fill={BOLT.color} stroke={BOLT.edge} strokeWidth={6} strokeLinejoin="round" />
            </Svg>
          </Animated.View>
        );
      })}
    </View>
  );
}
