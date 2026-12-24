import React, { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useAction, useResource } from './client';
import type { Notification, Route } from './types';
import { routeForPath } from './model';
import {
  Avatar,
  EmptyState,
  ErrorState,
  ListGroup,
  ListRow,
  Page,
  SearchField,
  SectionHeader,
  Skeleton,
} from './components';
import {
  Busy,
  Button,
  Card,
  Empty,
  ErrorBanner,
  Label,
  notifyError,
  styles,
  usePalette,
} from './ui';
import { Icon, toolIcons, type IconName } from './icons';
import { space } from './theme';
import { getLocale, t } from './i18n';
import { STATUS_LABELS, statusLine } from './status/common/status';
import { useStatusOf } from './status/context';
import { optionLabel } from './labels';

export type Navigate = (route: Route) => void;
export function navigatePath(path: string, navigate: Navigate) {
  if (path.startsWith('/admin'))
    navigate({ name: 'admin', section: path.split('/')[2] || 'overview' });
  else if (path.startsWith('/settings/'))
    navigate({ name: 'settings', section: path.split('/')[2] });
  else {
    const route = routeForPath(path);
    if (route) navigate(route);
  }
}

type Found = { id: string; title: string; type: string; path: string };
/** The kinds of result the server names, in the order they are shown. */
const kinds = (): { type: string; title: string; icon: IconName }[] => [
  { type: 'Event', title: t('Events'), icon: 'calendar' },
  { type: 'Task', title: t('Tasks'), icon: 'tasks' },
  { type: 'Note', title: t('Notes'), icon: toolIcons.notebook ?? 'notebook' },
  { type: 'Contact', title: t('Contacts'), icon: 'contacts' },
  { type: 'Recipe', title: t('Recipes'), icon: 'recipes' },
  { type: 'File', title: t('Files'), icon: 'files' },
  { type: 'Shared', title: t('Shared (section)'), icon: 'shared' },
];

