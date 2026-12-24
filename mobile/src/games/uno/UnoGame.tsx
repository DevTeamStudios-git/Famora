import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Animated, Pressable, ScrollView, View } from 'react-native';
import { AppText, Button } from '../../components';
import { t } from '../../i18n';
import { Icon } from '../../icons';
import { radius, space, TARGET, usePalette } from '../../theme';
import { unoCue, type TableSeat } from '../../table';
import {
  CARD_COLORS,
  COLORS,
  COLOR_NAMES,
  cardName,
  describeUnoEvent,
  isWild,
  kindOf,
  type Card,
  type CardColor,
  type UnoMove,
  type UnoView,
} from '../../uno';
import { gameName } from '../names';
import { Stage, StageText } from '../parts';
import { Face, ReactionBubble } from '../table/seats';
import { playCue } from '../table/sound';
import type { TableControls } from '../table/useTable';
import { useLayout, usePlay, useReducedMotion } from '../theme';
import { ColorChip, ColorShape, UnoCard } from './UnoCard';

const HAND_CARD = 74;
const OVERLAP = 20;
const LIFT = 12;

export function UnoGame({ table }: { table: TableControls }) {
  return table.view.board ? <Loaded table={table} uno={table.view.board as UnoView} /> : null;
}

function Loaded({ table, uno }: { table: TableControls; uno: UnoView }) {
  const c = usePalette();
  const play = usePlay();
  const { wide } = useLayout();
  const { view, busy, act } = table;
  const { seat: me, stateVersion } = view;
  /** A card waiting for a color or for someone to swap hands with. */
  const [picked, setPicked] = useState<{ card: Card; at: number } | null>(null);
  /** The version at which "UNO" was pressed ahead of the card. */
  const [calledAt, setCalledAt] = useState<number | null>(null);

  const active = view.status === 'ACTIVE';
  const inGame = active && uno.hand !== null;
  const over = uno.phase === 'ROUND_OVER';
  const myTurn = inGame && uno.turn === me && !over;
  const hand = uno.hand ?? [];
  const choice = picked?.at === stateVersion ? picked.card : null;
  const calling = calledAt === stateVersion;
  const seatOf = (seat: number) => view.seats.find(other => other.seat === seat);
  const nameOf = (seat: number) => seatOf(seat)?.name ?? '';
  const word = gameName('UNO');

  // Everyone hears that something happened, and TalkBack says what.
  const latest = uno.events[uno.events.length - 1]?.n ?? 0;
  const said = useRef(latest);
  const story = uno.events.map(event => ({ n: event.n, text: describeUnoEvent(event, nameOf, t) }));
  const news = story
    .filter(line => line.n > said.current)
    .map(line => line.text)
    .join('. ');
  const heard = uno.events.filter(event => event.n > said.current).map(event => event.type);
  const cue = heard.length ? unoCue(heard) : null;
  useEffect(() => {
    if (cue && latest > said.current) playCue(cue);
    if (news) AccessibilityInfo.announceForAccessibility(news);
    said.current = latest;
  }, [latest, news, cue]);

  const send = (move: UnoMove) => {
    setPicked(null);
    void table.play(move);
  };
  const canCall =
    inGame &&
    ((hand.length === 2 && uno.playable.length > 0) || (hand.length === 1 && uno.uno?.seat === me && !uno.uno.called));
  const playCard = (card: Card, more: { color?: CardColor; swap?: number } = {}) => {
    const swaps = uno.settings.sevenZero && kindOf(card) === '7' && hand.length > 1;
    if ((isWild(card) && !more.color) || (swaps && more.swap === undefined))
      return setPicked({ card, at: stateVersion });
    send({ type: 'PLAY', card, ...more, uno: calling });
  };
  const call = () => {
    if (hand.length === 1) send({ type: 'UNO' });
    else setCalledAt(calling ? null : stateVersion);
  };

  const mine = inGame ? uno.order.indexOf(me!) : -1;
  const others = mine < 0 ? uno.order : [...uno.order.slice(mine + 1), ...uno.order.slice(0, mine)];
  const catchable = inGame && uno.uno && !uno.uno.called && uno.uno.seat !== me ? uno.uno.seat : null;
  const away =
    active &&
    (view.isHost || (inGame && seatOf(uno.turn)?.isHost)) &&
    !view.deadlineAt &&
    !over &&
    uno.turn !== me &&
    seatOf(uno.turn)?.connected === false;
  const drawText = uno.pending ? t('Draw {count} cards', { count: uno.pending }) : t('Draw a card');
  const strong = { backgroundColor: play.coral };
  const draw = () => send({ type: 'DRAW' });

  return (
    <View style={{ flexDirection: wide ? 'row' : 'column', gap: space.lg }}>
      <Stage style={{ paddingHorizontal: space.md, gap: space.md, ...(wide ? { flex: 2.2 } : null) }}>
        <View style={{ alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm }}>
          {others.map(number => {
            const seat = seatOf(number);
            return seat ? <SeatChip key={number} table={table} uno={uno} seat={seat} compact={!wide && others.length > 2} crowded={others.length > 3} /> : null;
          })}
        </View>
        {active && uno.order.length > 2 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            {uno.direction === 1 ? null : <Icon name="chevron-left" size={18} color={play.stageMuted} />}
            <StageText size={13} muted>
              {uno.direction === 1 ? t('Play goes to the right') : t('Play goes to the left')}
            </StageText>
            {uno.direction === 1 ? <Icon name="chevron-right" size={18} color={play.stageMuted} /> : null}
          </View>
        ) : null}

        {active ? (
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space.xxl }}>
            <View style={{ alignItems: 'center', gap: space.sm }}>
              <Pressable
                testID="uno-pile"
                accessibilityRole="button"
                accessibilityLabel={drawText}
                accessibilityState={{ disabled: busy || !myTurn || uno.phase !== 'PLAY' }}
                disabled={busy || !myTurn || uno.phase !== 'PLAY'}
                onPress={draw}
              >
                <UnoCard width={80} />
              </Pressable>
              <StageText size={13} muted>
                {t('{count} left', { count: uno.drawPile })}
              </StageText>
            </View>
            <View style={{ alignItems: 'center', gap: space.sm }}>
              <View accessible accessibilityLabel={t('Top card: {card}', { card: cardName(uno.top, t) })}>
                <Landing key={latest}>
                  <UnoCard card={uno.top} width={80} />
                </Landing>
              </View>
              {uno.color ? <ColorChip color={uno.color} /> : null}
            </View>
          </View>
        ) : null}

        {active ? <Prompt table={table} uno={uno} myTurn={myTurn} nameOf={nameOf} /> : null}
        {over || !active ? <Scores table={table} uno={uno} /> : null}
        {over && inGame ? (
          <Button testID="uno-next" disabled={busy} style={strong} onPress={() => send({ type: 'NEXT_ROUND' })}>
            {t('Next round')}
          </Button>
        ) : null}

        {myTurn && uno.phase === 'COLOR' ? (
          <ColorPicker busy={busy} onPick={color => send({ type: 'COLOR', color })} />
        ) : null}
        {choice && isWild(choice) ? (
          <ColorPicker busy={busy} onPick={color => playCard(choice, { color })} onCancel={() => setPicked(null)} />
        ) : null}
        {choice && !isWild(choice) ? (
          <Panel title={t('Swap hands with')}>
            {others.map(seat => (
              <Button
                key={seat}
                testID={`uno-swap-${seat}`}
                variant="tonal"
                disabled={busy}
                onPress={() => playCard(choice, { swap: seat })}
              >
                {`${nameOf(seat)} (${uno.counts[seat]})`}
              </Button>
            ))}
            <Button variant="tonal" onPress={() => setPicked(null)}>
              {t('Cancel')}
            </Button>
          </Panel>
        ) : null}
        {myTurn && uno.phase === 'DRAW_FOUR' ? (
          <Panel
            title={t('{name} played a Wild Draw Four', { name: nameOf(uno.fourBy ?? -1) })}
            body={t(
              'It is only allowed without a card of the color before it. Challenge: if they had one, they draw 4. If not, you draw 6.',
            )}
          >
            <Button testID="uno-accept" disabled={busy} style={strong} onPress={() => send({ type: 'ACCEPT' })}>
              {t('Draw 4')}
            </Button>
            <Button testID="uno-challenge" variant="tonal" disabled={busy} onPress={() => send({ type: 'CHALLENGE' })}>
              {t('Challenge')}
            </Button>
          </Panel>
        ) : null}
        {uno.reveal ? (
          <Panel title={t("{name}'s cards, shown only to you", { name: nameOf(uno.reveal.seat) })}>
            {uno.reveal.cards.map((card, index) => (
              <View key={index} accessible accessibilityLabel={cardName(card, t)}>
                <UnoCard card={card} width={46} />
              </View>
            ))}
          </Panel>
        ) : null}
        {catchable !== null ? (
          <Button testID="uno-catch" disabled={busy} style={strong} onPress={() => send({ type: 'CATCH' })}>
            {t('{name} forgot to call {word}: catch them!', { name: nameOf(catchable), word })}
          </Button>
        ) : null}

        {inGame && !over ? (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm }}>
              {myTurn && uno.phase === 'PLAY' ? (
                <Button testID="uno-draw" variant="tonal" disabled={busy} onPress={draw}>
                  {drawText}
                </Button>
              ) : null}
              {myTurn && uno.drawn ? (
                <Button testID="uno-pass" variant="tonal" disabled={busy} onPress={() => send({ type: 'PASS' })}>
                  {t('Keep it and pass')}
                </Button>
              ) : null}
              <Pressable
                testID="uno-call"
                accessibilityRole="button"
                accessibilityLabel={`${word}!`}
                accessibilityState={{ disabled: busy || !canCall, selected: calling }}
                disabled={busy || !canCall}
                onPress={call}
                style={({ pressed }) => ({
                  minHeight: 56,
                  minWidth: 120,
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingHorizontal: space.lg,
                  borderRadius: radius.card,
                  borderWidth: 2,
                  borderColor: calling ? play.stageText : play.coral,
                  backgroundColor: calling ? play.coral : pressed ? play.stageRaised : 'transparent',
                  opacity: canCall ? 1 : 0.4,
                })}
              >
                <AppText style={{ fontSize: 20, lineHeight: 26, fontWeight: '700', color: calling ? play.onAccent : play.stageText }}>
                  {word}!
                </AppText>
              </Pressable>
            </View>
            {canCall && hand.length === 2 ? (
              <StageText size={13} muted>
                {calling
                  ? t('Now play your card.')
                  : t('Press {word} before you play your second-to-last card.', { word: `${word}!` })}
              </StageText>
            ) : null}
            <Hand hand={hand} playable={busy ? [] : uno.playable} chosen={choice} onPlay={playCard} />
          </>
        ) : null}
      </Stage>

      <View style={[{ gap: space.md }, wide ? { flex: 1 } : null]}>
        <View
          style={{
            gap: space.sm,
            padding: space.lg,
            borderRadius: radius.card,
            borderWidth: 1,
            borderColor: c.line,
            backgroundColor: c.surface,
          }}
        >
          <AppText accessibilityRole="header" style={{ fontWeight: '600' }}>
            {t('What happened')}
          </AppText>
          {[...story]
            .reverse()
            .slice(0, 6)
            .map((line, index) => (
              <AppText key={line.n} role="secondary" tone={index ? 'muted' : undefined}>
                {line.text}
              </AppText>
            ))}
        </View>
        {away ? (
          <Button testID="uno-skip" variant="tonal" disabled={busy} onPress={() => void act('skip')}>
            {t('{name} is away: skip their turn', { name: nameOf(uno.turn) })}
          </Button>
        ) : null}
        {active && view.isHost
          ? uno.removable
              .filter(seat => seat !== me)
              .map(seat => (
                <Button
                  key={seat}
                  testID={`uno-remove-${seat}`}
                  variant="tonal"
                  disabled={busy}
                  onPress={() =>
                    Alert.alert(t('Take {name} off the table', { name: nameOf(seat) }), undefined, [
                      { text: t('Cancel'), style: 'cancel' },
                      {
                        text: t('Remove'),
                        style: 'destructive',
                        onPress: () => void act('remove', { seatId: seatOf(seat)?.id }),
                      },
                    ])
                  }
                >
                  {t('{name} missed 3 turns: remove', { name: nameOf(seat) })}
                </Button>
              ))
          : null}
      </View>
    </View>
  );
}

