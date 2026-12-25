import React from 'react';
import { ScrollView, View } from 'react-native';
import { ListGroup, ListRow, SectionHeader } from '../components';
import { Icon, toolIcons, type IconName } from '../icons';
import { t } from '../i18n';
import { useNotifications } from '../notifications/context';
import { toolsNative } from '../personal/native';
import { CONTENT_WIDTH, space, usePalette } from '../theme';
import type { AppSession as Session, Route } from '../types';
import type { Permitted } from './routes';

type Entry = {
  title: string;
  detail?: string;
  icon: IconName;
  route: Route;
  testID?: string;
};

export function MoreScreen({
  session,
  permitted,
  navigate,
}: {
  session: Session;
  permitted: Permitted;
  navigate: (route: Route) => void;
}) {
  const c = usePalette();
  const { unread } = useNotifications();
  const clock = session.features.find(flag => flag.key === 'clock')?.enabled !== false;
  const groups: { title: string; entries: (Entry | false)[] }[] = [
    {
      title: t('Family tools'),
      entries: [
        ...Object.entries(session.modules).map(([kind, tool]) => ({
          title: tool.title,
          detail: kind === 'personal' ? t('Only you can read these notes') : undefined,
          icon: toolIcons[kind] ?? ('grid' as const),
          route: { name: 'workspace', kind },
          testID: `tool-${kind}`,
        })),
        permitted('shared.read', 'shared') && {
          title: t('Shared (section)'),
          detail: t('Documents, code and links for the whole family.'),
          icon: 'shared',
          route: { name: 'shared' },
          testID: 'tool-shared',
        },
      ],
    },
    {
      title: t('My tools'),
      entries: [
        !!toolsNative && clock && {
          title: t('Clock'),
          detail: t('Alarms, timers and world clock'),
          icon: 'alarm',
          route: { name: 'clock' },
          testID: 'tool-clock',
        },
      ],
    },
    {
      title: t('Together'),
      entries: [
        permitted('games.play', 'games') && {
          title: t('Playroom'),
          detail: t('Live family quizzes'),
          icon: 'gamepad',
          route: { name: 'games' },
          testID: 'tool-games',
        },
        permitted('dms.read', 'dms') && {
          title: t('Direct messages'),
          detail: t('Private conversations with your family'),
          icon: 'mail',
          route: { name: 'dms' },
        },
        permitted('members.read') && {
          title: t('Family members'),
          icon: 'people',
          route: { name: 'members' },
        },
      ],
    },
    {
      title: t('Account and admin'),
      entries: [
        permitted('notifications.read') && {
          title: t('Notifications'),
          detail: unread ? t('{count} unread', { count: unread }) : undefined,
          icon: 'bell',
          route: { name: 'notifications' },
        },
        { title: t('Settings'), icon: 'sliders', route: { name: 'settings' } },
        permitted('admin_panel.access') && {
          title: t('Family administration'),
          icon: 'shield',
          route: { name: 'admin', section: 'overview' },
        },
      ],
    },
  ];
  return (
    <ScrollView
      contentContainerStyle={{
        width: '100%',
        maxWidth: CONTENT_WIDTH,
        alignSelf: 'center',
        paddingHorizontal: space.lg,
        paddingTop: space.sm,
        paddingBottom: space.xxl,
        gap: space.xl,
      }}
    >
      {groups.map(group => {
        const entries = group.entries.filter(entry => entry !== false);
        return entries.length ? (
          <View key={group.title} style={{ gap: space.sm }}>
            <SectionHeader title={group.title} />
            <ListGroup>
              {entries.map(entry => (
                <ListRow
                  key={entry.title}
                  title={entry.title}
                  detail={entry.detail}
                  leading={<Icon name={entry.icon} color={c.primary} />}
                  testID={entry.testID}
                  onPress={() => navigate(entry.route)}
                />
              ))}
            </ListGroup>
          </View>
        ) : null;
      })}
    </ScrollView>
  );
}
