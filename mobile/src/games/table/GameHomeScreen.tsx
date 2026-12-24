import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useClient } from '../../client';
import { AppText, ErrorState, ListGroup, ListRow, Page, SectionHeader, Skeleton } from '../../components';
import { getLocale, t } from '../../i18n';
import type { GameHome, TableGame } from '../../table';
import { space } from '../../theme';
import type { Route } from '../../types';
import { notifyError } from '../../ui';
import { InvitationCard, TableRow } from '../hub';

/** One table game's own page: start a game, carry on, or look back. */
export function GameHomeScreen({
  game,
  navigate,
  finishedHint,
  newGame,
}: {
  game: TableGame;
  navigate: (route: Route) => void;
  /** Shown while there are no finished games. */
  finishedHint: string;
  newGame: (busy: boolean, create: (settings: object) => void) => React.ReactNode;
}) {
  const { api, gameAction } = useClient();
  const [home, setHome] = useState<GameHome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setHome(await api<GameHome>(`games/home/${game}`));
      setError(null);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  }, [api, game]);
  useEffect(() => {
    void load();
  }, [load]);

  const run = async (action: string, id: string | undefined, data: Record<string, unknown>, open: boolean) => {
    setBusy(true);
    try {
      const { tableId } = await gameAction<{ tableId: string }>(`game-table-${action}`, id, data);
      if (open) navigate({ name: 'game-table', id: tableId });
      else await load();
    } catch (problem) {
      notifyError(problem);
      void load();
    } finally {
      setBusy(false);
    }
  };
  const create = (settings: object) => void run('create', undefined, { game, settings }, true);

  if (!home)
    return (
      <Page onRefresh={load}>{error ? <ErrorState message={error} onRetry={() => void load()} /> : <Skeleton rows={4} />}</Page>
    );
  return (
    <Page onRefresh={load}>
      {home.invitations.length ? (
        <View style={{ gap: space.sm }}>
          <SectionHeader title={t('Invitations')} />
          {home.invitations.map(invitation => (
            <InvitationCard
              key={invitation.tableId}
              invitation={invitation}
              busy={busy}
              onAnswer={accept => void run('answer', invitation.tableId, { accept }, accept)}
            />
          ))}
        </View>
      ) : null}
      {home.tables.length ? (
        <View style={{ gap: space.sm }}>
          <SectionHeader title={t('Continue playing')} />
          <ListGroup>
            {home.tables.map(table => (
              <TableRow key={table.tableId} table={table} navigate={navigate} />
            ))}
          </ListGroup>
        </View>
      ) : null}
      {home.canHost ? (
        <View style={{ gap: space.sm }}>
          <SectionHeader title={t('New game')} />
          {newGame(busy, create)}
        </View>
      ) : null}
      {home.watch.length ? (
        <View style={{ gap: space.sm }}>
          <SectionHeader title={t('Family games to watch')} />
          <ListGroup>
            {home.watch.map(table => (
              <TableRow key={table.tableId} table={table} watching navigate={navigate} />
            ))}
          </ListGroup>
        </View>
      ) : null}
      <View style={{ gap: space.sm }}>
        <SectionHeader
          title={t('Finished games')}
          action={{
            label: t('See all'),
            testID: 'home-history',
            onPress: () => navigate({ name: 'game-history', kind: game }),
          }}
        />
        {home.finished.length ? (
          <ListGroup>
            {home.finished.map(past => (
              <ListRow
                key={past.tableId}
                testID={`finished-${past.tableId}`}
                title={past.players.join(', ')}
                detail={[
                  past.winners.length ? t('{name} won', { name: past.winners.join(', ') }) : t("It's a draw"),
                  new Date(past.finishedAt).toLocaleDateString(getLocale(), { day: 'numeric', month: 'short' }),
                ].join(' · ')}
                onPress={() => navigate({ name: 'game-table', id: past.tableId })}
              />
            ))}
          </ListGroup>
        ) : (
          <AppText tone="muted">{finishedHint}</AppText>
        )}
      </View>
    </Page>
  );
}