/** The card just played settles onto the pile. */
function Landing({ children }: { children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced !== false) return;
    const animation = Animated.timing(progress, { toValue: 1, duration: 220, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [reduced, progress]);
  if (reduced !== false) return <>{children}</>;
  return (
    <Animated.View
      style={{
        opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }),
        transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

function Panel({ title, body, children }: { title: string; body?: string; children: React.ReactNode }) {
  const play = usePlay();
  return (
    <View
      style={{ alignSelf: 'stretch', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: play.stageRaised }}
    >
      <StageText bold>{title}</StageText>
      {body ? (
        <StageText size={14} muted>
          {body}
        </StageText>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm }}>{children}</View>
    </View>
  );
}

function ColorPicker({ busy, onPick, onCancel }: { busy: boolean; onPick: (color: CardColor) => void; onCancel?: () => void }) {
  return (
    <Panel title={t('Choose a color')}>
      {COLORS.map(color => (
        <Pressable
          key={color}
          testID={`uno-color-${color}`}
          accessibilityRole="button"
          disabled={busy}
          onPress={() => onPick(color)}
          style={({ pressed }) => ({
            minHeight: 56,
            minWidth: 124,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: space.sm,
            paddingHorizontal: space.md,
            borderRadius: radius.control,
            backgroundColor: CARD_COLORS[color].fill,
            opacity: pressed || busy ? 0.7 : 1,
          })}
        >
          <ColorShape color={color} />
          <AppText style={{ color: CARD_COLORS[color].ink, fontWeight: '600' }}>{t(COLOR_NAMES[color])}</AppText>
        </Pressable>
      ))}
      {onCancel ? (
        <Button variant="tonal" onPress={onCancel}>
          {t('Cancel')}
        </Button>
      ) : null}
    </Panel>
  );
}

/** Whose turn it is, what they may do, and the time left. */
function Prompt({
  table,
  uno,
  myTurn,
  nameOf,
}: {
  table: TableControls;
  uno: UnoView;
  myTurn: boolean;
  nameOf: (seat: number) => string;
}) {
  const play = usePlay();
  const deadline = table.view.deadlineAt;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => tick(n => n + 1), 500);
    return () => clearInterval(timer);
  }, [deadline]);
  const seconds = deadline ? Math.max(0, Math.ceil((Date.parse(deadline) - table.now()) / 1000)) : null;
  const text =
    uno.phase === 'ROUND_OVER'
      ? t('The round is over')
      : !myTurn
      ? t('{name} is playing', { name: nameOf(uno.turn) })
      : uno.phase === 'DREW' && uno.drawn
      ? t('You drew {card}. Play it or keep it.', { card: cardName(uno.drawn, t) })
      : uno.pending
      ? t('Your turn: add a Draw Two or draw {count} cards', { count: uno.pending })
      : t('Your turn');
  return (
    <View
      testID="uno-prompt"
      style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: space.sm }}
    >
      <StageText size={17} bold>
        {text}
      </StageText>
      {seconds !== null ? (
        <View
          style={{
            paddingHorizontal: space.md,
            paddingVertical: space.xs,
            borderRadius: radius.control,
            backgroundColor: seconds <= 10 ? play.coral : play.stageRaised,
          }}
        >
          <AppText
            accessibilityRole="timer"
            style={{ fontWeight: '600', fontVariant: ['tabular-nums'], color: seconds <= 10 ? play.onAccent : play.stageText }}
          >
            {seconds}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

/** On a narrow screen three share a row; in a crowd they lose their faces. */
function SeatChip({
  table,
  uno,
  seat,
  compact,
  crowded,
}: {
  table: TableControls;
  uno: UnoView;
  seat: TableSeat;
  compact: boolean;
  crowded: boolean;
}) {
  const play = usePlay();
  const active = table.view.status === 'ACTIVE';
  const count = uno.counts[seat.seat] ?? 0;
  const cards = count === 1 ? t('1 card') : t('{count} cards', { count });
  const turn = active && uno.phase !== 'ROUND_OVER' && uno.turn === seat.seat;
  const called = uno.uno?.seat === seat.seat && uno.uno.called;
  const away = active && !seat.connected;
  return (
    <View
      testID={`uno-seat-${seat.seat}`}
      style={{
        flexDirection: compact ? 'column' : 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: compact ? space.xs : space.sm,
        minHeight: TARGET,
        padding: compact ? space.xs : space.sm,
        ...(compact ? { width: '31%' } : null),
        borderRadius: radius.card,
        borderWidth: 2,
        borderColor: turn ? play.stageText : 'transparent',
        backgroundColor: play.stageRaised,
      }}
    >
      <View
        accessible
        accessibilityLabel={[seat.name, cards, called ? gameName('UNO') : '', turn ? t('Playing now') : '', away ? t('Away') : '']
          .filter(Boolean)
          .join(', ')}
        style={{ maxWidth: '100%', flexDirection: compact ? 'column' : 'row', alignItems: 'center', gap: compact ? space.xs : space.sm }}
      >
        {compact && crowded ? null : <Face name={seat.name} avatar={seat.avatar} imageUrl={seat.imageUrl} />}
        <View style={{ maxWidth: 100, alignItems: compact ? 'center' : 'flex-start' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <AppText role="secondary" numberOfLines={1} style={{ flexShrink: 1, fontWeight: '500', color: play.stageText }}>
              {seat.name}
            </AppText>
            {away ? <Icon name="clock" size={14} color={play.stageMuted} /> : null}
          </View>
          <AppText role="secondary" style={{ color: play.stageMuted }}>
            {called ? `${cards} · ${gameName('UNO')}` : cards}
          </AppText>
        </View>
      </View>
      {seat.reaction ? <ReactionBubble key={seat.reaction.at} reaction={seat.reaction} now={table.now} /> : null}
    </View>
  );
}

function Hand({
  hand,
  playable,
  chosen,
  onPlay,
}: {
  hand: Card[];
  playable: Card[];
  chosen: Card | null;
  onPlay: (card: Card) => void;
}) {
  const play = usePlay();
  return (
    <ScrollView
      horizontal
      nestedScrollEnabled
      accessibilityLabel={t('Your cards')}
      style={{ alignSelf: 'stretch', marginHorizontal: -space.md }}
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: 'center',
        paddingTop: LIFT + space.xs,
        paddingBottom: space.xs,
        paddingHorizontal: space.md,
      }}
    >
      {hand.map((card, index) => {
        const can = playable.includes(card);
        const name = cardName(card, t);
        return (
          <Pressable
            key={index}
            testID={`uno-card-${index}`}
            accessibilityRole="button"
            accessibilityLabel={can ? t('{card}, can be played', { card: name }) : name}
            accessibilityState={{ disabled: !can }}
            disabled={!can}
            onPress={() => onPlay(card)}
            style={{
              marginLeft: index ? -OVERLAP : 0,
              borderRadius: 12,
              borderWidth: 2,
              borderColor: chosen === card ? play.stageText : 'transparent',
              transform: [{ translateY: can ? -LIFT : 0 }],
            }}
          >
            <UnoCard card={card} width={HAND_CARD} />
            {can ? null : <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 10, backgroundColor: play.stage, opacity: 0.3 }} />}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** After a round or the whole game: points left in each hand and in total. */
function Scores({ table, uno }: { table: TableControls; uno: UnoView }) {
  const play = usePlay();
  const { lastRound } = uno;
  const cell = (text: string, muted: boolean, width: number) => (
    <AppText
      role={muted ? 'secondary' : undefined}
      style={{ width, textAlign: 'right', fontVariant: ['tabular-nums'], color: muted ? play.stageMuted : play.stageText, fontWeight: muted ? '400' : '600' }}
    >
      {text}
    </AppText>
  );
  const row = { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: space.sm } as const;
  return (
    <View style={{ alignSelf: 'stretch' }}>
      <View style={row} importantForAccessibility="no-hide-descendants">
        <AppText role="secondary" style={{ flex: 1, color: play.stageMuted }}>
          {t('Player')}
        </AppText>
        {lastRound ? cell(t('Left in hand'), true, 90) : null}
        {cell(t('Points'), true, 64)}
      </View>
      {[...table.view.seats]
        .sort((a, b) => b.score - a.score)
        .map(seat => {
          const name = seat.isYou ? `${seat.name} ${t('(you)')}` : seat.name;
          const left = lastRound?.left[seat.seat];
          return (
            <View
              key={seat.id}
              accessible
              accessibilityLabel={[name, left === undefined ? '' : `${t('Left in hand')}: ${left}`, `${t('Points')}: ${seat.score}`]
                .filter(Boolean)
                .join(', ')}
              style={[row, { borderTopWidth: 1, borderColor: play.stageRaised }]}
            >
              <AppText numberOfLines={1} style={{ flex: 1, color: play.stageText }}>
                {name}
              </AppText>
              {lastRound ? cell(String(left ?? '–'), true, 90) : null}
              {cell(String(seat.score), false, 64)}
            </View>
          );
        })}
    </View>
  );
}