/** Results for what is typed in the app bar. */
export function SearchScreen({ query, navigate }: { query: string; navigate: Navigate }) {
  const c = usePalette();
  const [committed, setCommitted] = useState(query.trim());
  useEffect(() => {
    const timer = setTimeout(() => setCommitted(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const ready = committed.length >= 2;
  const { data, error, refresh } = useResource<Found[]>(
    ready ? `search?q=${encodeURIComponent(committed)}&shared=1` : null,
  );
  // The last results stay while the next ones load, so nothing flickers.
  const [last, setLast] = useState<Found[]>();
  useEffect(() => {
    if (data) setLast(data);
  }, [data]);
  const found = data ?? last;
  if (!ready)
    return (
      <Page>
        <EmptyState
          icon="search"
          title={t('Find it in one place')}
          body={t('Type at least two characters to search your family workspace.')}
        />
      </Page>
    );
  const known = kinds();
  const groups = [
    ...known,
    // A kind this version does not know yet still shows up.
    ...[...new Set(found?.map(item => item.type))]
      .filter(type => !known.some(kind => kind.type === type))
      .map(type => ({ type, title: t(type), icon: 'search' as const })),
  ];
  return (
    <Page>
      {error && !data ? (
        <ErrorState message={error} onRetry={() => void refresh()} />
      ) : !found ? (
        <Skeleton rows={4} />
      ) : found.length ? (
        groups.map(group => {
          const items = found.filter(item => item.type === group.type);
          return items.length ? (
            <View key={group.type} style={{ gap: space.sm }}>
              <SectionHeader title={group.title} />
              <ListGroup>
                {items.map(item => (
                  <ListRow
                    key={item.id}
                    title={item.title}
                    leading={<Icon name={group.icon} color={c.primary} />}
                    testID={`found-${item.id}`}
                    onPress={() => navigatePath(item.path, navigate)}
                  />
                ))}
              </ListGroup>
            </View>
          ) : null;
        })
      ) : (
        <EmptyState
          icon="search"
          title={t('No matches')}
          body={t('Try a different name or keyword.')}
        />
      )}
    </Page>
  );
}
export function NotificationsScreen({ navigate }: { navigate: Navigate }) {
  const { data, loading, error, refresh } = useResource<Notification[]>('notifications', 30000);
  const action = useAction();
  const c = usePalette();
  const read = async (id?: string) => {
    try {
      await action('notifications-read', id);
      await refresh();
    } catch (problem) {
      notifyError(problem);
    }
  };
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={loading && !!data}
          onRefresh={() => {
            void refresh();
          }}
          tintColor={c.primary}
        />
      }
    >
      {data?.length ? (
        <Button
          quiet
          style={{ alignSelf: 'flex-end' }}
          onPress={() => {
            void read();
          }}
        >
          {t('Read all')}
        </Button>
      ) : null}
      <ErrorBanner message={error} />
      {loading && !data ? <Busy /> : null}
      {data?.map(item => (
        <Pressable
          key={item.id}
          accessibilityRole="button"
          onPress={() => {
            void read(item.id);
            if (item.link) navigatePath(item.link, navigate);
          }}
        >
          <Card
            style={{
              borderLeftWidth: item.readAt ? 1 : 4,
              borderLeftColor: item.readAt ? c.line : c.primary,
            }}
          >
            <Label style={{ fontWeight: item.readAt ? '400' : '600' }}>{item.title}</Label>
            {item.body ? <Label muted>{item.body}</Label> : null}
            <Label muted>{new Date(item.createdAt).toLocaleString(getLocale())}</Label>
          </Card>
        </Pressable>
      ))}
      {!loading && !data?.length ? (
        <Empty title={t('You’re all caught up')} body={t('Family updates will appear here.')} />
      ) : null}
    </ScrollView>
  );
}
type Member = {
  id: string;
  displayRole: string;
  invited?: boolean;
  user: { displayName: string; avatarUrl?: string | null; bio?: string | null };
};
export function MembersScreen() {
  const statusOf = useStatusOf();
  const { data, error, refresh } = useResource<Member[]>('members');
  const [search, setSearch] = useState('');
  const words = search.trim().toLowerCase();
  const shown = data?.filter(member => member.user.displayName.toLowerCase().includes(words));
  const statusText = (member: Member) => {
    const status = member.invited ? null : statusOf(member.id);
    return status && statusLine(t(STATUS_LABELS[status.state]), status);
  };
  const group = (title: string, members: Member[] = []) =>
    members.length ? (
      <View style={{ gap: space.sm }}>
        <SectionHeader title={title} />
        <ListGroup>
          {members.map(member => (
            <ListRow
              key={member.id}
              title={member.user.displayName}
              detail={[statusText(member), optionLabel(member.displayRole), member.user.bio]
                .filter(Boolean)
                .join(' · ')}
              leading={
                <Avatar
                  name={member.user.displayName}
                  url={member.user.avatarUrl ?? undefined}
                  member={member.invited ? null : member.id}
                />
              }
            />
          ))}
        </ListGroup>
      </View>
    ) : null;
  return (
    <Page onRefresh={refresh}>
      {data?.length ? (
        <SearchField
          testID="member-search"
          value={search}
          placeholder={t('Search members')}
          onChangeText={setSearch}
        />
      ) : null}
      {error && data ? <ErrorBanner message={error} /> : null}
      {error && !data ? (
        <ErrorState message={error} onRetry={() => void refresh()} />
      ) : !shown ? (
        <Skeleton rows={5} />
      ) : shown.length ? (
        <>
          {group(
            t('Members'),
            shown.filter(member => !member.invited),
          )}
          {group(
            t('Invited, not signed in yet'),
            shown.filter(member => member.invited),
          )}
        </>
      ) : words ? (
        <EmptyState
          icon="search"
          title={t('No matches')}
          body={t('Try a different name or keyword.')}
        />
      ) : (
        <EmptyState
          icon="people"
          title={t('No members to show yet')}
          body={t('Approved family accounts appear here as invited until they sign in.')}
        />
      )}
    </Page>
  );
}
