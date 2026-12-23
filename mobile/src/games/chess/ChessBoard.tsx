import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Polygon } from 'react-native-svg';
import { AppText, Button } from '../../components';
import {
  BOARD_COLORS,
  KING_SHARDS,
  KING_SHARD_SHAPES,
  PIECE_COLORS,
  PIECE_NAMES,
  PROMOTIONS,
  isDark,
  squareIndex,
  squareName,
  type Board,
  type Piece,
  type Side,
} from '../../chess';
import { t } from '../../i18n';
import { radius, space, usePalette } from '../../theme';
import { usePlay } from '../theme';
import { ChessPiece } from './ChessPiece';

const DRAG_START_PX = 5;
/** Largest board, for tablets. */
const MAX_BOARD = 560;

/** The square a piece lands on when dragged this far, or null off the board. */
export function dropSquare(from: string, dx: number, dy: number, cell: number, bottom: Side): string | null {
  const at = bottom === 'w' ? squareIndex(from) : 63 - squareIndex(from);
  const column = (at % 8) + Math.round(dx / cell);
  const row = Math.floor(at / 8) + Math.round(dy / cell);
  if (column < 0 || column > 7 || row < 0 || row > 7) return null;
  const index = row * 8 + column;
  return squareName(bottom === 'w' ? index : 63 - index);
}

/**
 * The board. Tap a piece and then a square, or drag it. It only offers the
 * moves the server listed as legal.
 */
