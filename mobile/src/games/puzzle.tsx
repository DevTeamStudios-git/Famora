import React, { useRef, useState } from 'react';
import { Image, PanResponder, Text, Vibration, View } from 'react-native';
import { moveItem } from '../builder';
import { AppText } from '../components';
import { t } from '../i18n';
import { radius, usePalette } from '../ui';
import { space, TARGET } from '../theme';
import { QuizIcon } from './icons';
import { IconAction } from './library';
import { ANSWER_ACCENTS, usePlay } from './theme';
import type { QuestionView } from './types';

type Item = QuestionView['options'][number];

const ROW = 76;
const GAP = 8;
const STEP = ROW + GAP;

/** A piece's name for people who can't see its picture. */
export const itemName = (item: Pick<Item, 'text' | 'label'>) => item.text || t('Picture {label}', { label: item.label });

/** Where a piece dragged by dy points would land. */
export const landing = (from: number, dy: number, count: number) =>
  Math.max(0, Math.min(count - 1, from + Math.round(dy / STEP)));

function Piece({
  item,
  index,
  url,
  mark,
  children,
}: {
  item: Item;
  index: number;
  url?: string;
  /** Right or wrong place, once revealed. */
  mark?: boolean;
  children?: React.ReactNode;
}) {
  const c = usePalette();
  const play = usePlay();
  // The colour belongs to the piece, so it can be followed as it moves.
  const accent = ANSWER_ACCENTS[(item.label.charCodeAt(0) - 65) % ANSWER_ACCENTS.length];
  return (
    <View
      style={{
        minHeight: ROW,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        paddingLeft: 10,
        paddingRight: space.xs,
        borderRadius: radius.card,
        borderWidth: 2,
        borderColor: mark === undefined ? 'transparent' : mark ? play.green : play.coral,
        backgroundColor: play[`${accent}Soft`],
      }}
    >
      <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: play[accent] }}>
        <Text style={{ color: play.onAccent, fontWeight: '700' }}>{index + 1}</Text>
      </View>
      {item.hasImage ? (
        url ? (
          <Image source={{ uri: url }} accessibilityLabel={item.text ? undefined : itemName(item)} accessibilityIgnoresInvertColors style={{ width: 54, height: 54, borderRadius: 10 }} />
        ) : (
          <View style={{ width: 54, height: 54, borderRadius: 10, backgroundColor: c.subtle }} />
        )
      ) : null}
      <View style={{ flex: 1 }}>
        {item.text ? (
          <AppText role="body" numberOfLines={2} style={{ color: c.text, fontWeight: '500' }}>
            {item.text}
          </AppText>
        ) : null}
        {item.description ? (
          <AppText role="secondary" numberOfLines={1} style={{ color: c.muted }}>
            {item.description}
          </AppText>
        ) : null}
      </View>
      {children}
      {mark === undefined ? null : <QuizIcon name={mark ? 'check' : 'close'} color={mark ? play.green : play.coral} />}
    </View>
  );
}

/** Put the pieces in order: drag a piece by its handle, or use the arrows. */
export function PuzzleInput({
  items,
  order,
  urls,
  disabled,
  onChange,
}: {
  items: Item[];
  order: string[];
  urls: Record<string, string>;
  disabled?: boolean;
  onChange: (order: string[]) => void;
}) {
  // The rows only slide while a finger is down; the order changes when it
  // lifts (moving native views mid-touch would cancel the drag).
  const [drag, setDrag] = useState<{ from: number; to: number; dy: number } | null>(null);
  const offset = (index: number) => {
    if (!drag) return 0;
    const { from, to, dy } = drag;
    if (index === from) return dy;
    if (index > from && index <= to) return -STEP;
    if (index < from && index >= to) return STEP;
    return 0;
  };
  const move = (from: number, to: number) => {
    Vibration.vibrate(8);
    onChange(moveItem(order, from, to));
  };
  return (
    <View accessibilityLabel={t('Items to put in order')} style={{ gap: GAP }}>
      {order.map((id, index) => (
        <Row
          key={id}
          item={items.find(o => o.id === id)!}
          index={index}
          count={order.length}
          url={urls[id]}
          offset={offset(index)}
          active={drag?.from === index}
          disabled={disabled}
          onDrag={setDrag}
          onMove={move}
        />
      ))}
    </View>
  );
}

function Row({
  item,
  index,
  count,
  url,
  offset,
  active,
  disabled,
  onDrag,
  onMove,
}: {
  item: Item;
  index: number;
  count: number;
  url?: string;
  offset: number;
  active: boolean;
  disabled?: boolean;
  onDrag: (drag: { from: number; to: number; dy: number } | null) => void;
  onMove: (from: number, to: number) => void;
}) {
  const c = usePalette();
  // The responder outlives renders: read the latest position through a ref.
  const latest = useRef({ index, count, disabled, onDrag, onMove });
  latest.current = { index, count, disabled, onDrag, onMove };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !latest.current.disabled,
      onMoveShouldSetPanResponder: () => !latest.current.disabled,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => latest.current.onDrag({ from: latest.current.index, to: latest.current.index, dy: 0 }),
      onPanResponderMove: (_, { dy }) => {
        const from = latest.current.index;
        latest.current.onDrag({ from, to: landing(from, dy, latest.current.count), dy });
      },
      onPanResponderRelease: (_, { dy }) => {
        const from = latest.current.index;
        const to = landing(from, dy, latest.current.count);
        latest.current.onDrag(null);
        if (to !== from) latest.current.onMove(from, to);
      },
      onPanResponderTerminate: () => latest.current.onDrag(null),
    }),
  ).current;
  const name = itemName(item);
  return (
    <View testID={`puzzle-row-${index + 1}`} style={{ transform: [{ translateY: offset }], zIndex: active ? 2 : 0, elevation: active ? 6 : 0 }}>
      <Piece item={item} index={index} url={url}>
        <IconAction compact icon="up" label={t('Move {name} up', { name })} disabled={disabled || index === 0} onPress={() => onMove(index, index - 1)} />
        <IconAction compact icon="down" label={t('Move {name} down', { name })} disabled={disabled || index === count - 1} onPress={() => onMove(index, index + 1)} />
        <View {...pan.panHandlers} testID={`puzzle-handle-${index + 1}`} style={{ width: TARGET, height: TARGET, alignItems: 'center', justifyContent: 'center' }}>
          <QuizIcon name="grip" color={c.muted} />
        </View>
      </Piece>
    </View>
  );
}

/** The pieces in a fixed order; with `answer`, each is marked right or wrong. */
export function PuzzleOrder({ items, order, urls, answer }: { items: Item[]; order: string[]; urls: Record<string, string>; answer?: string[] }) {
  return (
    <View style={{ gap: GAP }}>
      {order.map((id, index) => {
        const item = items.find(o => o.id === id);
        return item ? <Piece key={id} item={item} index={index} url={urls[id]} mark={answer ? answer[index] === id : undefined} /> : null;
      })}
    </View>
  );
}
