import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useResource } from '../client';
import {
  AppText,
  Button,
  EmptyState,
  ErrorState,
  ListGroup,
  ListRow,
  Page,
  Skeleton,
} from '../components';
import { t } from '../i18n';
import { Icon, type IconName } from '../icons';
import { dayLabel, timeLabel } from '../labels';
import { navigatePath, type Navigate } from '../resources';
import { radius, usePalette } from '../theme';
import { ErrorBanner, notifyError } from '../ui';
import type { NotificationItem } from './common/settings';
import { useNotifications } from './context';
import { pushNative } from '../native';

const ICONS: Record<string, IconName> = {
  NEW_DM: 'mail',
  NEW_FAMILY_MESSAGE: 'chat',
  MENTION: 'chat',
  REPLY: 'reply',
  REACTION: 'chat',
  EVENT_CREATED: 'calendar',
  EVENT_MODIFIED: 'calendar',
  TASK_ASSIGNED: 'tasks',
  NOTEBOOK_ACTIVITY: 'notebook',
  FILE_UPLOADED: 'files',
  SHARED_POST_CREATED: 'shared',
  SECURITY_ALERT: 'shield',
};
const iconFor = (type: string): IconName =>
  type.startsWith('GAME_') ? 'gamepad' : ICONS[type] ?? 'bell';

export function NotificationsScreen({ navigate }: { navigate: Navigate }) {
  const c = usePalette();
  const { revision, read } = useNotifications();
  const { data, error, refresh } = useResource<NotificationItem[]>('notifications');
  const shown = useRef(revision);
  useEffect(() => {
    if (shown.current !== revision) void refresh();
    shown.current = revision;
  }, [revision, refresh]);
  // Leads to the switch while this phone stays dark; nobody is asked anything here.
  const [offer, setOffer] = useState(false);
  useEffect(() => {
    void pushNative
      .state()
      .then(state => setOffer(state.supported && !state.user))
      .catch(() => {});
  }, []);
  const countText = (item: NotificationItem) =>
    !(item.count > 1)
      ? null
      : item.type === 'REACTION'
      ? t('{count} reactions', { count: item.count })
      : t('{count} messages', { count: item.count });
  return (
    <Page onRefresh={refresh}>
      {error && data ? <ErrorBanner message={error} /> : null}
      {offer ? (
        <ListGroup>
          <ListRow
            testID="notifications-phone"
            title={t('Get notified while Famora is closed')}
            detail={t('Turn on notifications on this phone')}
            leading={<Icon name="bell" color={c.primary} />}
            onPress={() => navigate({ name: 'settings', section: 'notifications' })}
          />
        </ListGroup>
      ) : null}
      {data?.some(item => !item.readAt) ? (
        <Button
          variant="tonal"
          testID="notifications-read-all"
          onPress={() => {
            void read({ all: true }).then(refresh).catch(notifyError);
          }}
        >
          {t('Mark all as read')}
        </Button>
      ) : null}
      {error && !data ? (
        <ErrorState message={error} onRetry={() => void refresh()} />
      ) : !data ? (
        <Skeleton rows={5} />
      ) : data.length ? (
        <ListGroup>
          {data.map(item => {
            const detail = [countText(item), item.body].filter(Boolean).join(' · ');
            const when = `${dayLabel(item.createdAt)}, ${timeLabel(item.createdAt)}`;
            return (
              <ListRow
                key={item.id}
                testID={`notification-${item.id}`}
                title={item.title}
                detail={detail || undefined}
                accessibilityLabel={[item.readAt ? null : t('Unread'), item.title, detail, when]
                  .filter(Boolean)
                  .join(', ')}
                leading={
                  <Icon name={iconFor(item.type)} color={item.readAt ? c.muted : c.primary} />
                }
                trailing={
                  <View style={{ alignItems: 'flex-end', gap: 6, maxWidth: '35%' }}>
                    <AppText role="caption" tone="muted" style={{ textAlign: 'right' }}>
                      {when}
                    </AppText>
                    {item.readAt ? null : (
                      <View
                        style={{ width: 8, height: 8, borderRadius: radius.full, backgroundColor: c.primary }}
                      />
                    )}
                  </View>
                }
                onPress={() => {
                  if (!item.readAt) void read({ id: item.id }).catch(notifyError);
                  if (item.link) navigatePath(item.link, navigate);
                }}
              />
            );
          })}
        </ListGroup>
      ) : (
        <EmptyState
          icon="bell"
          title={t('You’re all caught up.')}
          body={t('Messages, events and other family news will appear here.')}
        />
      )}
    </Page>
  );
}
