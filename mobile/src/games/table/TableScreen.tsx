import React, { useEffect, useRef, useState } from 'react';
import { Alert, Share, Vibration, View } from 'react-native';
import { useClient } from '../../client';
import { AppText, Button, ErrorState, IconButton, ListGroup, Page, Skeleton, SwitchRow } from '../../components';
import { t } from '../../i18n';
import { SEAT_LIMITS, type TableSeat, type TableView } from '../../table';
import { space, usePalette } from '../../theme';
import type { Route } from '../../types';
import { gameName } from '../names';
import { ChangeName, KeptOut, ManagePlayers, NameField } from '../players';
import { Stage, StageText } from '../parts';
import { useLayout, usePlay } from '../theme';
import { BOARDS, GAME_OPTIONS, REASONS } from './boards';
import { InviteSheet } from './InviteSheet';
import { ReactionBar, SeatList } from './seats';
import { useTableSound } from './sound';
import { useTable, type TableControls } from './useTable';

/**
 * One table, from its lobby to its result. Android's Back button only leaves
 * the screen: giving up always goes through a button and a question.
 */
export function TableScreen({
  id,
  replace,
  back,
  onTitle,
}: {
  id: string;
  replace: (route: Route) => void;
  back: () => void;
  onTitle: (title: string) => void;
}) {
  const table = useTable(id);
  const { view, error } = table;
  const game = view?.game;
  useEffect(() => {
    if (game) onTitle(gameName(game));
  }, [game, onTitle]);

  // A short buzz when it becomes your turn.
  const myTurn = !!view && view.status === 'ACTIVE' && view.seat !== null && view.turnSeats.includes(view.seat);
  const wasMyTurn = useRef(myTurn);
  useEffect(() => {
    if (myTurn && !wasMyTurn.current) Vibration.vibrate(30);
    wasMyTurn.current = myTurn;
  }, [myTurn]);

  if (table.keptOut) return <KeptOut message={table.keptOut} back={back} />;
  if (!view)
    return (
      <Page>{error ? <ErrorState message={error} onRetry={() => void table.refresh()} /> : <Skeleton rows={4} />}</Page>
    );
  const ready: TableControls = { ...table, view };
  return (
    <Page onRefresh={table.refresh}>
      {error ? (
        <AppText accessibilityRole="alert" tone="danger">
          {error}
        </AppText>
      ) : null}
      {view.status === 'LOBBY' ? (
        <Lobby table={ready} back={back} />
      ) : view.status === 'CANCELLED' ? (
        <Stage>
          <StageText size={21} bold>
            {t('This table was closed')}
          </StageText>
          <Button onPress={back}>{t('Back to Playroom')}</Button>
        </Stage>
      ) : (
        <Running table={ready} replace={replace} back={back} />
      )}
      {view.isHost && view.status !== 'CANCELLED' ? <Players table={ready} /> : null}
      <Exits table={ready} back={back} />
    </Page>
  );
}

/** The host sees who is who and may take people off the table. */
function Players({ table }: { table: TableControls }) {
  const { view, act, busy } = table;
  const real = new Map(view.identities?.map(player => [player.seatId, player.memberName]));
  const left = view.seats.filter(seat => !seat.left).length;
  return (
    <ManagePlayers
      players={view.seats
        .filter(seat => !seat.isYou && (!seat.left || view.status === 'FINISHED'))
        .map(seat => ({ id: seat.id, name: seat.name, realName: real.get(seat.id) ?? seat.name }))}
      over={view.status === 'FINISHED'}
      busy={busy}
      warning={
        view.status === 'ACTIVE' && left <= 2 ? t('With one player left, the game ends without a winner.') : undefined
      }
      onRemove={async (seatId, block) => (await act('remove', { seatId, block })) !== null}
    />
  );
}

