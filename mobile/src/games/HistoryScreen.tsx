import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useClient } from '../client';
import { AppText, Button, Chip, ErrorState, ListGroup, ListRow, Page, SectionHeader, Skeleton } from '../components';
import { getLocale, t } from '../i18n';
import type { HistoryGame, HistoryView, LeaderboardRow } from '../table';
import { radius, space, usePalette } from '../theme';
import type { Route } from '../types';
import { notifyError } from '../ui';
import { gameName } from './names';
import { Face } from './table/seats';

type Filter = HistoryView['game'];

function outcome(game: HistoryGame): string | null {
  if (game.winners.length) return t('{name} won', { name: game.winners.join(', ') });
  return game.game === 'QUIZORA' ? null : t("It's a draw");
}

function Standing({ row }: { row: LeaderboardRow }) {
  const c = usePalette();
  const games = row.played === 1 ? t('{count} game', { count: 1 }) : t('{count} games', { count: row.played });
  const wins = row.wins === 1 ? t('{count} win', { count: 1 }) : t('{count} wins', { count: row.wins });
  const name = row.isYou ? `${row.name} ${t('(you)')}` : row.name;
  return (
    <View
      accessible
      accessibilityLabel={`${row.rank}. ${name}, ${wins}, ${games}`}
      testID={`standing-${row.memberId}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        minHeight: 60,
        paddingHorizontal: space.lg,
        paddingVertical: space.sm,
        backgroundColor: row.isYou ? c.tint : 'transparent',
      }}
    >
      <AppText style={{ minWidth: 20, fontWeight: '600', color: row.isYou ? c.onTint : c.text }}>{row.rank}</AppText>
      <Face name={row.name} avatar={row.avatar} imageUrl={row.imageUrl} />
      <AppText numberOfLines={1} style={{ flex: 1, color: row.isYou ? c.onTint : c.text }}>
        {name}
      </AppText>
      <View style={{ alignItems: 'flex-end' }}>
        <AppText style={{ fontWeight: '600', color: row.isYou ? c.onTint : c.text }}>{wins}</AppText>
        <AppText role="secondary" style={{ color: row.isYou ? c.onTint : c.muted }}>
          {games}
        </AppText>
      </View>
    </View>
  );
}

/** Every finished game, and who wins the most. */
export function HistoryScreen({ initial, navigate }: { initial: Filter; navigate: (route: Route) => void }) {
  const { api } = useClient();
  const c = usePalette();
  const [filter, setFilter] = useState<Filter>(initial);
  const [view, setView] = useState<HistoryView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Only the answer to the latest question counts. */
  const asked = useRef(0);

  const load = useCallback(async () => {
    const question = ++asked.current;
    try {
      const next = await api<HistoryView>(`games/history/${filter ?? 'ALL'}`);
      if (question !== asked.current) return;
      setView(next);
      setError(null);
    } catch (problem) {
      if (question === asked.current) setError(problem instanceof Error ? problem.message : String(problem));
    }
  }, [api, filter]);
  useEffect(() => {
    void load();
  }, [load]);

  const older = async () => {
    if (!view?.nextBefore) return;
    const question = ++asked.current;
    setBusy(true);
    try {
      const more = await api<HistoryView>(`games/history/${filter ?? 'ALL'}/${view.nextBefore}`);
      if (question === asked.current)
        setView({ ...view, items: [...view.items, ...more.items], nextBefore: more.nextBefore });
    } catch (problem) {
      if (question === asked.current) notifyError(problem);
    } finally {
      setBusy(false);
    }
  };

  if (!view)
    return (
      <Page onRefresh={load}>{error ? <ErrorState message={error} onRetry={() => void load()} /> : <Skeleton rows={6} />}</Page>
    );
  return (
    <Page onRefresh={load}>
      {error ? (
        <AppText accessibilityRole="alert" tone="danger">
          {error}
        </AppText>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }}>
        <Chip testID="history-ALL" label={t('All games')} selected={filter === null} onPress={() => setFilter(null)} />
        {view.games.map(game => (
          <Chip
            key={game}
            testID={`history-${game}`}
            label={gameName(game)}
            selected={filter === game}
            onPress={() => setFilter(game)}
          />
        ))}
      </View>
      <View style={{ gap: space.sm }}>
        <SectionHeader title={t('Leaderboard')} />
        {view.leaderboard?.length ? (
          <View
            style={{
              borderRadius: radius.card,
              borderWidth: 1,
              borderColor: c.line,
              backgroundColor: c.surface,
              overflow: 'hidden',
            }}
          >
            {view.leaderboard.map(row => (
              <Standing key={row.memberId} row={row} />
            ))}
          </View>
        ) : (
          <AppText tone="muted">{t('Finish a game to appear on the leaderboard.')}</AppText>
        )}
      </View>
      <View style={{ gap: space.sm }}>
        <SectionHeader title={t('Finished games')} />
        {view.items.length ? (
          <ListGroup>
            {view.items.map(game => (
              <ListRow
                key={game.id}
                testID={`past-${game.id}`}
                title={game.title ?? game.players.join(', ')}
                detail={[
                  gameName(game.game),
                  outcome(game),
                  new Date(game.finishedAt).toLocaleDateString(getLocale(), { day: 'numeric', month: 'short' }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                onPress={() => navigate({ name: game.game === 'QUIZORA' ? 'game-results' : 'game-table', id: game.id })}
              />
            ))}
          </ListGroup>
        ) : (
          <AppText tone="muted">{t('Finished games appear here, with the winner and final scores.')}</AppText>
        )}
        {view.nextBefore ? (
          <Button testID="history-older" variant="tonal" disabled={busy || view.game !== filter} onPress={() => void older()}>
            {t('Older games')}
          </Button>
        ) : null}
      </View>
    </Page>
  );
}
