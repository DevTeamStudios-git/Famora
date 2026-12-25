import type { IconName } from '../icons';
import { gameName } from '../games/names';
import { t } from '../i18n';
import { greeting } from '../labels';
import type { AppSession as Session, Route } from '../types';

export type Permitted = (permission: string, feature?: string) => boolean;
export type Tab = { key: string; label: string; icon: IconName; route: Route };

/** The bottom tabs in the web's order, without the ones this member cannot use. */
export function tabsFor(session: Session, permitted: Permitted): Tab[] {
  const tabs: (Tab | false)[] = [
    { key: 'home', label: t('Home'), icon: 'home', route: { name: 'home' } },
    permitted('agenda.read', 'agenda') && {
      key: 'agenda',
      label: t('Agenda'),
      icon: 'calendar',
      route: { name: 'agenda' },
    },
    permitted('chat.read', 'chat') && {
      key: 'chat',
      label: t('Chat'),
      icon: 'chat',
      route: { name: 'chat' },
    },
    // The server only sends the tools this member may open.
    !!session.modules.tasks && {
      key: 'tasks',
      label: t('Tasks'),
      icon: 'tasks',
      route: { name: 'workspace', kind: 'tasks' },
    },
    { key: 'more', label: t('More'), icon: 'more', route: { name: 'more' } },
  ];
  return tabs.filter(tab => tab !== false);
}

/** The tab a screen was opened from: the bottom of its stack. */
export const tabOf = (root: Route) =>
  root.name === 'workspace' && root.kind === 'tasks' ? 'tasks' : root.name;

/** The app bar title of a screen that does not name itself. */
export function titleFor(route: Route, session: Session): string {
  switch (route.name) {
    case 'home':
      return greeting(session.user.displayName.split(' ')[0], new Date());
    case 'agenda':
      return t('Family calendar');
    case 'event':
      return t('Event');
    case 'chat':
      return t('Family chat');
    case 'workspace':
      return (route.kind && session.modules[route.kind]?.title) || t('Your workspace');
    case 'clock':
      return t('Clock');
    case 'dms':
      return route.id ? t('Direct message') : t('Direct messages');
    case 'notifications':
      return t('Notifications');
    case 'members':
      return t('Your family');
    case 'search':
      return t('Search');
    case 'shared':
    case 'shared-post':
      return t('Shared (section)');
    case 'shared-deleted':
      return t('Recently deleted');
    case 'settings':
      return (
        (route.section && session.preferenceSections?.[route.section]?.title) || t('Settings')
      );
    case 'admin':
      return t('Family administration');
    case 'games':
    case 'game':
    case 'game-table':
      return t('Playroom');
    case 'game-quizora':
      return 'Quizora';
    case 'game-chess':
      return t('Chess');
    case 'game-uno':
      return gameName('UNO');
    case 'game-history':
      return t('History and leaderboard');
    case 'game-join':
      return t('Join a game');
    case 'game-library':
      return t('Quiz library');
    case 'game-quiz':
    case 'game-quiz-edit':
      return t('Quiz');
    case 'game-results':
      return t('Results');
    default:
      return t('More');
  }
}

/** Conversations and live games use the room of the tab bar. */
export const hidesTabs = (route: Route) =>
  (route.name === 'dms' && !!route.id) || route.name === 'game' || route.name === 'game-table';