function Lobby({ table, back }: { table: TableControls; back: () => void }) {
  const { server } = useClient();
  const { view, act, busy } = table;
  const c = usePalette();
  const play = usePlay();
  const { wide } = useLayout();
  const [inviting, setInviting] = useState(false);
  const [name, setName] = useState('');
  const me = view.seats.find(seat => seat.isYou);
  const full = view.seats.length >= view.maxSeats;
  const limits = SEAT_LIMITS[view.game];
  const Options = GAME_OPTIONS[view.game];
  const code = view.code ? `${view.code.slice(0, 3)} ${view.code.slice(3)}` : null;

  const share = () =>
    Share.share({
      message: t('Play {game} with me on Famora. Code: {code} {link}', {
        game: gameName(view.game),
        code: code ?? '',
        link: `${server}/games/enter?code=${view.code}`,
      }),
    }).catch(() => {});

  const remove = (seat: TableSeat) =>
    Alert.alert(t('Take {name} off the table', { name: seat.name }), undefined, [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Remove'), style: 'destructive', onPress: () => void act('remove', { seatId: seat.id }) },
    ]);

  const invitation = code ? (
    <Stage style={{ paddingVertical: space.xl }}>
      <StageText muted>{t('Table code')}</StageText>
      <View accessible accessibilityLabel={`${t('Table code')}: ${view.code!.split('').join(' ')}`}>
        <StageText size={36} bold>
          {code}
        </StageText>
      </View>
      <StageText muted>{t('Family members enter it in the Playroom.')}</StageText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm, marginTop: space.sm }}>
        {view.isHost ? (
          <Button
            testID="table-invite"
            icon="people"
            disabled={full}
            onPress={() => setInviting(true)}
            style={{ backgroundColor: play.coral }}
          >
            {t('Invite family')}
          </Button>
        ) : null}
        <Button testID="table-share" variant="tonal" icon="link" onPress={() => void share()}>
          {t('Share code')}
        </Button>
      </View>
    </Stage>
  ) : (
    <View style={{ gap: space.lg }}>
      {view.role === 'VISITOR' && !full && !view.randomNames ? <NameField value={name} onChange={setName} /> : null}
      <Stage style={{ paddingVertical: space.xl }}>
        <StageText size={21} bold>
          {view.invited ? t("You're invited") : t('Join this table?')}
        </StageText>
        {full ? <StageText muted>{t('This table is full.')}</StageText> : null}
        {view.randomNames ? <StageText muted>{t('Everyone gets a random name at this table.')}</StageText> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm, marginTop: space.sm }}>
          {view.role === 'VISITOR' ? (
            <Button
              testID="table-join"
              disabled={busy || full}
              onPress={() => void act('join', { name })}
              style={{ backgroundColor: play.coral }}
            >
              {t('Take a seat')}
            </Button>
          ) : null}
          {view.invited ? (
            <Button
              testID="table-decline"
              variant="tonal"
              disabled={busy}
              onPress={() => void act('answer', { accept: false }).then(done => done && back())}
            >
              {t('Decline')}
            </Button>
          ) : null}
        </View>
      </Stage>
    </View>
  );

  const start = view.isHost ? (
    <View style={{ gap: space.sm }}>
      <Button testID="table-start" disabled={busy || view.startBlock !== null} onPress={() => void act('start')}>
        {t('Start the game')}
      </Button>
      {view.startBlock ? (
        <AppText role="secondary" tone="muted" style={{ textAlign: 'center' }}>
          {view.startBlock === 'NEED_PLAYERS'
            ? t('Waiting for at least {count} players.', { count: limits.min })
            : t('Waiting for everyone to be ready.')}
        </AppText>
      ) : null}
    </View>
  ) : me ? (
    <View style={{ gap: space.sm }}>
      <Button
        testID="table-ready"
        variant={me.ready ? 'tonal' : 'primary'}
        disabled={busy}
        onPress={() => void act('ready', { ready: !me.ready })}
      >
        {me.ready ? t("I'm not ready") : t("I'm ready")}
      </Button>
      {me.ready ? (
        <AppText role="secondary" tone="muted" style={{ textAlign: 'center' }}>
          {t('Waiting for the host to start.')}
        </AppText>
      ) : null}
    </View>
  ) : null;

  return (
    <View style={{ flexDirection: wide ? 'row' : 'column', gap: space.xl, alignItems: wide ? 'flex-start' : 'stretch' }}>
      <View style={wide ? { flex: 1 } : undefined}>{invitation}</View>
      <View style={[{ gap: space.lg }, wide ? { flex: 1 } : null]}>
        <SeatList table={table} onRemove={view.isHost ? remove : undefined} />
        {me && !view.randomNames ? (
          <ChangeName
            current={me.name}
            busy={busy}
            onSave={async next => (await act('name', { name: next })) !== null}
          />
        ) : null}
        {view.invitations.map((asked, index) => (
          <View key={index} accessible style={{ flexDirection: 'row', gap: space.md }}>
            <AppText role="secondary" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
              {asked.name}
            </AppText>
            <AppText role="secondary" tone="muted">
              {asked.status === 'DECLINED' ? t('Declined') : t('No answer yet')}
            </AppText>
          </View>
        ))}
        {start}
        {view.isHost ? (
          <ListGroup>
            {limits.max > limits.min ? (
              <View
                style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space.lg, paddingRight: space.xs, backgroundColor: c.surface }}
              >
                <AppText style={{ flex: 1 }}>{t('Seats')}</AppText>
                <IconButton
                  icon="chevron-left"
                  label={t('Fewer seats')}
                  disabled={busy || view.maxSeats <= Math.max(limits.min, ...view.seats.map(seat => seat.seat + 1))}
                  onPress={() => void act('settings', { maxSeats: view.maxSeats - 1 })}
                />
                <AppText accessibilityLiveRegion="polite">{view.maxSeats}</AppText>
                <IconButton
                  icon="chevron-right"
                  label={t('More seats')}
                  disabled={busy || view.maxSeats >= limits.max}
                  onPress={() => void act('settings', { maxSeats: view.maxSeats + 1 })}
                />
              </View>
            ) : null}
            <SwitchRow
              testID="table-spectators"
              title={t('Family can watch')}
              value={view.allowSpectators}
              disabled={busy}
              onChange={allowSpectators => void act('settings', { allowSpectators })}
            />
            <SwitchRow
              testID="table-random-names"
              title={t('Random names')}
              value={view.randomNames}
              disabled={busy}
              onChange={randomNames => void act('settings', { randomNames })}
            />
          </ListGroup>
        ) : null}
        {Options ? <Options table={table} /> : null}
        {me ? <ReactionBar table={table} /> : null}
      </View>
      {inviting ? <InviteSheet table={table} onClose={() => setInviting(false)} /> : null}
    </View>
  );
}

