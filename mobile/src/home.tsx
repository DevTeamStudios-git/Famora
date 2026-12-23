import React from 'react';
import { Pressable, View } from 'react-native';
import { useResource } from './client';
import {
  AppText,
  EmptyState,
  ListGroup,
  ListRow,
  Page,
  SectionHeader,
  Skeleton,
} from './components';
import { EventRow } from './EventRow';
import { usePlay } from './games/theme';
import { getLocale, t } from './i18n';
import { Icon } from './icons';
import { eventTime, timeLabel } from './labels';
import { dateKey, eventOnDay } from './model';
import type { Permitted } from './navigation/routes';
import { radius, space, usePalette } from './theme';
import type { AgendaEvent, AppSession, Route, Workspace, WorkspaceItem } from './types';
import { ErrorBanner } from './ui';

const shortDate = (value: string) =>
  new Date(value).toLocaleDateString(getLocale(), {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

/** Today's page of the family almanac. Its greeting is the app bar. */
export function HomeScreen({
  session,
  permitted,
  navigate,
}: {
  session: AppSession;
  permitted: Permitted;
  navigate: (route: Route) => void;
}) {
  const c = usePalette();
  const now = new Date();
  const today = dateKey(now);
  // Whole days, so the address stays the same until midnight.
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 31);
  const agenda = useResource<AgendaEvent[]>(
    permitted('agenda.read', 'agenda')
      ? `agenda?start=${encodeURIComponent(from.toISOString())}&end=${encodeURIComponent(
          to.toISOString(),
        )}`
      : null,
  );
  // The server only sends the tools this member may open.
  const hasTasks = Boolean(session.modules.tasks);
  const hasNews = Boolean(session.modules.announcements);
  const tasks = useResource<Workspace>(hasTasks ? 'workspace/tasks' : null);
  const news = useResource<Workspace>(hasNews ? 'workspace/announcements' : null);

  const wanted = [
    permitted('agenda.read', 'agenda') && agenda,
    hasTasks && tasks,
    hasNews && news,
  ].filter(source => source !== false);
  const waiting = wanted.some(source => !source.data && !source.error);
  const error = wanted.find(source => source.error)?.error ?? '';
  const refresh = () => Promise.all(wanted.map(source => source.refresh()));

  const events = [...(agenda.data ?? [])].sort(
    (a, b) => Date.parse(a.startAt) - Date.parse(b.startAt),
  );
  const todays = events.filter(event => eventOnDay(event, today));
  const coming = events
    .filter(event => new Date(event.startAt) > now && !eventOnDay(event, today))
    .slice(0, 4);
  const open = (tasks.data?.items ?? [])
    .filter(item => item.values.status !== 'COMPLETED')
    .slice(0, 4);
  const announcements = (news.data?.items ?? []).slice(0, 3);
  const quiet =
    !error && !todays.length && !coming.length && !open.length && !announcements.length;

  const openEvent = (event: AgendaEvent) =>
    navigate({ name: 'event', id: event.id, item: event });
  const seeAll = (route: Route) => ({
    label: t('View all'),
    onPress: () => navigate(route),
  });
  const taskDetail = (item: WorkspaceItem) =>
    [
      item.values.dueAt && shortDate(String(item.values.dueAt)),
      tasks.data?.members.find(member => member.id === item.values.assigneeId)?.name,
    ]
      .filter(Boolean)
      .join(' · ');

  return (
    <Page onRefresh={refresh}>
      {error ? (
        <ErrorBanner
          message={error}
          retry={() => {
            void refresh();
          }}
        />
      ) : null}
      {waiting ? (
        <>
          <Skeleton rows={2} />
          <Skeleton rows={3} />
        </>
      ) : (
        <>
          {quiet ? (
            <EmptyState
              icon="home"
              title={t('A quiet day')}
              body={t('Nothing is planned. Enjoy the time together.')}
            />
          ) : null}
          {todays.length ? (
            <View style={{ gap: space.sm }}>
              <SectionHeader title={t('Today')} />
              <ListGroup>
                {todays.map(event => (
                  <EventRow
                    key={`${event.id}-${event.startAt}`}
                    event={event}
                    when={eventTime(event, today)}
                    detail={event.location || undefined}
                    over={!event.allDay && new Date(event.endAt) <= now}
                    onPress={() => openEvent(event)}
                  />
                ))}
              </ListGroup>
            </View>
          ) : null}
          {coming.length ? (
            <View style={{ gap: space.sm }}>
              <SectionHeader title={t('Coming up')} action={seeAll({ name: 'agenda' })} />
              <ListGroup>
                {coming.map(event => (
                  <EventRow
                    key={`${event.id}-${event.startAt}`}
                    event={event}
                    when={new Date(event.startAt).toLocaleDateString(getLocale(), {
                      weekday: 'short',
                    })}
                    date={new Date(event.startAt).toLocaleDateString(getLocale(), {
                      month: 'short',
                      day: 'numeric',
                    })}
                    detail={event.allDay ? t('All day') : timeLabel(event.startAt)}
                    onPress={() => openEvent(event)}
                  />
                ))}
              </ListGroup>
            </View>
          ) : null}
          {open.length ? (
            <View style={{ gap: space.sm }}>
              <SectionHeader
                title={t('Tasks for the family')}
                action={seeAll({ name: 'workspace', kind: 'tasks' })}
              />
              <ListGroup>
                {open.map(item => (
                  <ListRow
                    key={item.id}
                    title={item.title}
                    detail={taskDetail(item) || undefined}
                    leading={
                      <View
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: radius.full,
                          borderWidth: 2,
                          borderColor: c.inputLine,
                        }}
                      />
                    }
                    onPress={() => navigate({ name: 'workspace', kind: 'tasks' })}
                  />
                ))}
              </ListGroup>
            </View>
          ) : null}
          {announcements.length ? (
            <View style={{ gap: space.sm }}>
              <SectionHeader
                title={t('Announcements')}
                action={seeAll({ name: 'workspace', kind: 'announcements' })}
              />
              <ListGroup>
                {announcements.map(item => (
                  <ListRow
                    key={item.id}
                    title={item.title}
                    detail={item.body || undefined}
                    onPress={() => navigate({ name: 'workspace', kind: 'announcements' })}
                  />
                ))}
              </ListGroup>
            </View>
          ) : null}
        </>
      )}
      {permitted('games.play', 'games') ? (
        <PlayroomRow onPress={() => navigate({ name: 'games' })} />
      ) : null}
    </Page>
  );
}

function PlayroomRow({ onPress }: { onPress: () => void }) {
  const play = usePlay();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('Playroom')}
      accessibilityHint={t('Join or host a family quiz')}
      testID="home-playroom"
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        padding: space.lg,
        borderRadius: radius.card,
        backgroundColor: play.stage,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Icon name="gamepad" color={play.stageText} size={24} />
      <View style={{ flex: 1 }}>
        <AppText style={{ color: play.stageText, fontWeight: '600' }}>{t('Playroom')}</AppText>
        <AppText role="secondary" style={{ color: play.stageMuted }}>
          {t('Join or host a family quiz')}
        </AppText>
      </View>
      <Icon name="chevron-right" color={play.stageMuted} size={18} />
    </Pressable>
  );
}