export function ChessBoard({
  board,
  bottom,
  legal,
  lastMove,
  checked,
  checkmated,
  onMove,
}: {
  board: Board;
  /** The side shown at the bottom. */
  bottom: Side;
  legal: readonly string[];
  lastMove: string | null;
  /** The square of a king in check. */
  checked: string | null;
  /** The square of a king checkmated on the latest move, which then bursts. */
  checkmated: string | null;
  onMove: (uci: string) => void;
}) {
  const play = usePlay();
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [promoting, setPromoting] = useState<string | null>(null);
  // The phone's setting (null until it is known) or Famora's own.
  const [phoneReduces, setPhoneReduces] = useState<boolean | null>(null);
  const reduceMotion = usePalette().reducedMotion || phoneReduces;
  const offset = useRef(new Animated.ValueXY()).current;
  const grid = useRef<React.ComponentRef<typeof View>>(null);
  const touched = useRef<string | null>(null);
  const moving = useRef(false);
  const cell = width / 8;

  useEffect(() => {
    let disposed = false;
    AccessibilityInfo.isReduceMotionEnabled().then(
      enabled => {
        if (!disposed) setPhoneReduces(enabled);
      },
      () => {
        if (!disposed) setPhoneReduces(false);
      },
    );
    return () => {
      disposed = true;
    };
  }, []);

  const movable = useMemo(() => new Set(legal.map(move => move.slice(0, 2))), [legal]);
  const from = dragging ?? selected;
  const targets = new Set(from ? legal.filter(move => move.startsWith(from)).map(move => move.slice(2, 4)) : []);
  const order = Array.from({ length: 64 }, (_, index) => (bottom === 'w' ? index : 63 - index));

  const attempt = (origin: string, to: string) => {
    const moves = legal.filter(move => move.startsWith(origin + to));
    if (!moves.length) return false;
    setSelected(null);
    if (moves.length > 1) setPromoting(origin + to);
    else onMove(moves[0]);
    return true;
  };
  const press = (name: string) => {
    if (selected && attempt(selected, name)) return;
    setSelected(movable.has(name) && name !== selected ? name : null);
  };

  // The responder is made once, so it reads the latest values through a ref.
  const latest = useRef({ attempt, press, movable, cell, bottom });
  latest.current = { attempt, press, movable, cell, bottom };
  const pan = useRef(
    PanResponder.create({
      // Claiming the touch at once keeps the page from scrolling under the
      // piece. Every other square stays an ordinary button.
      onStartShouldSetPanResponderCapture: ({ nativeEvent }) => {
        const { cell: size, bottom: side, movable: own } = latest.current;
        const box = grid.current?.getBoundingClientRect();
        if (!box || !size) return false;
        const corner = squareName(side === 'w' ? 0 : 63);
        const name = dropSquare(
          corner,
          nativeEvent.pageX - box.x - size / 2,
          nativeEvent.pageY - box.y - size / 2,
          size,
          side,
        );
        touched.current = name && own.has(name) ? name : null;
        return !!touched.current;
      },
      onPanResponderMove: (_event, { dx, dy }) => {
        offset.setValue({ x: dx, y: dy });
        if (moving.current || Math.hypot(dx, dy) <= DRAG_START_PX) return;
        moving.current = true;
        setSelected(null);
        setDragging(touched.current);
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: (_event, { dx, dy }) => {
        const { cell: size, bottom: side } = latest.current;
        const origin = touched.current;
        if (origin && !moving.current) latest.current.press(origin);
        else if (origin) {
          const to = dropSquare(origin, dx, dy, size, side);
          if (to && to !== origin) latest.current.attempt(origin, to);
        }
        stop();
      },
      onPanResponderTerminate: () => stop(),
    }),
  ).current;
  const stop = () => {
    touched.current = null;
    moving.current = false;
    setDragging(null);
  };

  const mover = legal.length ? board[squareIndex(legal[0].slice(0, 2))]?.side : undefined;
  const lifted = dragging ? board[squareIndex(dragging)] : null;
  const liftedAt = dragging ? order.indexOf(squareIndex(dragging)) : 0;
  const fill = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;

  return (
    <View
      testID="chess-board"
      onLayout={event => setWidth(Math.floor(Math.min(event.nativeEvent.layout.width, MAX_BOARD) / 8) * 8)}
      style={{ width: '100%', alignItems: 'center' }}
    >
      <View
        ref={grid}
        {...pan.panHandlers}
        style={{ width, height: width, flexDirection: 'row', flexWrap: 'wrap' }}
      >
        {width
          ? order.map((index, at) => {
              const name = squareName(index);
              const piece = board[index];
              const dark = isDark(index);
              const target = targets.has(name);
              const last = lastMove?.slice(0, 2) === name || lastMove?.slice(2, 4) === name;
              const mate = piece?.kind === 'k' && name === checkmated;
              const check = piece?.kind === 'k' && name === checked && !mate;
              const ink = dark ? BOARD_COLORS.darkText : BOARD_COLORS.lightText;
              const words = [
                name,
                piece ? t(PIECE_NAMES[piece.side][piece.kind]) : t('empty'),
                name === checked ? t('in check') : '',
                target ? t('you can move here') : '',
              ];
              return (
                <Pressable
                  key={name}
                  testID={`square-${name}`}
                  accessibilityRole="button"
                  accessibilityLabel={words.filter(Boolean).join(', ')}
                  accessibilityState={{ selected: name === selected }}
                  onPress={() => press(name)}
                  style={{
                    width: cell,
                    height: cell,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: dark ? BOARD_COLORS.dark : BOARD_COLORS.light,
                    zIndex: mate ? 10 : undefined,
                  }}
                >
                  {last ? <View style={[fill, { backgroundColor: '#e7b65a99' }]} /> : null}
                  {name === from ? (
                    <View style={[fill, { borderWidth: 3, borderColor: '#1f2b3d', backgroundColor: '#e7b65a80' }]} />
                  ) : null}
                  {name === checked ? (
                    <View style={[fill, { borderWidth: 4, borderColor: '#b3261e', backgroundColor: '#b3261e59' }]} />
                  ) : null}
                  {at % 8 === 0 ? <Coordinate text={name[1]} color={ink} style={{ left: 2, top: 0 }} /> : null}
                  {at >= 56 ? <Coordinate text={name[0]} color={ink} style={{ right: 2, bottom: 0 }} /> : null}
                  {piece ? (
                    mate ? (
                      <ExplodingKing piece={piece} size={cell * 0.88} cell={cell} reduceMotion={reduceMotion} />
                    ) : check && reduceMotion === false ? (
                      <TremblingKing piece={piece} size={cell * 0.88} dimmed={dragging === name} />
                    ) : (
                      <View style={{ opacity: dragging === name ? 0.3 : 1 }}>
                        <ChessPiece piece={piece} size={cell * 0.88} />
                      </View>
                    )
                  ) : null}
                  {target ? (
                    <View
                      style={
                        piece
                          ? {
                              position: 'absolute',
                              width: cell * 0.94,
                              height: cell * 0.94,
                              borderRadius: cell,
                              borderWidth: 4,
                              borderColor: '#1f2b3d8c',
                            }
                          : {
                              position: 'absolute',
                              width: cell * 0.3,
                              height: cell * 0.3,
                              borderRadius: cell,
                              backgroundColor: '#1f2b3d73',
                            }
                      }
                    />
                  ) : null}
                </Pressable>
              );
            })
          : null}
        {lifted ? (
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: (liftedAt % 8) * cell - cell * 0.1,
              top: Math.floor(liftedAt / 8) * cell - cell * 0.1,
              transform: offset.getTranslateTransform(),
            }}
          >
            <ChessPiece piece={lifted} size={cell * 1.2} />
          </Animated.View>
        ) : null}
      </View>
      <Modal visible={!!promoting && !!mover} transparent animationType="fade" onRequestClose={() => setPromoting(null)}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.lg, backgroundColor: '#0009' }}>
          <View
            accessibilityViewIsModal
            style={{ gap: space.md, padding: space.lg, borderRadius: radius.panel, backgroundColor: play.stage, alignItems: 'center' }}
          >
            <AppText accessibilityRole="header" style={{ color: play.stageText }}>
              {t('Your pawn becomes…')}
            </AppText>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              {PROMOTIONS.map(kind => (
                <Pressable
                  key={kind}
                  testID={`promote-${kind}`}
                  accessibilityRole="button"
                  accessibilityLabel={mover ? t(PIECE_NAMES[mover][kind]) : undefined}
                  onPress={() => {
                    setPromoting(null);
                    if (promoting) onMove(promoting + kind);
                  }}
                  style={{ padding: 4, borderRadius: radius.control, backgroundColor: BOARD_COLORS.dark }}
                >
                  {mover ? <ChessPiece piece={{ side: mover, kind }} size={52} /> : null}
                </Pressable>
              ))}
            </View>
            <Button variant="tonal" onPress={() => setPromoting(null)}>
              {t('Cancel')}
            </Button>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Coordinate({ text, color, style }: { text: string; color: string; style: object }) {
  return (
    <AppText
      allowFontScaling={false}
      style={[{ position: 'absolute', fontSize: 10, lineHeight: 13, fontWeight: '600', color }, style]}
    >
      {text}
    </AppText>
  );
}

