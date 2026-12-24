import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, Share, View } from 'react-native';
import { AppText, Button, IconButton } from '../../components';
import {
  captureOf,
  describeMove,
  kingSquare,
  lead,
  positionsOf,
  squareName,
  timeControl,
  timeLeftText,
  toPgn,
  type ChessMove,
  type ChessView,
  type Position,
  type Side,
} from '../../chess';
import { t } from '../../i18n';
import { Icon } from '../../icons';
import { chessCue } from '../../table';
import { radius, space, TARGET, usePalette } from '../../theme';
import { useLayout, usePlay } from '../theme';
import { Face, ReactionBubble } from '../table/seats';
import { playCue } from '../table/sound';
import type { TableControls } from '../table/useTable';
import { ChessBoard } from './ChessBoard';
import { ChessPiece } from './ChessPiece';

const LOW_TIME_MS = 20_000;

export function ChessGame({ table }: { table: TableControls }) {
  return table.view.board ? <Loaded table={table} chess={table.view.board as ChessView} /> : null;
}

function Loaded({ table, chess }: { table: TableControls; chess: ChessView }) {
  const c = usePalette();
  const play = usePlay();
  const { wide } = useLayout();
  const { view, busy } = table;
  const mine: Side | null = view.role !== 'PLAYER' || view.seat === null ? null : view.seat === chess.white ? 'w' : 'b';
  const [flipped, setFlipped] = useState(false);
  /** The move being looked at, or null for the game as it stands. */
  const [ply, setPly] = useState<number | null>(null);
  /** Shown at once, while the server checks it. */
  const [sent, setSent] = useState<{ uci: string; at: number } | null>(null);
  const list = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const count = chess.moves.length;
  const waiting = sent && sent.at === count ? sent.uci : null;
  const moves = useMemo(() => (waiting ? [...chess.moves, waiting] : chess.moves), [chess.moves, waiting]);
  const positions = useMemo(() => positionsOf(moves), [moves]);
  const shown = ply !== null && ply < moves.length ? ply : moves.length;
  const live = shown === moves.length;
  const position = positions[shown];
  const toMove: Side = count % 2 ? 'b' : 'w';
  const active = view.status === 'ACTIVE';
  const lastSan = chess.san[shown - 1] ?? '';
  const checkedKing = squareName(kingSquare(position.board, shown % 2 ? 'b' : 'w'));
  const checked = /[+#]$/.test(lastSan) ? checkedKing : null;
  const checkmated =
    live && view.status === 'FINISHED' && view.result?.reason === 'CHECKMATE' ? checkedKing : null;
  const bottom: Side = (mine === 'b') !== flipped ? 'b' : 'w';
  const top: Side = bottom === 'w' ? 'b' : 'w';
  // Only a move made while this screen is open gets a capture effect, never
  // one that was already there or that someone is looking back at.
  const [seen, setSeen] = useState(moves.length);
  if (moves.length < seen) setSeen(moves.length);
  const taken = live && shown > seen ? captureOf(positions[shown - 1], moves[shown - 1]) : null;
  const captured = taken && { ...taken, ply: shown };
  const strike = captured?.piece.kind === 'q' && mine !== null && captured.piece.side !== mine;
  const look = (to: number | null) => {
    setSeen(moves.length);
    setPly(to);
  };
  // Stable, so the board is not rebuilt on every tick.
  const legal = useMemo(() => (active && live && !waiting && !busy ? chess.legal : []), [active, live, waiting, busy, chess.legal]);

  // Everyone hears each new move, and TalkBack says it.
  const said = useRef(count);
  useEffect(() => {
    if (count > said.current) {
      const queen = captureOf(positions[count - 1], chess.moves[count - 1])?.piece;
      playCue(chessCue(chess.san[count - 1], queen?.kind === 'q' && mine !== null && queen.side !== mine));
      AccessibilityInfo.announceForAccessibility(
        describeMove(positions[count - 1], chess.moves[count - 1], chess.san[count - 1], t),
      );
    }
    said.current = count;
  }, [count, chess.moves, chess.san, positions, mine]);

  const send = (move: ChessMove) => void table.play(move);
  const move = async (uci: string) => {
    setSent({ uci, at: count });
    await table.play({ type: 'MOVE', uci } satisfies ChessMove);
    setSent(null);
  };
  const nameAt = (seat: number) => view.seats.find(other => other.seat === seat)?.name ?? '';
  const share = () => {
    const winners = view.result?.winners ?? [];
    const result = !view.result
      ? '*'
      : winners.includes(chess.white)
      ? '1-0'
      : winners.includes(chess.black)
      ? '0-1'
      : '1/2-1/2';
    Share.share({
      message: toPgn({
        white: nameAt(chess.white),
        black: nameAt(chess.black),
        startedAt: chess.startedAt,
        san: chess.san,
        result,
      }),
    }).catch(() => {});
  };

  const status = !active
    ? null
    : !live
    ? t('Looking at an earlier move')
    : [
        mine === toMove && !waiting ? t('Your turn') : toMove === 'w' ? t('White to move') : t('Black to move'),
        checked && !waiting ? t('Check!') : '',
      ]
        .filter(Boolean)
        .join(' · ');
  const offer = active ? chess.offer : null;
  const rows = Array.from({ length: Math.ceil(moves.length / 2) }, (_, row) => row);
  const strip = (side: Side) => <PlayerStrip table={table} chess={chess} side={side} position={position} />;

  return (
    <View style={{ flexDirection: wide ? 'row' : 'column', gap: space.lg }}>
      <View style={[{ gap: space.sm, zIndex: strike ? 10 : undefined }, wide ? { flex: 1.3 } : null]}>
        {strip(top)}
        <ChessBoard
          board={position.board}
          bottom={bottom}
          legal={legal}
          lastMove={shown ? moves[shown - 1] : null}
          checked={checked}
          checkmated={checkmated}
          captured={captured}
          strike={strike}
          onMove={uci => void move(uci)}
        />
        {strip(bottom)}
      </View>

      <View style={[{ gap: space.md }, wide ? { flex: 1 } : null]}>
        {status ? (
          <AppText testID="chess-status" style={{ fontWeight: '500' }}>
            {status}
          </AppText>
        ) : null}
        {offer && offer.seat !== view.seat ? (
          <View
            accessibilityLiveRegion="polite"
            style={{ gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: play.amberSoft }}
          >
            <AppText>
              {offer.kind === 'DRAW'
                ? t('{name} offers a draw.', { name: nameAt(offer.seat) })
                : t('{name} asks to take back a move.', { name: nameAt(offer.seat) })}
            </AppText>
            {mine ? (
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button testID="chess-accept" style={{ flex: 1 }} disabled={busy} onPress={() => send({ type: 'ANSWER', accept: true })}>
                  {t('Accept')}
                </Button>
                <Button
                  testID="chess-decline"
                  variant="tonal"
                  style={{ flex: 1 }}
                  disabled={busy}
                  onPress={() => send({ type: 'ANSWER', accept: false })}
                >
                  {t('Decline')}
                </Button>
              </View>
            ) : null}
          </View>
        ) : offer ? (
          <AppText role="secondary" tone="muted" accessibilityLiveRegion="polite">
            {offer.kind === 'DRAW'
              ? t('You offered a draw. Waiting for an answer.')
              : t('You asked to take back a move. Waiting for an answer.')}
          </AppText>
        ) : null}
        {mine && active ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button
              testID="chess-draw"
              variant="tonal"
              disabled={busy || !chess.can.draw}
              onPress={() => send({ type: 'OFFER', kind: 'DRAW' })}
            >
              {t('Offer a draw')}
            </Button>
            {chess.settings.takebacks ? (
              <Button
                testID="chess-takeback"
                variant="tonal"
                disabled={busy || !chess.can.takeback}
                onPress={() => send({ type: 'OFFER', kind: 'TAKEBACK' })}
              >
                {t('Take back')}
              </Button>
            ) : null}
          </View>
        ) : null}

        <View style={{ borderRadius: radius.card, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface }}>
          <ScrollView
            ref={list}
            nestedScrollEnabled
            style={{ maxHeight: 200 }}
            onContentSizeChange={() => {
              if (live) list.current?.scrollToEnd({ animated: false });
            }}
          >
            {moves.length ? null : (
              <AppText role="secondary" tone="muted" style={{ padding: space.lg }}>
                {t('No moves yet.')}
              </AppText>
            )}
            {rows.map(row => (
              <View key={row} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm }}>
                <AppText role="secondary" tone="muted" style={{ width: 40 }}>
                  {row + 1}.
                </AppText>
                {[row * 2, row * 2 + 1].map(index =>
                  index < moves.length ? (
                    <Pressable
                      key={index}
                      testID={`move-${index + 1}`}
                      accessibilityRole="button"
                      accessibilityLabel={describeMove(positions[index], moves[index], chess.san[index] ?? '', t)}
                      accessibilityState={{ selected: index === shown - 1 }}
                      onPress={() => look(index + 1 === moves.length ? null : index + 1)}
                      style={{
                        flex: 1,
                        minHeight: TARGET,
                        justifyContent: 'center',
                        paddingHorizontal: space.sm,
                        borderRadius: radius.chip,
                        backgroundColor: index === shown - 1 ? play.tealSoft : 'transparent',
                      }}
                    >
                      <AppText style={index === shown - 1 ? { fontWeight: '600' } : undefined}>{chess.san[index] ?? '…'}</AppText>
                    </Pressable>
                  ) : (
                    <View key={index} style={{ flex: 1 }} />
                  ),
                )}
              </View>
            ))}
          </ScrollView>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderColor: c.line }}>
            <IconButton icon="chevron-first" label={t('First position')} disabled={!shown} onPress={() => look(0)} />
            <IconButton icon="chevron-left" label={t('Previous move')} disabled={!shown} onPress={() => look(shown - 1)} />
            <IconButton icon="chevron-right" label={t('Next move')} disabled={live} onPress={() => look(shown + 1)} />
            <IconButton icon="chevron-last" label={t('Latest position')} disabled={live} onPress={() => look(null)} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button variant="text" testID="chess-flip" onPress={() => setFlipped(!flipped)}>
            {t('Flip board')}
          </Button>
          <Button variant="text" testID="chess-pgn" disabled={!count} onPress={share}>
            {t('Export PGN')}
          </Button>
        </View>
      </View>
    </View>
  );
}

