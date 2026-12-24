import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useClient } from '../client';
import { AppText, Button, ErrorState, ListGroup, ListRow, Page, SectionHeader, Skeleton } from '../components';
import { t } from '../i18n';
import { Icon } from '../icons';
import type { HubInvitation, HubTable, HubView } from '../table';
import { radius, space, usePalette } from '../theme';
import type { Route } from '../types';
import { notifyError } from '../ui';
import { ChessArt, QuizoraArt, UnoArt } from './HubArt';
import { gameName } from './names';
import { BlockedPlayersSheet } from './players';
import { usePlay } from './theme';

type Navigate = (route: Route) => void;
type Game = HubView['games'][number]['game'];

const ART: Record<Game, () => React.JSX.Element> = { QUIZORA: QuizoraArt, CHESS: ChessArt, UNO: UnoArt };

function about(game: Game): { body: string; players: string } {
  if (game === 'QUIZORA')
    return {
      body: t('Live quizzes your family writes, hosts and plays together.'),
      players: t('Up to {count} players', { count: 50 }),
    };
  return game === 'CHESS'
    ? { body: t('The classic duel, quick or over several days.'), players: t('{count} players', { count: 2 }) }
    : {
        body: t('Match colors and symbols, and be the first to empty your hand.'),
        players: t('{min} to {max} players', { min: 2, max: 10 }),
      };
}

/** One unfinished game, saying what it is waiting for. */
export function TableRow({
  table,
  watching = false,
  navigate,
}: {
  table: HubTable;
  watching?: boolean;
  navigate: Navigate;
}) {
  const c = usePalette();
  const play = usePlay();
  return (
    <ListRow
      testID={`table-${table.tableId}`}
      title={[gameName(table.game), table.others.join(', ')].filter(Boolean).join(' · ')}
      detail={
        table.yourTurn
          ? t('Your turn')
          : table.status === 'LOBBY'
          ? t('Waiting room')
          : watching
          ? t('In progress')
          : t('Waiting for the others')
      }
      leading={<Icon name={table.yourTurn ? 'play' : 'people'} color={table.yourTurn ? play.teal : c.muted} />}
      onPress={() => navigate({ name: 'game-table', id: table.tableId })}
    />
  );
}

export function InvitationCard({
  invitation,
  busy,
  onAnswer,
}: {
  invitation: HubInvitation;
  busy: boolean;
  onAnswer: (accept: boolean) => void;
}) {
  const c = usePalette();
  const game = gameName(invitation.game);
  return (
    <View
      style={{
        gap: space.md,
        padding: space.lg,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: c.line,
        backgroundColor: c.surface,
      }}
    >
      <View>
        <AppText>
          {invitation.from ? t('{name} invites you to play {game}', { name: invitation.from, game }) : game}
        </AppText>
        <AppText role="secondary" tone="muted">
          {t('{count} of {max} seats taken', { count: invitation.players, max: invitation.maxSeats })}
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button testID={`accept-${invitation.tableId}`} disabled={busy} onPress={() => onAnswer(true)} style={{ flex: 1 }}>
          {t('Accept')}
        </Button>
        <Button
          variant="tonal"
          testID={`decline-${invitation.tableId}`}
          disabled={busy}
          onPress={() => onAnswer(false)}
          style={{ flex: 1 }}
        >
          {t('Decline')}
        </Button>
      </View>
    </View>
  );
}