/** A king in check: a quick, repeated shiver from side to side. */
function TremblingKing({ piece, size, dimmed }: { piece: Piece; size: number; dimmed: boolean }) {
  const shake = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    shake.setValue(0);
    const wobble = Animated.loop(
      Animated.sequence([
        Animated.timing(shake, { toValue: 1, duration: 55, easing: Easing.linear, useNativeDriver: true }),
        Animated.timing(shake, { toValue: -1, duration: 60, easing: Easing.linear, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 0.65, duration: 45, easing: Easing.linear, useNativeDriver: true }),
        Animated.timing(shake, { toValue: -0.65, duration: 45, easing: Easing.linear, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 0.25, duration: 40, easing: Easing.linear, useNativeDriver: true }),
        Animated.timing(shake, { toValue: -0.25, duration: 40, easing: Easing.linear, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 0, duration: 55, easing: Easing.linear, useNativeDriver: true }),
      ]),
    );
    wobble.start();
    return () => {
      wobble.stop();
      shake.setValue(0);
    };
  }, [shake]);
  return (
    <Animated.View
      testID="trembling-king"
      style={{
        opacity: dimmed ? 0.3 : 1,
        transform: [
          { translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-size * 0.045, size * 0.045] }) },
          { rotate: shake.interpolate({ inputRange: [-1, 1], outputRange: ['-3.5deg', '3.5deg'] }) },
        ],
      }}
    >
      <ChessPiece piece={piece} size={size} />
    </Animated.View>
  );
}