function PlayerStrip({ table, chess, side, position }: { table: TableControls; chess: ChessView; side: Side; position: Position }) {
  const c = usePalette();
  const play = usePlay();
  const { view, now } = table;
  const seat = view.seats.find(other => other.seat === (side === 'w' ? chess.white : chess.black));
  const running = view.status === 'ACTIVE' && (chess.moves.length % 2 ? 'b' : 'w') === side;
  const deadline = running ? view.deadlineAt : null;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => tick(n => n + 1), 250);
    return () => clearInterval(timer);
  }, [deadline]);
  const left = deadline ? Math.max(0, Date.parse(deadline) - now()) : chess.clock ? chess.clock[side] : null;
  const low = running && left !== null && left < LOW_TIME_MS && timeControl(chess.settings.time).perMove === null;
  const ahead = lead(position.board, side);
  if (!seat) return null;
  const color = side === 'w' ? t('White') : t('Black');
  const away = view.status === 'ACTIVE' && !seat.connected;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: TARGET }}>
      <Face name={seat.name} avatar={seat.avatar} imageUrl={seat.imageUrl} />
      <View style={{ flex: 1 }}>
        <View
          accessible
          accessibilityLabel={[seat.name, color, away ? t('Away') : ''].filter(Boolean).join(', ')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}
        >
          <AppText numberOfLines={1} style={{ flexShrink: 1, fontWeight: '500' }}>
            {seat.isYou ? `${seat.name} ${t('(you)')}` : seat.name}
          </AppText>
          {away ? <Icon name="clock" size={14} color={c.muted} /> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 20 }}>
          {position.taken[side].map((kind, index) => (
            <View key={index} style={{ marginLeft: index ? -8 : 0 }}>
              <ChessPiece piece={{ side: side === 'w' ? 'b' : 'w', kind }} size={20} />
            </View>
          ))}
          {ahead > 0 ? (
            <AppText role="secondary" tone="muted">
              {' '}
              +{ahead}
            </AppText>
          ) : null}
        </View>
      </View>
      {seat.reaction ? <ReactionBubble key={seat.reaction.at} reaction={seat.reaction} now={now} /> : null}
      {left !== null ? (
        <View
          style={{
            paddingHorizontal: space.md,
            paddingVertical: space.xs,
            borderRadius: radius.control,
            backgroundColor: low ? play.coral : running ? play.teal : c.subtle,
          }}
        >
          <AppText
            accessibilityRole="timer"
            style={{ fontWeight: '600', fontVariant: ['tabular-nums'], color: running ? play.onAccent : c.muted }}
          >
            {timeLeftText(left, t)}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}