/** The Playroom's front page: carry on, answer an invitation, or pick a game. */
export function PlayroomHub({ navigate }: { navigate: Navigate }) {
  const { api, gameAction } = useClient();
  const c = usePalette();
  const play = usePlay();
  const [hub, setHub] = useState<HubView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const load = useCallback(async () => {
    try {
      setHub(await api<HubView>('games/hub'));
      setError(null);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);

  /** Runs one action at a time; a failure is explained and the page re-read. */
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (problem) {
      notifyError(problem);
      void load();
    } finally {
      setBusy(false);
    }
  };
  const answer = (tableId: string, accept: boolean) =>
    run(async () => {
      await gameAction('game-table-answer', tableId, { accept });
      if (accept) navigate({ name: 'game-table', id: tableId });
      await load();
    });
  const create = (game: Game) =>
    run(async () => {
      const { tableId } = await gameAction<{ tableId: string }>('game-table-create', undefined, { game });
      navigate({ name: 'game-table', id: tableId });
    });

  const tableRow = (table: HubTable, watching = false) => (
    <TableRow key={table.tableId} table={table} watching={watching} navigate={navigate} />
  );

  if (!hub)
    return (
      <Page onRefresh={load}>{error ? <ErrorState message={error} onRetry={() => void load()} /> : <Skeleton rows={4} />}</Page>
    );

  return (
    <Page onRefresh={load}>
      {error ? (
        <AppText accessibilityRole="alert" tone="danger">
          {error}
        </AppText>
      ) : null}
      {hub.canPlay ? (
        <View style={{ backgroundColor: play.stage, borderRadius: radius.panel, padding: space.xl, gap: space.md }}>
          <AppText style={{ color: play.stageText }}>
            {t('Pick a game and play with your family, wherever they are.')}
          </AppText>
          <Button
            testID="games-join"
            onPress={() => navigate({ name: 'game-join', section: 'any' })}
            style={{ backgroundColor: play.coral }}
          >
            {t('Join with a code')}
          </Button>
        </View>
      ) : null}

      {hub.invitations.length ? (
        <View style={{ gap: space.sm }}>
          <SectionHeader title={t('Invitations')} />
          {hub.invitations.map(invitation => (
            <InvitationCard
              key={invitation.tableId}
              invitation={invitation}
              busy={busy}
              onAnswer={accept => void answer(invitation.tableId, accept)}
            />
          ))}
        </View>
      ) : null}

      {hub.tables.length || hub.quizzes.length ? (
        <View style={{ gap: space.sm }}>
          <SectionHeader title={t('Continue playing')} />
          <ListGroup>
            {hub.tables.filter(table => table.yourTurn).map(table => tableRow(table))}
            {hub.quizzes.map(quiz => (
              <ListRow
                key={quiz.sessionId}
                title={quiz.quizTitle}
                detail={quiz.role === 'HOST' ? t('You are hosting') : t('You are playing')}
                leading={<Icon name="play" color={play.coral} />}
                onPress={() => navigate({ name: 'game', id: quiz.sessionId })}
              />
            ))}
            {hub.tables.filter(table => !table.yourTurn).map(table => tableRow(table))}
          </ListGroup>
        </View>
      ) : null}

      <View style={{ gap: space.sm }}>
        <SectionHeader title={t('Games')} />
        {hub.games.map(({ game, playable }) => {
          const Art = ART[game];
          const { body, players } = about(game);
          const soft = game === 'QUIZORA' ? play.coralSoft : game === 'CHESS' ? play.tealSoft : play.blueSoft;
          return (
            <View
              key={game}
              style={{
                borderRadius: radius.card,
                borderWidth: 1,
                borderColor: c.line,
                backgroundColor: c.surface,
                overflow: 'hidden',
              }}
            >
              <View
                style={{ alignItems: 'center', paddingVertical: space.md, backgroundColor: soft }}
                importantForAccessibility="no-hide-descendants"
              >
                <Art />
              </View>
              <View style={{ padding: space.lg, gap: space.sm }}>
                <AppText role="heading" accessibilityRole="header">
                  {gameName(game)}
                </AppText>
                <AppText role="secondary" tone="muted">
                  {body} {players}
                </AppText>
                {game === 'QUIZORA' ? (
                  <Button testID="game-quizora" onPress={() => navigate({ name: 'game-quizora' })}>
                    {t('Open {game}', { game: gameName(game) })}
                  </Button>
                ) : !playable ? (
                  <AppText role="secondary" tone="muted" style={{ fontWeight: '500' }}>
                    {t('Coming soon')}
                  </AppText>
                ) : (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    {hub.canHost ? (
                      <Button testID={`new-${game}`} disabled={busy} onPress={() => void create(game)}>
                        {t('New game')}
                      </Button>
                    ) : null}
                    <Button
                      testID={game === 'CHESS' ? 'game-chess' : 'game-uno'}
                      variant="tonal"
                      onPress={() => navigate({ name: game === 'CHESS' ? 'game-chess' : 'game-uno' })}
                    >
                      {t('Open {game}', { game: gameName(game) })}
                    </Button>
                  </View>
                )}
              </View>
            </View>
          );
        })}
        {hub.games.length ? null : (
          <AppText tone="muted">{t('Every game is turned off for your family.')}</AppText>
        )}
      </View>

      {hub.watch.length ? (
        <View style={{ gap: space.sm }}>
          <SectionHeader title={t('Family games to watch')} />
          <ListGroup>{hub.watch.map(table => tableRow(table, true))}</ListGroup>
        </View>
      ) : null}
      {hub.games.length ? (
        <ListGroup>
          <ListRow
            testID="games-history"
            title={t('History and leaderboard')}
            leading={<Icon name="clock" color={c.muted} />}
            onPress={() => navigate({ name: 'game-history' })}
          />
          {hub.canHost ? (
            <ListRow
              testID="games-blocked"
              title={t('Blocked players')}
              leading={<Icon name="shield" color={c.muted} />}
              onPress={() => setBlocked(true)}
            />
          ) : null}
        </ListGroup>
      ) : null}
      {blocked ? <BlockedPlayersSheet onClose={() => setBlocked(false)} /> : null}
    </Page>
  );
}