/** A checkmated king: it swells and vanishes as its chips fly out. */
function ExplodingKing({
  piece,
  size,
  cell,
  reduceMotion,
}: {
  piece: Piece;
  size: number;
  cell: number;
  reduceMotion: boolean | null;
}) {
  const progress = useRef(new Animated.Value(0)).current;
  const [done, setDone] = useState(false);
  const bursting = reduceMotion === false;
  useEffect(() => {
    if (!bursting) return;
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 950,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) setDone(true);
    });
    return () => animation.stop();
  }, [bursting, progress]);
  if (done) return null;
  const colors = PIECE_COLORS[piece.side];
  const kingOpacity = progress.interpolate({
    inputRange: [0, 0.18, 0.32],
    outputRange: [1, 1, 0],
    extrapolate: 'clamp',
  });
  const kingScale = progress.interpolate({ inputRange: [0, 0.32], outputRange: [1, 1.32], extrapolate: 'clamp' });
  const kingTurn = progress.interpolate({ inputRange: [0, 0.32], outputRange: ['0deg', '4deg'], extrapolate: 'clamp' });
  const shardSize = cell * 0.22;
  return (
    <View
      testID="king-explodes"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}
    >
      <Animated.View style={{ opacity: kingOpacity, transform: [{ scale: kingScale }, { rotate: kingTurn }] }}>
        <ChessPiece piece={piece} size={size} />
      </Animated.View>
      {bursting
        ? KING_SHARDS.map((shard, index) => {
            const local = progress.interpolate({
              inputRange: [shard.delay, 1],
              outputRange: [0, 1],
              extrapolate: 'clamp',
            });
            return (
              <Animated.View
                key={index}
                testID="king-shard"
                style={{
                  position: 'absolute',
                  left: (cell - shardSize) / 2,
                  top: (cell - shardSize) / 2,
                  width: shardSize,
                  height: shardSize,
                  opacity: local.interpolate({
                    inputRange: [0, 0.08, 0.62, 1],
                    outputRange: [0, 1, 1, 0],
                    extrapolate: 'clamp',
                  }),
                  transform: [
                    {
                      translateX: local.interpolate({
                        inputRange: [0, 1],
                        outputRange: [shard.ox * cell, shard.dx * cell],
                      }),
                    },
                    {
                      translateY: local.interpolate({
                        inputRange: [0, 1],
                        outputRange: [shard.oy * cell, shard.dy * cell],
                      }),
                    },
                    {
                      rotate: local.interpolate({
                        inputRange: [0, 1],
                        outputRange: [`${shard.tilt}deg`, `${shard.tilt + shard.turn}deg`],
                      }),
                    },
                    {
                      scale: local.interpolate({
                        inputRange: [0, 0.14, 1],
                        outputRange: [0.4, shard.scale, shard.scale * 0.65],
                      }),
                    },
                  ],
                }}
              >
                <Svg viewBox="-6 -6 12 12" width={shardSize} height={shardSize}>
                  <Polygon
                    points={KING_SHARD_SHAPES[shard.shape]}
                    fill={shard.invert ? colors.line : colors.fill}
                    stroke={shard.invert ? colors.fill : colors.line}
                    strokeWidth={1.1}
                    strokeLinejoin="round"
                  />
                </Svg>
              </Animated.View>
            );
          })
        : null}
    </View>
  );
}