function resultTitle(view: TableView): string {
  const winners = view.seats.filter(seat => view.result?.winners.includes(seat.seat));
  if (!winners.length) return t("It's a draw");
  if (winners.some(seat => seat.isYou)) return t('You won!');
  return t('{name} won', { name: winners.map(seat => seat.name).join(', ') });
}

function Running({
  table,
  replace,
  back,
}: {
  table: TableControls;
  replace: (route: Route) => void;
  back: () => void;
}) {
  const { view, act, busy } = table;
  const play = usePlay();
  const [sound, setSound] = useTableSound();
  const Board = BOARDS[view.game];
  const reason = view.result && REASONS[view.game]?.[view.result.reason];
  const rematch = async () => {
    const next = await act<{ tableId: string }>('rematch');
    if (next) replace({ name: 'game-table', id: next.tableId });
  };
  return (
    <>
      {view.status === 'FINISHED' ? (
        <Stage style={{ paddingVertical: space.xl }}>
          <View accessibilityLiveRegion="polite">
            <StageText size={24} bold>
              {resultTitle(view)}
            </StageText>
            {reason ? <StageText muted>{t(reason)}</StageText> : null}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm, marginTop: space.sm }}>
            {view.seats.some(seat => seat.isYou) && (view.rematchId || view.canHost) ? (
              <Button
                testID="table-rematch"
                icon="repeat"
                disabled={busy}
                onPress={() => void rematch()}
                style={{ backgroundColor: play.coral }}
              >
                {view.rematchId ? t('Join the rematch') : t('Rematch')}
              </Button>
            ) : null}
            <Button variant="tonal" onPress={back}>
              {t('Back to Playroom')}
            </Button>
          </View>
        </Stage>
      ) : view.role === 'SPECTATOR' ? (
        <AppText role="secondary" tone="muted">
          {t('Watching')}
        </AppText>
      ) : null}
      {Board ? <Board table={table} /> : <SeatList table={table} />}
      {view.role === 'PLAYER' ? <ReactionBar table={table} /> : null}
      {view.status === 'ACTIVE' ? (
        <ListGroup>
          <SwitchRow testID="table-sound" title={t('Sound effects')} value={sound} onChange={setSound} />
        </ListGroup>
      ) : null}
    </>
  );
}

/** Resign, leave and close, each behind a question. */
function Exits({ table, back }: { table: TableControls; back: () => void }) {
  const { view, act, busy } = table;
  const open = view.status === 'LOBBY' || view.status === 'ACTIVE';
  if (!open) return null;
  const playing = view.role === 'PLAYER';
  const ask = (title: string, body: string, label: string, run: () => void) =>
    Alert.alert(title, body, [
      { text: t('Stay'), style: 'cancel' },
      { text: label, style: 'destructive', onPress: run },
    ]);
  const exit = (action: string) => void act(action).then(done => done && back());
  const loses = t('This counts as a loss. To take a break, just go back: your game stays saved.');
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm }}>
      {playing && view.status === 'ACTIVE' ? (
        <Button
          testID="table-resign"
          variant="tonal"
          disabled={busy}
          onPress={() => ask(t('Resign this game?'), loses, t('Resign'), () => void act('resign'))}
        >
          {t('Resign')}
        </Button>
      ) : null}
      {playing ? (
        <Button
          testID="table-leave"
          variant="destructiveText"
          disabled={busy}
          onPress={() =>
            ask(
              t('Leave this table?'),
              view.status === 'ACTIVE' ? loses : t('Your seat becomes free for someone else.'),
              t('Leave'),
              () => exit('leave'),
            )
          }
        >
          {t('Leave')}
        </Button>
      ) : null}
      {view.canClose ? (
        <Button
          testID="table-close"
          variant="destructiveText"
          disabled={busy}
          onPress={() =>
            ask(t('Close this table?'), t('The game ends for everyone and has no winner.'), t('Close table'), () =>
              exit('close'),
            )
          }
        >
          {t('Close table')}
        </Button>
      ) : null}
    </View>
  );
}
